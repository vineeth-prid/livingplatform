import { RoleScope } from '@prisma/client';

import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import type { PrismaService } from '../prisma/prisma.service';
import { PermissionResolverService } from './permission-resolver.service';
import { PERMISSION_CATALOG, ROLE_KEYS, SYSTEM_ROLES } from './rbac.constants';

/**
 * P0-01 regression: every system role, resolved in two communities.
 *
 * Communities A and B sit in tenants TA and TB; the user's home tenant is TA.
 */
const ALL = PERMISSION_CATALOG.map((p) => p.key as string);
const permsOf = (key: string): string[] => {
  const role = SYSTEM_ROLES.find((r) => r.key === key)!;
  return role.permissions === '*' ? ALL : [...role.permissions];
};
const scopeOf = (key: string) => SYSTEM_ROLES.find((r) => r.key === key)!.scope;

function setup(grants: Array<{ key: string; communityId: string | null }>, homeTenant: string | null = 'TA') {
  const rows = grants.map((g) => ({
    communityId: g.communityId,
    role: { scope: scopeOf(g.key), permissions: permsOf(g.key).map((k) => ({ permission: { key: k } })) },
  }));
  const tenants: Record<string, string> = { A: 'TA', B: 'TB', A2: 'TA' };
  const prisma = {
    userRole: { findMany: jest.fn().mockResolvedValue(rows) },
    community: {
      findFirst: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(tenants[where.id] ? { tenantId: tenants[where.id] } : null),
      ),
    },
  };
  const user: AuthenticatedUser = {
    id: 'u1',
    email: 'u@x',
    tenantId: homeTenant,
    tenantIds: ['TA', 'TB'],
    roles: grants.map((g) => ({ key: g.key, scope: scopeOf(g.key), communityId: g.communityId })),
    permissions: [...new Set(grants.flatMap((g) => permsOf(g.key)))],
  };
  return { svc: new PermissionResolverService(prisma as unknown as PrismaService), user, prisma };
}

describe('PermissionResolverService', () => {
  it('RESIDENT in A and ASSOCIATION_ADMIN of TB: approve only in B', async () => {
    const { svc, user } = setup(
      [
        { key: ROLE_KEYS.RESIDENT, communityId: 'A' },
        { key: ROLE_KEYS.ASSOCIATION_ADMIN, communityId: null },
      ],
      'TB',
    );
    expect(await svc.forCommunity(user, 'A')).not.toContain('workorder:approve');
    expect(await svc.forCommunity(user, 'B')).toContain('workorder:approve');
  });

  it('a community grant does not leak into another community of the same tenant', async () => {
    const { svc, user } = setup([{ key: ROLE_KEYS.FACILITY_MANAGER, communityId: 'A' }]);
    expect(await svc.forCommunity(user, 'A')).toContain('workorder:approve');
    expect(await svc.forCommunity(user, 'A2')).toEqual([]);
  });

  it('PLATFORM_ADMIN keeps every permission everywhere', async () => {
    const { svc, user } = setup([{ key: ROLE_KEYS.PLATFORM_ADMIN, communityId: null }], null);
    expect((await svc.forCommunity(user, 'A')).sort()).toEqual([...ALL].sort());
    expect((await svc.forCommunity(user, 'B')).sort()).toEqual([...ALL].sort());
  });

  it('a tenant-wide grant applies only in the home tenant', async () => {
    const { svc, user } = setup([{ key: ROLE_KEYS.VENDOR, communityId: null }]);
    expect(await svc.forCommunity(user, 'A')).toContain('workorder:start');
    expect(await svc.forCommunity(user, 'B')).toEqual([]);
  });

  // Every existing community role, granted in A only: identical to today in A,
  // nothing in B. This is the "no community-visible change" gate for P0.
  const communityRoles = SYSTEM_ROLES.filter((r) => r.scope === RoleScope.COMMUNITY).map((r) => r.key);
  it.each(communityRoles)('%s granted in A resolves to its full set in A and nothing in B', async (key) => {
    const { svc, user } = setup([{ key, communityId: 'A' }]);
    expect((await svc.forCommunity(user, 'A')).sort()).toEqual([...new Set(permsOf(key))].sort());
    expect(await svc.forCommunity(user, 'B')).toEqual([]);
  });

  it('ASSOCIATION_ADMIN (tenant scope) keeps its full set in its own communities', async () => {
    const { svc, user } = setup([{ key: ROLE_KEYS.ASSOCIATION_ADMIN, communityId: null }]);
    const full = [...new Set(permsOf(ROLE_KEYS.ASSOCIATION_ADMIN))].sort();
    expect((await svc.forCommunity(user, 'A')).sort()).toEqual(full);
    expect((await svc.forCommunity(user, 'A2')).sort()).toEqual(full);
  });

  it('an unknown or unreachable community keeps the token set (the service answers 404)', async () => {
    const { svc, user } = setup([{ key: ROLE_KEYS.RESIDENT, communityId: 'A' }]);
    expect((await svc.forCommunity(user, 'nope')).sort()).toEqual([...user.permissions].sort());
    const far = { ...user, tenantIds: ['TA'] };
    expect((await svc.forCommunity(far, 'B')).sort()).toEqual([...user.permissions].sort());
  });

  it('never grants a permission the token does not carry', async () => {
    const { svc, user } = setup([{ key: ROLE_KEYS.FACILITY_MANAGER, communityId: 'A' }]);
    const narrowed = { ...user, permissions: ['ticket:view'] };
    expect(await svc.forCommunity(narrowed, 'A')).toEqual(['ticket:view']);
  });

  it('caches grants between calls', async () => {
    const { svc, user, prisma } = setup([{ key: ROLE_KEYS.RESIDENT, communityId: 'A' }]);
    await svc.forCommunity(user, 'A');
    await svc.forCommunity(user, 'A');
    expect(prisma.userRole.findMany).toHaveBeenCalledTimes(1);
  });
});
