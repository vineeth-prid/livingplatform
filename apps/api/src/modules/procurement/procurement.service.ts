import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  Prisma,
  QuotationStatus as Q,
  SiteVisitStatus as V,
  WorkOrderEventType,
  WorkOrderStatus,
} from '@prisma/client';

import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { DomainEventName, type ProcurementEvent } from '../events/domain-events';
import { DomainEventsService } from '../events/domain-events.service';
import { PrismaService } from '../prisma/prisma.service';
import { PERMISSIONS } from '../rbac/rbac.constants';
import { StorageService } from '../storage/storage.service';
import { CommunityAccessService } from '../tenancy/community-access.service';
import { ApprovalPolicyService } from '../work-order/approval-policy.service';
import { WorkOrderTimelineService } from '../work-order/work-order-timeline.service';
import { formatWorkOrderNumber } from '../work-order/work-order.service';
import type {
  CompleteVisitDto,
  EscalateDto,
  ListQuotationsQuery,
  ListVisitsQuery,
  OpsQueueQuery,
  ReviseQuotationDto,
  ScheduleVisitDto,
  SubmitQuotationDto,
} from './procurement.dto';
import { formatQuotationNumber, priceQuotation, type QuotationLineInput } from './quotation-math';

const PENDING = WorkOrderStatus.PENDING_APPROVAL;
const OPEN_VISIT: V[] = [V.SCHEDULED, V.CONFIRMED];

const can = (actor: AuthenticatedUser, permission: string) => actor.permissions.includes(permission);

/**
 * Inspect → quote around a work order that waits in PENDING_APPROVAL (P2-02..05).
 * Accepting a quote lives in QuotationDecisionService. The work-order engine never
 * imports this module.
 *
 * Who is who: a VENDOR acts only on their own visits and quotes; the ops desk
 * (procurement:dispatch) acts on any, including quoting on a vendor's behalf.
 */
@Injectable()
export class ProcurementService {
  private readonly logger = new Logger(ProcurementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CommunityAccessService,
    private readonly timeline: WorkOrderTimelineService,
    private readonly events: DomainEventsService,
    private readonly storage: StorageService,
    private readonly policy: ApprovalPolicyService,
  ) {}

  // ── Escalation ─────────────────────────────────────────────────────────────

  /** Hand a pending job to Living's ops desk. Escalating twice is a no-op. */
  async escalate(communityId: string, workOrderId: string, dto: EscalateDto, actor: AuthenticatedUser) {
    const wo = await this.pendingJob(communityId, workOrderId);
    if (wo.escalatedAt) return this.job(communityId, workOrderId, actor);
    await this.prisma.workOrder.update({
      where: { id: wo.id },
      data: { escalatedAt: new Date(), escalatedById: actor.id, updatedById: actor.id },
    });
    await this.timeline.record({
      workOrderId: wo.id,
      type: WorkOrderEventType.ESCALATED,
      actorId: actor.id,
      metadata: dto.note ? { note: dto.note } : undefined,
    });
    return this.job(communityId, workOrderId, actor);
  }

  // ── Site visits ────────────────────────────────────────────────────────────

  async scheduleVisit(communityId: string, workOrderId: string, dto: ScheduleVisitDto, actor: AuthenticatedUser) {
    const wo = await this.pendingJob(communityId, workOrderId);
    await this.assertVendorEligible(dto.vendorId, communityId);
    if (dto.scheduledAt.getTime() < Date.now() - 60 * 60_000) {
      throw new BadRequestException('A visit cannot be scheduled in the past');
    }
    const visit = await this.prisma.siteVisit.create({
      data: {
        communityId,
        workOrderId: wo.id,
        vendorId: dto.vendorId,
        scheduledAt: dto.scheduledAt,
        notes: dto.notes,
        scheduledById: actor.id,
      },
    });
    await this.timeline.record({
      workOrderId: wo.id,
      type: WorkOrderEventType.INSPECTION_SCHEDULED,
      actorId: actor.id,
      reference: visit.id,
      metadata: { vendorId: dto.vendorId, scheduledAt: dto.scheduledAt.toISOString() },
    });
    this.publish(DomainEventName.InspectionScheduled, communityId, wo.id, actor, { siteVisitId: visit.id });
    return visit;
  }

