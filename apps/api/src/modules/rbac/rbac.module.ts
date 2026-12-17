import { Global, Module } from '@nestjs/common';

import { PermissionResolverService } from './permission-resolver.service';
import { RbacController } from './rbac.controller';
import { RbacService } from './rbac.service';

/** Global so the PermissionsGuard (an APP_GUARD) and every module that changes
 *  a role grant can reach the per-community permission resolver. */
@Global()
@Module({
  controllers: [RbacController],
  providers: [RbacService, PermissionResolverService],
  exports: [RbacService, PermissionResolverService],
})
export class RbacModule {}
