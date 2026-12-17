import { Injectable } from '@nestjs/common';
import { RoleScope } from '@prisma/client';

import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { PrismaService } from '../prisma/prisma.service';

interface Grant {
  communityId: string | null;
  scope: RoleScope;
  permissions: string[];
}

const GRANT_TTL_MS = 30_000;
const TENANT_TTL_MS = 10 * 60_000;
const MAX_ENTRIES = 5_000;

/**
 * Resolves a user's permissions FOR ONE COMMUNITY (P0-01).
 *
 * The access token carries one flattened set for all of a user's roles. A
 * person who is an owner-approver in one place and a plain resident in another
 * would otherwise hold `workorder:approve` in both. On a route that names a
 * community this narrows the set to the grants that apply there:
 *
 *   - PLATFORM-scope grants apply everywhere;
 *   - a grant for exactly that community applies;
 *   - a grant with no community (tenant-wide: Association Admin, tenant-wide
 *     vendors) applies only inside the user's HOME tenant.
 *
 * The result is intersected with the token's own set, so resolution can only
 * ever remove permissions, never add any the token did not carry.
 *
 * **Singleton by design** — it is used by a global guard, so it depends on
 * PrismaService alone (see ModuleEnabledGuard for why that matters). Caches are
 * per process and short-lived (30 s). That needs no invalidation: a changed
 * grant only reaches the token on the next refresh anyway, and the result is
 * always intersected with the token.
 */
@Injectable()
export class PermissionResolverService {
  private readonly grants = new Map<string, { at: number; value: Grant[] }>();
  private readonly tenants = new Map<string, { at: number; value: string | null }>();

  constructor(private readonly prisma: PrismaService) {}

  async forCommunity(user: AuthenticatedUser, communityId: string): Promise<string[]> {
    const tokenSet = new Set(user.permissions);
    const communityTenant = await this.tenantOf(communityId);

    // Unknown community: leave the decision to the service, which answers 404.
    // A 403 here would leak whether an id exists.
    if (!communityTenant) return [...tokenSet];

    const grants = await this.grantsOf(user.id);
    const applicable = grants.filter(
      (g) =>
        g.scope === RoleScope.PLATFORM ||
        g.communityId === communityId ||
        (g.communityId === null && user.tenantId !== null && communityTenant === user.tenantId),
    );

    // A community the caller cannot reach at all keeps today's behaviour: the
    // tenancy layer turns it into a 404, which must not become a 403 here.
    if (applicable.length === 0 && !(user.tenantIds ?? []).includes(communityTenant)) {
      return [...tokenSet];
    }

    const resolved = new Set<string>();
    for (const g of applicable) for (const p of g.permissions) if (tokenSet.has(p)) resolved.add(p);
    return [...resolved];
  }

  private async grantsOf(userId: string): Promise<Grant[]> {
    const hit = this.grants.get(userId);
    if (hit && Date.now() - hit.at < GRANT_TTL_MS) return hit.value;

    const rows = await this.prisma.userRole.findMany({
      where: { userId },
      select: {
        communityId: true,
        role: {
          select: { scope: true, permissions: { select: { permission: { select: { key: true } } } } },
        },
      },
    });
    const value = rows.map((r) => ({
      communityId: r.communityId,
      scope: r.role.scope,
      permissions: r.role.permissions.map((p) => p.permission.key),
    }));
    this.remember(this.grants, userId, value);
    return value;
  }

  private async tenantOf(communityId: string): Promise<string | null> {
    const hit = this.tenants.get(communityId);
    if (hit && Date.now() - hit.at < TENANT_TTL_MS) return hit.value;
    const row = await this.prisma.community.findFirst({
      where: { id: communityId, deletedAt: null },
      select: { tenantId: true },
    });
    const value = row?.tenantId ?? null;
    this.remember(this.tenants, communityId, value);
    return value;
  }

  // ponytail: whole-map clear at MAX_ENTRIES; an LRU only if memory ever matters.
  private remember<T>(map: Map<string, { at: number; value: T }>, key: string, value: T) {
    if (map.size >= MAX_ENTRIES) map.clear();
    map.set(key, { at: Date.now(), value });
  }
}