  async listVisits(communityId: string, query: ListVisitsQuery, actor: AuthenticatedUser) {
    await this.access.assert(communityId);
    const vendorId = await this.ownVendorScope(actor);
    return this.prisma.siteVisit.findMany({
      where: {
        communityId,
        ...(vendorId ? { vendorId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.workOrderId ? { workOrderId: query.workOrderId } : {}),
      },
      include: {
        vendor: { select: { id: true, name: true, phone: true } },
        workOrder: {
          select: { id: true, number: true, title: true, description: true, unit: { select: { unitNumber: true } } },
        },
      },
      orderBy: { scheduledAt: 'asc' },
      take: 200,
    });
  }

  confirmVisit(communityId: string, id: string, actor: AuthenticatedUser) {
    return this.moveVisit(communityId, id, actor, [V.SCHEDULED], { status: V.CONFIRMED, confirmedAt: new Date() });
  }

  async completeVisit(communityId: string, id: string, dto: CompleteVisitDto, actor: AuthenticatedUser) {
    const visit = await this.moveVisit(communityId, id, actor, OPEN_VISIT, {
      status: V.DONE,
      completedAt: new Date(),
      findings: dto.findings.trim(),
    });
    await this.timeline.record({
      workOrderId: visit.workOrderId,
      type: WorkOrderEventType.INSPECTION_DONE,
      actorId: actor.id,
      reference: visit.id,
      metadata: { vendorId: visit.vendorId },
    });
    return visit;
  }

  cancelVisit(communityId: string, id: string, actor: AuthenticatedUser) {
    return this.moveVisit(communityId, id, actor, OPEN_VISIT, { status: V.CANCELLED, cancelledAt: new Date() }, true);
  }

  async rescheduleVisit(communityId: string, id: string, scheduledAt: Date, actor: AuthenticatedUser) {
    const visit = await this.moveVisit(
      communityId, id, actor, OPEN_VISIT, { status: V.SCHEDULED, scheduledAt, confirmedAt: null }, true,
    );
    this.publish(DomainEventName.InspectionScheduled, communityId, visit.workOrderId, actor, { siteVisitId: visit.id });
    return visit;
  }

  // ── Quotations ─────────────────────────────────────────────────────────────

  async submitQuotation(communityId: string, workOrderId: string, dto: SubmitQuotationDto, actor: AuthenticatedUser) {
    const wo = await this.pendingJob(communityId, workOrderId);
    const vendorId = await this.quotingVendor(dto.vendorId, actor);
    await this.assertVendorEligible(vendorId, communityId);
    this.assertValidity(dto.validUntil);

    const live = await this.prisma.quotation.findFirst({
      where: { workOrderId: wo.id, vendorId, status: Q.SUBMITTED },
      select: { id: true },
    });
    if (live) throw new ConflictException('This vendor already has a quotation on this job — revise it instead');

    const tenantId = (await this.access.assert(communityId)).tenantId;
    const quotation = await this.withNextNumber(tenantId, (number) =>
      this.prisma.quotation.create({
        data: this.quotationData(dto.lines, {
          tenantId, number, communityId, workOrderId: wo.id, vendorId,
          validUntil: dto.validUntil, notes: dto.notes, submittedById: actor.id,
        }),
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      }),
    );
    await this.afterSubmit(quotation, actor);
    return this.presentQuotation(quotation);
  }

  /** A revision keeps the number, bumps the version, and retires the old one (REVISED). */
  async reviseQuotation(communityId: string, id: string, dto: ReviseQuotationDto, actor: AuthenticatedUser) {
    const old = await this.ownQuotation(communityId, id, actor);
    if (old.status !== Q.SUBMITTED) throw new ConflictException(`A ${old.status.toLowerCase()} quotation cannot be revised`);
    await this.pendingJob(communityId, old.workOrderId);
    this.assertValidity(dto.validUntil);

    const quotation = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.quotation.updateMany({
        where: { id: old.id, status: Q.SUBMITTED },
        data: { status: Q.REVISED },
      });
      if (count === 0) throw new ConflictException('This quotation changed while you were revising it');
      return tx.quotation.create({
        data: this.quotationData(dto.lines, {
          tenantId: old.tenantId, number: old.number, version: old.version + 1, communityId,
          workOrderId: old.workOrderId, vendorId: old.vendorId, validUntil: dto.validUntil,
          notes: dto.notes, submittedById: actor.id,
        }),
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
    });
    await this.afterSubmit(quotation, actor);
    return this.presentQuotation(quotation);
  }

  async withdrawQuotation(communityId: string, id: string, actor: AuthenticatedUser) {
    const q = await this.ownQuotation(communityId, id, actor);
    const { count } = await this.prisma.quotation.updateMany({
      where: { id: q.id, status: Q.SUBMITTED },
      data: { status: Q.WITHDRAWN },
    });
    if (count === 0) throw new ConflictException(`A ${q.status.toLowerCase()} quotation cannot be withdrawn`);
    return { id: q.id, status: Q.WITHDRAWN };
  }

  async listQuotations(communityId: string, query: ListQuotationsQuery, actor: AuthenticatedUser) {
    await this.access.assert(communityId);
    const vendorId = await this.ownVendorScope(actor);
    const rows = await this.prisma.quotation.findMany({
      where: {
        communityId,
        ...(vendorId ? { vendorId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.workOrderId ? { workOrderId: query.workOrderId } : {}),
      },
      include: {
        lines: { orderBy: { sortOrder: 'asc' } },
        vendor: { select: { id: true, name: true } },
        workOrder: { select: { id: true, number: true, title: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((q) => this.presentQuotation(q));
  }

  /** Daily: a submitted quote past its validity can no longer be accepted (P2-05). */
  @Cron(CronExpression.EVERY_DAY_AT_2AM, { name: 'quotation-expiry' })
  async scheduledExpiry(): Promise<void> {
    try {
      const n = await this.expireStale();
      if (n) this.logger.log(`Expired ${n} quotation(s) past validity`);
    } catch (err) {
      this.logger.error(`Quotation expiry sweep failed: ${(err as Error).message}`);
    }
  }

  async expireStale(now = new Date()): Promise<number> {
    const { count } = await this.prisma.quotation.updateMany({
      where: { status: Q.SUBMITTED, validUntil: { lt: now } },
      data: { status: Q.EXPIRED },
    });
    return count;
  }

  // ── Reads: one job, and the ops desk queue ─────────────────────────────────

  /**
   * Everything procurement knows about one job (P2-06 compare data, P2-15 strip):
   * visits, quotes with lines, inspection photos and whether the caller may
   * decide. A vendor sees only their own visits and quotes — never a rival's price.
   */
  async job(communityId: string, workOrderId: string, actor: AuthenticatedUser) {
    await this.access.assert(communityId);
    const wo = await this.prisma.workOrder.findFirst({
      where: { id: workOrderId, communityId, deletedAt: null },
      select: {
        id: true, number: true, title: true, description: true, status: true, priority: true,
        escalatedAt: true, createdAt: true, unitId: true, unit: { select: { unitNumber: true } },
        assignedVendorId: true, approvedById: true, approvedDate: true,
      },
    });
    if (!wo) throw new NotFoundException('Work order not found');
    const vendorId = await this.ownVendorScope(actor);
    const mine = vendorId ? { vendorId } : {};

    const [visits, quotations, photos] = await Promise.all([
      this.prisma.siteVisit.findMany({
        where: { workOrderId, ...mine },
        include: { vendor: { select: { id: true, name: true, phone: true } } },
        orderBy: { scheduledAt: 'asc' },
      }),
      this.prisma.quotation.findMany({
        where: { workOrderId, ...mine },
        include: { lines: { orderBy: { sortOrder: 'asc' } }, vendor: { select: { id: true, name: true } } },
        orderBy: [{ number: 'asc' }, { version: 'desc' }],
      }),
      this.prisma.workOrderAttachment.findMany({
        where: { workOrderId, stage: 'INSPECTION', deletedAt: null },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const live = quotations.filter((q) => q.status === Q.SUBMITTED);
    const lowest = live.length ? Math.min(...live.map((q) => Number(q.total))) : null;
    const decision = can(actor, PERMISSIONS.QUOTATION_APPROVE)
      ? await this.policy.decide(communityId, lowest ?? 0, actor, wo.unitId)
      : null;

    return {
      workOrder: { ...wo, workOrderNumber: formatWorkOrderNumber(wo.number) },
      visits,
      quotations: quotations.map((q) => this.presentQuotation(q)),
      inspectionPhotos: await Promise.all(
        photos.map(async (p) => ({ ...p, downloadUrl: (await this.storage.signDownload(p.storageKey)).url })),
      ),
      /** Null for anyone who cannot decide at all (vendor, ops, caretaker). */
      approval: decision && { approvalLimit: decision.limit, canDecide: decision.allowed, reason: decision.reason ?? null },
    };
  }

  /**
   * The ops desk (P2-10): every escalated job still waiting on a decision, across
   * tenants, bucketed by where it is stuck.
   * ponytail: buckets in memory over ≤500 open jobs; move to SQL counts if the desk outgrows it.
   */
  async opsQueue(query: OpsQueueQuery) {
    const jobs = await this.prisma.workOrder.findMany({
      where: {
        escalatedAt: { not: null },
        status: PENDING,
        deletedAt: null,
        community: { operatingModel: 'STANDALONE_PROPERTY', deletedAt: null },
      },
      select: {
        id: true, number: true, title: true, priority: true, escalatedAt: true, communityId: true,
        community: { select: { name: true } },
        unit: { select: { unitNumber: true } },
        siteVisits: { select: { status: true, scheduledAt: true } },
        quotations: { where: { status: Q.SUBMITTED }, select: { total: true } },
      },
      orderBy: { escalatedAt: 'asc' },
      take: 500,
    });
    type Stage = NonNullable<OpsQueueQuery['tab']>;
    const stageOf = (j: (typeof jobs)[number]): Stage =>
      j.quotations.length
        ? 'awaiting-owner'
        : j.siteVisits.some((v) => OPEN_VISIT.includes(v.status))
          ? 'inspections'
          : j.siteVisits.some((v) => v.status === V.DONE)
            ? 'awaiting-quotes'
            : 'escalated';
    const now = Date.now();
    const items = jobs.map((j) => ({
      id: j.id,
      workOrderNumber: formatWorkOrderNumber(j.number),
      title: j.title,
      priority: j.priority,
      communityId: j.communityId,
      propertyName: j.community.name,
      unitNumber: j.unit?.unitNumber ?? null,
      escalatedAt: j.escalatedAt,
      ageHours: Math.floor((now - j.escalatedAt!.getTime()) / 3_600_000),
      quotationCount: j.quotations.length,
      nextVisitAt: j.siteVisits.filter((v) => OPEN_VISIT.includes(v.status)).map((v) => v.scheduledAt).sort()[0] ?? null,
      stage: stageOf(j),
    }));
    const counts = { escalated: 0, inspections: 0, 'awaiting-quotes': 0, 'awaiting-owner': 0 };
    for (const i of items) counts[i.stage]++;
    return { counts, items: query.tab ? items.filter((i) => i.stage === query.tab) : items };
  }

  // ── internals ──────────────────────────────────────────────────────────────

  /** A work order in this community still waiting on a decision. */
  private async pendingJob(communityId: string, workOrderId: string) {
    await this.access.assert(communityId);
    const wo = await this.prisma.workOrder.findFirst({
      where: { id: workOrderId, communityId, deletedAt: null },
      select: { id: true, status: true, escalatedAt: true },
    });
    if (!wo) throw new NotFoundException('Work order not found');
    if (wo.status !== PENDING) {
      throw new ConflictException('Only a work order awaiting approval goes through inspection and quotes');
    }
    return wo;
  }

  /**
   * A vendor who serves this property. Phase 4 widens this to Living's network.
   */
  private async assertVendorEligible(vendorId: string, communityId: string) {
    const { tenantId } = await this.access.assert(communityId);
    const vendor = await this.prisma.vendor.findFirst({
      where: { id: vendorId, tenantId, deletedAt: null, status: 'ACTIVE', communityIds: { has: communityId } },
      select: { id: true },
    });
    if (!vendor) throw new BadRequestException('This vendor does not serve this property');
  }

  /** The caller's own vendor record when they act as a vendor (not the desk); else null. */
  private async ownVendorScope(actor: AuthenticatedUser): Promise<string | null> {
    if (can(actor, PERMISSIONS.PROCUREMENT_DISPATCH) || can(actor, PERMISSIONS.QUOTATION_APPROVE)) return null;
    const vendor = await this.prisma.vendor.findFirst({
      where: { userId: actor.id, deletedAt: null },
      select: { id: true },
    });
    // Caretaker and other readers see everything here; a vendor only their own.
    return vendor?.id ?? null;
  }

  private async quotingVendor(requested: string | undefined, actor: AuthenticatedUser): Promise<string> {
    if (can(actor, PERMISSIONS.PROCUREMENT_DISPATCH)) {
      if (!requested) throw new BadRequestException('Name the vendor you are quoting for');
      return requested;
    }
    const own = await this.prisma.vendor.findFirst({ where: { userId: actor.id, deletedAt: null }, select: { id: true } });
    if (!own) throw new ForbiddenException('Only a vendor or the ops desk can submit a quotation');
    if (requested && requested !== own.id) throw new ForbiddenException('You can only quote as yourself');
    return own.id;
  }

  private async ownQuotation(communityId: string, id: string, actor: AuthenticatedUser) {
    await this.access.assert(communityId);
    const q = await this.prisma.quotation.findFirst({ where: { id, communityId } });
    if (!q) throw new NotFoundException('Quotation not found');
    const vendorId = await this.ownVendorScope(actor);
    if (!can(actor, PERMISSIONS.PROCUREMENT_DISPATCH) && q.vendorId !== vendorId) {
      throw new NotFoundException('Quotation not found');
    }
    return q;
  }

  private async moveVisit(
    communityId: string,
    id: string,
    actor: AuthenticatedUser,
    from: V[],
    data: Prisma.SiteVisitUpdateManyMutationInput,
    deskOnly = false,
  ) {
    await this.access.assert(communityId);
    const visit = await this.prisma.siteVisit.findFirst({ where: { id, communityId } });
    if (!visit) throw new NotFoundException('Site visit not found');
    const desk = can(actor, PERMISSIONS.PROCUREMENT_DISPATCH);
    if (!desk) {
      const own = await this.prisma.vendor.findFirst({ where: { userId: actor.id, deletedAt: null }, select: { id: true } });
      if (deskOnly || own?.id !== visit.vendorId) throw new NotFoundException('Site visit not found');
    }
    const { count } = await this.prisma.siteVisit.updateMany({ where: { id, status: { in: from } }, data });
    if (count === 0) throw new ConflictException(`This visit is ${visit.status.toLowerCase()}`);
    return this.prisma.siteVisit.findUniqueOrThrow({ where: { id } });
  }

  private assertValidity(validUntil: Date) {
    if (validUntil.getTime() <= Date.now()) throw new BadRequestException('Validity must be in the future');
  }

  private quotationData(
    lines: QuotationLineInput[],
    base: Omit<Prisma.QuotationUncheckedCreateInput, 'subtotal' | 'tax' | 'total' | 'lines'>,
  ): Prisma.QuotationUncheckedCreateInput {
    const priced = priceQuotation(lines);
    return {
      ...base,
      status: Q.SUBMITTED,
      subtotal: priced.subtotal,
      tax: priced.tax,
      total: priced.total,
      lines: {
        create: priced.lines.map((l) => ({
          kind: l.kind, description: l.description, qty: l.qty, unitPrice: l.unitPrice,
          taxRate: l.taxRate, amount: l.amount, sortOrder: l.sortOrder,
        })),
      },
    };
  }

  /** Next QTN number in the tenant; a concurrent submit wins the race, we retry once. */
  private async withNextNumber<T>(tenantId: string, create: (number: number) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const top = await this.prisma.quotation.aggregate({ where: { tenantId }, _max: { number: true } });
      try {
        return await create((top._max.number ?? 0) + 1);
      } catch (err) {
        const clash = err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
        if (!clash || attempt >= 2) throw err;
      }
    }
  }

  private async afterSubmit(q: { id: string; workOrderId: string; communityId: string; vendorId: string }, actor: AuthenticatedUser) {
    await this.timeline.record({
      workOrderId: q.workOrderId,
      type: WorkOrderEventType.QUOTATION_SUBMITTED,
      actorId: actor.id,
      reference: q.id,
      metadata: { vendorId: q.vendorId },
    });
    this.publish(DomainEventName.QuotationSubmitted, q.communityId, q.workOrderId, actor, { quotationId: q.id });
    this.publish(DomainEventName.ApprovalRequired, q.communityId, q.workOrderId, actor, { quotationId: q.id });
  }

  presentQuotation<T extends { number: number; version: number }>(q: T) {
    return { ...q, quotationNumber: formatQuotationNumber(q.number, q.version) };
  }

  publish(
    name: ProcurementEvent['name'],
    communityId: string,
    workOrderId: string,
    actor: AuthenticatedUser,
    data: ProcurementEvent['data'],
  ): void {
    this.events.publish({ name, ...this.events.from(actor, communityId), entityId: workOrderId, data });
  }
}
