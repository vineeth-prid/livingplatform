import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { PermissionResolverService } from '../../modules/rbac/permission-resolver.service';
import { communityOf, PermissionsGuard } from './permissions.guard';

/** Permission enforcement — the caller must hold EVERY required permission. */
describe('PermissionsGuard', () => {
  const makeContext = (
    permissions: string[] | undefined,
    req: Record<string, unknown> = {},
  ): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ ...(permissions ? { user: { permissions } } : {}), ...req }),
      }),
      getHandler: () => undefined,
      getClass: () => undefined,
    }) as unknown as ExecutionContext;

  const resolver = { forCommunity: jest.fn() };
  const makeGuard = (required: string[] | undefined) => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(required),
    } as unknown as Reflector;
    return new PermissionsGuard(reflector, resolver as unknown as PermissionResolverService);
  };

  beforeEach(() => resolver.forCommunity.mockReset());

  it('allows when no permissions are required', async () => {
    await expect(makeGuard(undefined).canActivate(makeContext(['x']))).resolves.toBe(true);
  });

  it('allows when the user holds all required permissions', async () => {
    const guard = makeGuard(['unit:read', 'unit:create']);
    const ctx = makeContext(['unit:read', 'unit:create', 'community:read']);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(resolver.forCommunity).not.toHaveBeenCalled();
  });

  it('forbids when a required permission is missing', async () => {
    const guard = makeGuard(['unit:delete']);
    await expect(guard.canActivate(makeContext(['unit:read']))).rejects.toThrow(ForbiddenException);
  });

  it('forbids an unauthenticated request', async () => {
    const guard = makeGuard(['unit:read']);
    await expect(guard.canActivate(makeContext(undefined))).rejects.toThrow(ForbiddenException);
  });

  it('uses the per-community set on a community route', async () => {
    resolver.forCommunity.mockResolvedValue(['ticket:view']);
    const guard = makeGuard(['workorder:approve']);
    const ctx = makeContext(['workorder:approve', 'ticket:view'], { params: { communityId: 'A' } });
    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    expect(resolver.forCommunity).toHaveBeenCalledWith(expect.anything(), 'A');
  });
});

describe('communityOf', () => {
  it('reads the path param, then the query, then the body', () => {
    expect(communityOf({ params: { communityId: 'p' }, query: { communityId: 'q' } })).toBe('p');
    expect(communityOf({ query: { communityId: 'q' }, body: { communityId: 'b' } })).toBe('q');
    expect(communityOf({ body: { communityId: 'b' } })).toBe('b');
    expect(communityOf({ query: { communityId: ['a', 'b'] } })).toBeNull();
    expect(communityOf({})).toBeNull();
  });
});
