import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { paginate, type Paginated } from '../../common/dto/pagination.dto';
import { resolveSort } from '../../common/dto/list-query.dto';
import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { DomainEventName } from '../events/domain-events';
import { DomainEventsService } from '../events/domain-events.service';
import { AccountProvisioningService } from '../people/account-provisioning.service';
import { UserLinkService } from '../people/user-link.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { CommunityAccessService } from '../tenancy/community-access.service';
import {
  CreateStaffDto,
  QueryStaffDto,
  UpdateStaffDto,
} from './dto/staff.dto';

const SORTABLE = ['firstName', 'lastName', 'employeeId', 'role', 'createdAt', 'status'] as const;

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CommunityAccessService,
    private readonly storage: StorageService,
    private readonly userLink: UserLinkService,
    private readonly accounts: AccountProvisioningService,
    private readonly events: DomainEventsService,
  ) {}

  async create(communityId: string, dto: CreateStaffDto, actor: AuthenticatedUser) {
    const community = await this.access.assert(communityId);
    if (dto.userId) {
      await this.userLink.assertLinkable(dto.userId, community.tenantId);
    }

    // A NEW login comes back with its own one-time password, shown to the admin once.
    const login = dto.userId
      ? { userId: dto.userId, temporaryPassword: null }
      : await this.accounts.provisionLoginWithCredential({
          kind: 'staff',
          tenantId: community.tenantId,
          communityId,
          phone: dto.phone,
          firstName: dto.firstName,
          lastName: dto.lastName,
          email: dto.email,
          actorId: actor.id,
        });
    const userId = login.userId;
    const employeeId = dto.employeeId ?? (await this.nextEmployeeId(communityId));

    const staff = await this.prisma.staff.create({
      data: {
        communityId,
        userId,
        employeeId,
        firstName: dto.firstName,
        lastName: dto.lastName,
        role: dto.role,
        department: dto.department,
        categories: dto.categories ?? [],
        phone: dto.phone,
        email: dto.email,
        photoKey: dto.photoKey,
        status: dto.status ?? 'ACTIVE',
        metadata: dto.metadata as Prisma.InputJsonValue | undefined,
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
    // Gate duty follows the job title the admin picked. Security staff get the
    // SECURITY role in addition to STAFF; everyone else gets nothing extra.
    await this.accounts.syncSecurityRole(
      staff.userId,
      communityId,
      AccountProvisioningService.isSecurityJobRole(staff.role),
      actor.id,
    );
    await this.accounts.syncPropertyRoles(staff.userId, communityId, staff.role, actor.id);

    this.events.publish({
      name: DomainEventName.StaffCreated,
      ...this.events.from(actor, communityId),
      entityId: staff.id,
      data: { employeeId: staff.employeeId, role: staff.role },
    });
    return { ...(await this.present(staff)), temporaryPassword: login.temporaryPassword };
  }

  /**
   * The caller's OWN staff record(s).
   *
   * Self-service, so it carries no RBAC permission — the STAFF role holds no
   * `staff:read`, and a staff member must still be able to discover which
   * profile and community they belong to in order to see their own work. Scoped
   * entirely by `userId = caller`, so there is nothing to leak. Mirrors
   * `/residents/me`.
   */
  async findMine(user: AuthenticatedUser) {
    const staff = await this.prisma.staff.findMany({
      where: { userId: user.id, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    return { items: await Promise.all(staff.map((s) => this.present(s))) };
  }

  async findMany(communityId: string, query: QueryStaffDto): Promise<Paginated<unknown>> {
    await this.access.assert(communityId);
    const where: Prisma.StaffWhereInput = {
      communityId,
      deletedAt: null,
      ...(query.role ? { role: query.role } : {}),
      ...(query.department ? { department: query.department } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { firstName: { contains: query.search, mode: 'insensitive' } },
              { lastName: { contains: query.search, mode: 'insensitive' } },
              { employeeId: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.staff.findMany({
        where,
        orderBy: resolveSort(query, SORTABLE, 'createdAt'),
        skip: query.skip,
        take: query.take,
      }),
      this.prisma.staff.count({ where }),
    ]);
    return paginate(await Promise.all(items.map((s) => this.present(s))), total, query);
  }

  async findOne(id: string) {
    const staff = await this.prisma.staff.findFirst({
      where: { id, deletedAt: null },
    });
    if (!staff) throw new NotFoundException('Staff not found');
    await this.access.assert(staff.communityId);
    return this.present(staff);
  }

  async update(id: string, dto: UpdateStaffDto, actor: AuthenticatedUser) {
    const existing = await this.findOne(id);
    if (dto.userId) {
      const community = await this.access.assert(existing.communityId);
      await this.userLink.assertLinkable(dto.userId, community.tenantId, {
        kind: 'staff',
        id,
      });
    }
    // The mobile IS the login username, so it has to move on the account too —
    // before the profile is saved, so a clash fails the whole edit rather than
    // leaving the profile on a number the person cannot sign in with.
    if (dto.phone) {
      await this.accounts.syncLoginPhone({
        userId: existing.userId,
        oldPhone: existing.phone,
        newPhone: dto.phone,
        actorId: actor.id,
      });
    }

    await this.storage.assertOwnedKey(dto.photoKey, `communities/${existing.communityId}`, existing.photoKey);
    const staff = await this.prisma.staff.update({
      where: { id },
      data: {
        userId: dto.userId,
        employeeId: dto.employeeId,
        firstName: dto.firstName,
        lastName: dto.lastName,
        role: dto.role,
        department: dto.department,
        categories: dto.categories,
        phone: dto.phone,
        email: dto.email,
        photoKey: dto.photoKey,
        status: dto.status,
        metadata: dto.metadata as Prisma.InputJsonValue | undefined,
        updatedById: actor.id,
      },
    });

    // Moving someone on or off the gate takes effect here. Without this the
    // grant would be frozen at whatever they were first provisioned as, so a
    // demoted guard would keep gate access indefinitely.
    await this.accounts.syncSecurityRole(
      staff.userId,
      staff.communityId,
      AccountProvisioningService.isSecurityJobRole(staff.role),
      actor.id,
    );
    await this.accounts.syncPropertyRoles(staff.userId, staff.communityId, staff.role, actor.id);

    return this.present(staff);
  }

  /**
   * Create the login this staff member never got.
   *
   * Provisioning links an account to the FIRST profile on a phone number, so a
   * second person sharing one is created with `userId` null and can never sign
   * in. Nothing in the portal could fix that — which is what "reset password
   * does not work for staff" actually was: no account to reset, and no way to
   * make one.
   */
  async createLogin(id: string, actor: AuthenticatedUser) {
    const staff = await this.findOne(id);
    if (staff.userId) {
      throw new BadRequestException('This person already has a login — reset it instead');
    }
    const community = await this.access.assert(staff.communityId);
    const result = await this.accounts.provisionMissingLogin({
      kind: 'staff',
      tenantId: community.tenantId,
      communityId: staff.communityId,
      phone: staff.phone,
      firstName: staff.firstName,
      lastName: staff.lastName,
      email: staff.email,
      actorId: actor.id,
    });
    await this.prisma.staff.update({
      where: { id },
      data: { userId: result.userId, updatedById: actor.id },
    });
    // A guard provisioned late still needs gate access.
    await this.accounts.syncSecurityRole(
      result.userId,
      staff.communityId,
      AccountProvisioningService.isSecurityJobRole(staff.role),
      actor.id,
    );
    await this.accounts.syncPropertyRoles(result.userId, staff.communityId, staff.role, actor.id);
    return {
      userId: result.userId,
      username: staff.phone,
      temporaryPassword: result.temporaryPassword,
    };
  }

  async remove(id: string, actor: AuthenticatedUser) {
    const existing = await this.findOne(id);
    await this.prisma.staff.update({
      where: { id },
      data: { deletedAt: new Date(), updatedById: actor.id },
    });
    // A removed staff member must lose gate access immediately, not at their
    // next token refresh with a still-valid grant behind it.
    await this.accounts.syncSecurityRole(
      existing.userId,
      existing.communityId,
      false,
      actor.id,
    );
    await this.accounts.syncPropertyRoles(existing.userId, existing.communityId, null, actor.id);
    return { id, deleted: true };
  }

  private async nextEmployeeId(communityId: string): Promise<string> {
    const count = await this.prisma.staff.count({ where: { communityId } });
    return `EMP-${String(count + 1).padStart(4, '0')}`;
  }

  private async present<T extends { photoKey: string | null }>(staff: T) {
    return { ...staff, photoUrl: await this.storage.signedUrl(staff.photoKey) };
  }
}
