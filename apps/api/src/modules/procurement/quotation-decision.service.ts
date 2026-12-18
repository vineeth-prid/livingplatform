import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { QuotationStatus as Q, WorkOrderEventType, WorkOrderStatus } from '@prisma/client';

import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { DomainEventName } from '../events/domain-events';
import { PrismaService } from '../prisma/prisma.service';
import { CommunityAccessService } from '../tenancy/community-access.service';
import { ApprovalPolicyService } from '../work-order/approval-policy.service';
import { WorkOrderTimelineService } from '../work-order/work-order-timeline.service';
import { formatWorkOrderNumber, WorkOrderService } from '../work-order/work-order.service';
import type { AcceptQuotationDto, DecisionReasonDto } from './procurement.dto';
import { ProcurementService } from './procurement.service';
import { priceQuotation } from './quotation-math';

/**
 * The owner's (or, under the limit, the property manager's) decision on a job's
 * quotations (P2-06, P2-07). Accepting approves the work order and assigns the
 * vendor in the same transaction that settles every quote on the job.
 */
@Injectable()
export class QuotationDecisionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CommunityAccessService,
    private readonly policy: ApprovalPolicyService,
    private readonly workOrders: WorkOrderService,
    private readonly timeline: WorkOrderTimelineService,
    private readonly procurement: ProcurementService,
  ) {}

  /** Idempotent: accepting the already-accepted quote returns the same job. */
  async accept(communityId: string, quotationId: string, dto: AcceptQuotationDto, actor: AuthenticatedUser) {
    await this.access.assert(communityId);
    const q = await this.prisma.quotation.findFirst({
      where: { id: quotationId, communityId },
      include: { lines: { orderBy: { sortOrder: 'asc' } }, workOrder: { select: { unitId: true } } },
    });
    if (!q) throw new NotFoundException('Quotation not found');
    if (q.status === Q.ACCEPTED) return this.procurement.job(communityId, q.workOrderId, actor);
    if (q.status !== Q.SUBMITTED) throw new ConflictException(`This quotation is ${q.status.toLowerCase()}`);
    if (q.validUntil.getTime() < Date.now()) throw new ConflictException('This quotation has expired — ask for a revised quote');

    await this.policy.assertMayApprove(communityId, q.total, actor, q.workOrder.unitId);

    const priced = priceQuotation(
      q.lines.map((l) => ({ kind: l.kind, description: l.description, qty: l.qty.toString(), unitPrice: l.unitPrice.toString(), taxRate: l.taxRate.toString() })),
    );
    const now = new Date();
    await this.workOrders.approveWithVendor(
      q.workOrderId,
      { vendorId: q.vendorId, labour: priced.labour, material: priced.material, reference: q.id, remarks: dto.remarks },
      actor,
      async (tx) => {
        const won = await tx.quotation.updateMany({
          where: { id: q.id, status: Q.SUBMITTED },
          data: { status: Q.ACCEPTED, decidedById: actor.id, decidedAt: now },
        });
        if (won.count === 0) throw new ConflictException('This quotation changed while you were deciding');
        await tx.quotation.updateMany({
          where: { workOrderId: q.workOrderId, id: { not: q.id }, status: { in: [Q.SUBMITTED, Q.DRAFT] } },
          data: { status: Q.REJECTED, decidedById: actor.id, decidedAt: now, decisionReason: 'Another quotation was accepted' },
        });
      },
    );
    await this.timeline.record({
      workOrderId: q.workOrderId,
      type: WorkOrderEventType.QUOTATION_ACCEPTED,
      actorId: actor.id,
      reference: q.id,
      metadata: { vendorId: q.vendorId, total: q.total.toString() },
    });
    this.procurement.publish(DomainEventName.QuotationDecided, communityId, q.workOrderId, actor, {
      quotationId: q.id,
      decision: 'ACCEPTED',
    });
    return this.procurement.job(communityId, q.workOrderId, actor);
  }

  /** None of these will do. The job stays pending so the desk can source more. */
  async rejectAll(communityId: string, workOrderId: string, dto: DecisionReasonDto, actor: AuthenticatedUser) {
    await this.openQuotes(communityId, workOrderId);
    await this.prisma.quotation.updateMany({
      where: { workOrderId, status: Q.SUBMITTED },
      data: { status: Q.REJECTED, decidedById: actor.id, decidedAt: new Date(), decisionReason: dto.reason.trim() },
    });
    this.procurement.publish(DomainEventName.QuotationDecided, communityId, workOrderId, actor, { decision: 'REJECTED' });
    return this.procurement.job(communityId, workOrderId, actor);
  }

  /** Back to the vendors for a better price: quotes stay open for them to revise. */
  async requestRequote(communityId: string, workOrderId: string, dto: DecisionReasonDto, actor: AuthenticatedUser) {
    await this.openQuotes(communityId, workOrderId);
    await this.prisma.quotation.updateMany({
      where: { workOrderId, status: Q.SUBMITTED },
      data: { decisionReason: dto.reason.trim() },
    });
    this.procurement.publish(DomainEventName.QuotationDecided, communityId, workOrderId, actor, { decision: 'REQUOTE' });
    return this.procurement.job(communityId, workOrderId, actor);
  }

  /** Jobs in this property waiting on a decision, with whether the caller can make it (P2-11). */
  async inbox(communityId: string, actor: AuthenticatedUser) {
    await this.access.assert(communityId);
    const jobs = await this.prisma.workOrder.findMany({
      where: { communityId, status: WorkOrderStatus.PENDING_APPROVAL, deletedAt: null, quotations: { some: { status: Q.SUBMITTED } } },
      select: {
        id: true, number: true, title: true, priority: true, createdAt: true, escalatedAt: true, unitId: true,
        unit: { select: { unitNumber: true } },
        quotations: { where: { status: Q.SUBMITTED }, select: { total: true, validUntil: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    return Promise.all(
      jobs.map(async (j) => {
        const lowest = Math.min(...j.quotations.map((q) => Number(q.total)));
        const decision = await this.policy.decide(communityId, lowest, actor, j.unitId);
        return {
          id: j.id,
          workOrderNumber: formatWorkOrderNumber(j.number),
          title: j.title,
          priority: j.priority,
          unitNumber: j.unit?.unitNumber ?? null,
          quotationCount: j.quotations.length,
          lowestTotal: lowest,
          earliestExpiry: j.quotations.map((q) => q.validUntil).sort((a, b) => a.getTime() - b.getTime())[0],
          waitingSince: j.escalatedAt ?? j.createdAt,
          canDecide: decision.allowed,
          approvalLimit: decision.limit,
        };
      }),
    );
  }

  private async openQuotes(communityId: string, workOrderId: string) {
    await this.access.assert(communityId);
    const n = await this.prisma.quotation.count({ where: { workOrderId, communityId, status: Q.SUBMITTED } });
    if (n === 0) throw new ConflictException('There are no open quotations on this job');
  }
}
