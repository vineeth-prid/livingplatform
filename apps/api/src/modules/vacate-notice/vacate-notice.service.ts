import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { DomainEventName } from '../events/domain-events';
import { DomainEventsService } from '../events/domain-events.service';
import { PrismaService } from '../prisma/prisma.service';
import { CommunityAccessService } from '../tenancy/community-access.service';

const SELECT = {
  id: true,
  communityId: true,
  unitId: true,
  intendedMoveOutDate: true,
  reason: true,
  status: true,
  withdrawnAt: true,
  createdAt: true,
  unit: { select: { unitNumber: true } },
  residentUnit: {
    select: { resident: { select: { id: true, firstName: true, lastName: true, mobile: true } } },
  },
} satisfies Prisma.VacateNoticeSelect;

/**
 * An occupant's notice that they are moving out (P1-08). Standalone
 * properties only: a community answers 404, as for a module that is off.
 * Raising one records the date on the occupancy and notifies the unit's
 * owners and every platform admin (NotificationRouter, VacateNoticeRaised).
 */
@Injectable()
export class VacateNoticeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CommunityAccessService,
    private readonly events: DomainEventsService,
  ) {}

  async raise(
    communityId: string,
    dto: { intendedMoveOutDate: Date; reason?: string },
    actor: AuthenticatedUser,
  ) {
    await this.assertStandalone(communityId);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    if (dto.intendedMoveOutDate < startOfToday) {
      throw new BadRequestException('The move-out date cannot be in the past');
    }

    const occupancy = await this.myOccupancy(communityId, actor);
    if (!occupancy) throw new BadRequestException('You do not occupy a unit in this property');

    try {
      const notice = await this.prisma.$transaction(async (tx) => {
        const created = await tx.vacateNotice.create({
          data: {
            communityId,
            unitId: occupancy.unitId,
            residentUnitId: occupancy.id,
            raisedById: actor.id,
            intendedMoveOutDate: dto.intendedMoveOutDate,
            reason: dto.reason?.trim() || null,
          },
          select: SELECT,
        });
        await tx.residentUnit.update({
          where: { id: occupancy.id },
          data: { moveOutDate: dto.intendedMoveOutDate, updatedById: actor.id },
        });
        return created;
      });

      this.events.publish({
        name: DomainEventName.VacateNoticeRaised,
        ...this.events.from(actor, communityId),
        entityId: notice.id,
        data: { unitId: notice.unitId, intendedMoveOutDate: notice.intendedMoveOutDate.toISOString() },
      });
      return this.present(notice);
    } catch (e) {
      // The partial unique index: one open notice per occupancy.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('You already have an open notice — withdraw it to change the date');
      }
      throw e;
    }
  }

  /** Every notice in the property, newest first (owner, property manager, platform admin). */
  async list(communityId: string, status?: 'OPEN' | 'WITHDRAWN') {
    await this.assertStandalone(communityId);
    const rows = await this.prisma.vacateNotice.findMany({
      where: { communityId, ...(status ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
      select: SELECT,
      take: 200,
    });
    return rows.map((r) => this.present(r));
  }

  /** The caller's own notices here — the resident app's unit card. Self-scoped. */
  async mine(communityId: string, actor: AuthenticatedUser) {
    await this.assertStandalone(communityId);
    const rows = await this.prisma.vacateNotice.findMany({
      where: { communityId, raisedById: actor.id },
      orderBy: { createdAt: 'desc' },
      select: SELECT,
      take: 20,
    });
    return rows.map((r) => this.present(r));
  }

  /** Only the occupant who raised an open notice may withdraw it. */
  async withdraw(communityId: string, id: string, actor: AuthenticatedUser) {
    await this.assertStandalone(communityId);
    const notice = await this.prisma.vacateNotice.findFirst({
      where: { id, communityId, raisedById: actor.id },
      select: { id: true, status: true, residentUnitId: true },
    });
    if (!notice) throw new NotFoundException('Notice not found');
    if (notice.status !== 'OPEN') throw new BadRequestException('This notice is already withdrawn');

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.residentUnit.update({
        where: { id: notice.residentUnitId },
        data: { moveOutDate: null, updatedById: actor.id },
      });
      return tx.vacateNotice.update({
        where: { id },
        data: { status: 'WITHDRAWN', withdrawnAt: new Date() },
        select: SELECT,
      });
    });
    return this.present(updated);
  }

  private async assertStandalone(communityId: string) {
    await this.access.assert(communityId);
    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { operatingModel: true },
    });
    if (community?.operatingModel !== 'STANDALONE_PROPERTY') {
      throw new NotFoundException('Vacate notices are not available here');
    }
  }

  private myOccupancy(communityId: string, actor: AuthenticatedUser) {
    return this.prisma.residentUnit.findFirst({
      where: {
        status: 'ACTIVE',
        resident: { communityId, userId: actor.id, deletedAt: null },
      },
      select: { id: true, unitId: true },
    });
  }

  private present(n: Prisma.VacateNoticeGetPayload<{ select: typeof SELECT }>) {
    const r = n.residentUnit.resident;
    return {
      id: n.id,
      communityId: n.communityId,
      unitId: n.unitId,
      unitNumber: n.unit.unitNumber,
      occupant: { residentId: r.id, name: `${r.firstName} ${r.lastName}`.trim(), mobile: r.mobile },
      intendedMoveOutDate: n.intendedMoveOutDate,
      reason: n.reason,
      status: n.status,
      withdrawnAt: n.withdrawnAt,
      createdAt: n.createdAt,
    };
  }
}
