import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { PermissionResolverService } from '../../modules/rbac/permission-resolver.service';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import type { AuthenticatedUser } from '../types/authenticated-user';

interface GuardedRequest {
  user?: AuthenticatedUser;
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: unknown;
}

/** The community a request acts in: path param, then `?communityId=`, then body. */
export function communityOf(req: GuardedRequest): string | null {
  const fromParam = req.params?.communityId;
  if (fromParam) return fromParam;
  const fromQuery = req.query?.communityId;
  if (typeof fromQuery === 'string' && fromQuery) return fromQuery;
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body === 'object' && typeof body.communityId === 'string' && body.communityId) {
    return body.communityId;
  }
  return null;
}

/**
 * Allows the request only if the user holds EVERY required permission.
 *
 * On a route that names a community the permissions are those of the user's
 * grants that apply IN THAT COMMUNITY (PermissionResolverService). Routes with
 * no community keep the token's flattened set, with no database round-trip.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly resolver: PermissionResolverService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest<GuardedRequest>();
    const { user } = req;
    if (!user) throw new ForbiddenException('Authentication required');

    const communityId = communityOf(req);
    const held = new Set(
      communityId ? await this.resolver.forCommunity(user, communityId) : user.permissions,
    );
    const missing = required.filter((p) => !held.has(p));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `Missing required permission(s): ${missing.join(', ')}`,
      );
    }
    return true;
  }
}
