import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { PrismaService } from '../prisma/prisma.service';
import { ROLE_KEYS } from '../rbac/rbac.constants';

/** Holds PROPERTY_OWNER on this property: granted here, or tenant-wide in its own tenant. */
export function isPropertyOwner(
  actor: Pick<AuthenticatedUser, 'roles' | 'tenantId'>,
  property: { id: string; tenantId: string },
): boolean {
  return actor.roles.some(
    (r) =>
      r.key === ROLE_KEYS.PROPERTY_OWNER &&
      (r.communityId === property.id || (r.communityId === null && actor.tenantId === property.tenantId)),
  );
}

/**
 * Who may say yes to spending (P2-07, corrected by the owner's note: a property
 * manager is optional — many properties have only a caretaker and the owner).
 *
 * Standalone property: the owner may approve anything. Anyone else holding the
 * approve permission (a property manager) only up to `ownerApprovalLimit`; with
 * no limit set, every rupee is the owner's call. A caretaker never holds the
 * permission, so the guard stops them before this.
 *
 * Communities: unchanged — the permission alone decides.
 */
@Injectable()
export class ApprovalPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  /** Whether `actor` may approve `amount` here, and the limit that decided it. */
  async decide(
    communityId: string,
    amount: Prisma.Decimal | number | null | undefined,
    actor: AuthenticatedUser,
    unitId?: string | null,
  ): Promise<{ allowed: boolean; limit: number | null; reason?: string }> {
    const property = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { id: true, tenantId: true, operatingModel: true, settings: { select: { ownerApprovalLimit: true } } },
    });
    const limit = property?.settings?.ownerApprovalLimit == null ? null : Number(property.settings.ownerApprovalLimit);
    if (!property || property.operatingModel !== 'STANDALONE_PROPERTY') return { allowed: true, limit };
    // A unit job is its primary owner's call; a co-owner decides only within the
    // limit, like a property manager (P2-07). Common-area jobs: any owner —
    // the data model has no property-level primary owner.
    const owner = isPropertyOwner(actor, property);
    const primary = owner && unitId ? await this.primaryOwnerUserId(unitId) : null;
    if (owner && (!primary || primary === actor.id)) return { allowed: true, limit };
    if (limit != null && Number(amount ?? 0) <= limit) return { allowed: true, limit };
    return {
      allowed: false,
      limit,
      reason: owner
        ? "Only this unit's primary owner can approve this"
        : limit == null
          ? 'Only the owner can approve this — no approval limit is set for the property manager'
          : `Above the approval limit of ₹${limit.toLocaleString('en-IN')} — only the owner can approve this`,
    };
  }

  async assertMayApprove(
    communityId: string,
    amount: Prisma.Decimal | number | null | undefined,
    actor: AuthenticatedUser,
    unitId?: string | null,
  ): Promise<void> {
    const { allowed, reason } = await this.decide(communityId, amount, actor, unitId);
    if (!allowed) throw new ForbiddenException(reason);
  }

  /** The login of the unit's current primary owner, if they have one. */
  private async primaryOwnerUserId(unitId: string): Promise<string | null> {
    const o = await this.prisma.unitOwnership.findFirst({
      where: { unitId, isPrimary: true, status: 'ACTIVE', deletedAt: null },
      select: { resident: { select: { userId: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return o?.resident.userId ?? null;
  }
}
