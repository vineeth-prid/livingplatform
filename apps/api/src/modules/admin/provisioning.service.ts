import { randomBytes } from 'crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma } from '@prisma/client';

import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { slugify } from '../../common/utils/slug';
import { AuthService } from '../auth/auth.service';
import { generateTemporaryPassword } from '../auth/temporary-password';
import { TokensService } from '../auth/tokens.service';
import { DomainEventName } from '../events/domain-events';
import { DomainEventsService } from '../events/domain-events.service';
import { MailService } from '../mail/mail.service';
import { normalizePhone } from '../people/account-provisioning.service';
import { PrismaService } from '../prisma/prisma.service';
import { RbacService } from '../rbac/rbac.service';
import { ROLE_KEYS } from '../rbac/rbac.constants';
import { StorageService } from '../storage/storage.service';
import { TenantContextService } from '../tenancy/tenant-context.service';
import { ProvisionCommunityDto, ProvisionPropertyDto } from './dto/provision-community.dto';

interface RequestMeta {
  userAgent?: string;
  ipAddress?: string;
}

/** A short, strong one-time password the admin hands to the new association admin. */
function generateTempPassword(): string {
  return randomBytes(12).toString('base64url'); // ~16 url-safe chars
}

/**
 * Platform-Admin control plane. Communities are the customer unit: each gets its
 * own tenant (isolation boundary) plus an Association Admin, provisioned
 * atomically. Only a Platform Admin may call this — associations cannot create
 * communities (that control stays with the operator).
 */
@Injectable()
export class ProvisioningService {
  private readonly logger = new Logger(ProvisioningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContextService,
    private readonly storage: StorageService,
    private readonly events: DomainEventsService,
    private readonly rbac: RbacService,
    private readonly tokens: TokensService,
    private readonly auth: AuthService,
    private readonly mail: MailService,
  ) {}

  async provisionCommunity(dto: ProvisionCommunityDto, actor: AuthenticatedUser) {
    if (!this.tenant.isPlatform) {
      throw new ForbiddenException('Only a Platform Admin can provision communities');
    }

    const email = dto.adminEmail.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      throw new ConflictException('A user with this email already exists');
    }

    const associationRole = await this.prisma.role.findFirstOrThrow({
      where: { tenantId: null, key: ROLE_KEYS.ASSOCIATION_ADMIN },
      select: { id: true },
    });

    const temporaryPassword = generateTempPassword();
    const passwordHash = await argon2.hash(temporaryPassword, { type: argon2.argon2id });
    // Tenant slug is globally unique; a random suffix avoids collisions across customers.
    const slug = `${slugify(dto.name)}-${randomBytes(3).toString('hex')}`;

    const { community, admin } = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: dto.name,
          slug,
          status: 'ACTIVE',
          createdById: actor.id,
          updatedById: actor.id,
        },
      });

      const community = await tx.community.create({
        data: {
          tenantId: tenant.id,
          name: dto.name,
          code: dto.code.toUpperCase(),
          slug: slugify(dto.name),
          type: dto.type,
          status: 'ACTIVE',
          city: dto.city,
          state: dto.state,
          timezone: 'Asia/Kolkata',
          createdById: actor.id,
          updatedById: actor.id,
          settings: { create: {} },
        },
      });

      const admin = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: dto.adminFirstName ?? dto.name,
          lastName: dto.adminLastName ?? 'Admin',
          tenantId: tenant.id,
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          mustChangePassword: true,
          createdById: actor.id,
        },
        select: { id: true, email: true, firstName: true, lastName: true },
      });

      // Tenant-scoped grant (communityId null → all communities in this tenant).
      await tx.userRole.create({
        data: { userId: admin.id, roleId: associationRole.id, communityId: null, assignedById: actor.id },
      });

      return { community, admin };
    });

    this.events.publish({
      name: DomainEventName.CommunityCreated,
      ...this.events.from(actor, community.id),
      tenantId: community.tenantId,
      entityId: community.id,
      data: { name: community.name, code: community.code },
    });

    return {
      community: await this.present(community),
      admin: { ...admin, temporaryPassword },
    };
  }

  /**
   * Provision a standalone property and its owner in one transaction (P1-01).
   *
   * Portfolio = tenant. A mobile number that already holds PROPERTY_OWNER
   * tenant-wide adds this building to that tenant, and the existing grant
   * covers it (P1-03). A number known elsewhere (say, a resident of another
   * community) gets a new portfolio with community-scoped grants, since a
   * tenant-wide grant only applies in a user's home tenant. A new number gets
   * a new user in the new tenant with the owner grant tenant-wide.
   */
  async provisionProperty(dto: ProvisionPropertyDto, actor: AuthenticatedUser) {
    if (!this.tenant.isPlatform) {
      throw new ForbiddenException('Only a Platform Admin can provision properties');
    }
    const username = normalizePhone(dto.ownerPhone);
    if (username.length !== 10) {
      throw new ConflictException('A valid 10-digit mobile number is required for the owner');
    }

    const roles = await this.prisma.role.findMany({
      where: { tenantId: null, key: { in: [ROLE_KEYS.PROPERTY_OWNER, ROLE_KEYS.RESIDENT] } },
      select: { id: true, key: true },
    });
    const ownerRoleId = roles.find((r) => r.key === ROLE_KEYS.PROPERTY_OWNER)?.id;
    const residentRoleId = roles.find((r) => r.key === ROLE_KEYS.RESIDENT)?.id;
    if (!ownerRoleId || !residentRoleId) {
      throw new ConflictException('Owner roles are missing — run the seed first');
    }

    const existing = await this.prisma.user.findUnique({
      where: { username },
      select: { id: true, tenantId: true, deletedAt: true },
    });
    if (existing?.deletedAt) throw new ConflictException('This mobile number belongs to a removed account');
    const portfolioTenantId = existing?.tenantId
      ? (
          await this.prisma.userRole.findFirst({
            where: { userId: existing.id, roleId: ownerRoleId, communityId: null },
            select: { id: true },
          })
        )
        ? existing.tenantId
        : null
      : null;

    let temporaryPassword: string | null = null;
    let passwordHash: string | null = null;
    const email = dto.ownerEmail?.toLowerCase() || `${username}@living.local`;
    if (!existing) {
      if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) {
        throw new ConflictException('A user with this email already exists');
      }
      temporaryPassword = generateTemporaryPassword();
      passwordHash = await argon2.hash(temporaryPassword, { type: argon2.argon2id });
    }

    const unitNumbers = generateUnitNumbers(dto);
    const code = dto.code.toUpperCase();
    // Inside an existing portfolio the name may repeat; the code may not.
    const slug = portfolioTenantId ? `${slugify(dto.name)}-${code.toLowerCase()}` : slugify(dto.name);

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const tenantId =
          portfolioTenantId ??
          (
            await tx.tenant.create({
              data: {
                name: `${dto.ownerFirstName} ${dto.ownerLastName}`.trim(),
                slug: `${slugify(dto.ownerFirstName + ' ' + dto.ownerLastName)}-${randomBytes(3).toString('hex')}`,
                status: 'ACTIVE',
                createdById: actor.id,
                updatedById: actor.id,
              },
            })
          ).id;

        const community = await tx.community.create({
          data: {
            tenantId,
            name: dto.name,
            code,
            slug,
            type: dto.type ?? 'APARTMENT',
            operatingModel: 'STANDALONE_PROPERTY',
            status: 'ACTIVE',
            addressLine1: dto.addressLine1,
            city: dto.city,
            state: dto.state,
            pincode: dto.pincode,
            timezone: 'Asia/Kolkata',
            createdById: actor.id,
            updatedById: actor.id,
            settings: { create: STANDALONE_PRESET },
          },
        });

        const block = await tx.block.create({
          data: { communityId: community.id, name: 'Main Building', code: 'MAIN', type: 'TOWER', totalFloors: dto.floors, createdById: actor.id },
        });
        const unitIds: string[] = [];
        for (const { level, numbers } of unitNumbers) {
          const floor = await tx.floor.create({
            data: { communityId: community.id, blockId: block.id, level, name: level === 0 ? 'Ground' : `Floor ${level}`, sortOrder: level, createdById: actor.id },
          });
          for (const unitNumber of numbers) {
            const unit = await tx.unit.create({
              data: { communityId: community.id, blockId: block.id, floorId: floor.id, unitNumber, createdById: actor.id },
              select: { id: true },
            });
            unitIds.push(unit.id);
          }
        }

        const userId =
          existing?.id ??
          (
            await tx.user.create({
              data: {
                tenantId,
                email,
                username,
                passwordHash: passwordHash!,
                mustChangePassword: true,
                firstName: dto.ownerFirstName,
                lastName: dto.ownerLastName,
                status: 'ACTIVE',
                emailVerifiedAt: new Date(),
                createdById: actor.id,
              },
              select: { id: true },
            })
          ).id;

        // Owner grant: tenant-wide in the owner's own portfolio; scoped to this
        // property for an account whose home tenant is elsewhere.
        if (!portfolioTenantId) {
          await tx.userRole.create({
            data: { userId, roleId: ownerRoleId, communityId: existing ? community.id : null, assignedById: actor.id },
          });
        }
        // Resident grant: the owner's homes show in the resident app.
        await tx.userRole.create({
          data: { userId, roleId: residentRoleId, communityId: community.id, assignedById: actor.id },
        });

        const resident = await tx.resident.create({
          data: {
            communityId: community.id,
            userId,
            residentCode: 'R-000001',
            firstName: dto.ownerFirstName,
            lastName: dto.ownerLastName,
            mobile: username,
            email: dto.ownerEmail?.toLowerCase(),
            createdById: actor.id,
            updatedById: actor.id,
          },
          select: { id: true },
        });
        if (unitIds.length) {
          await tx.unitOwnership.createMany({
            data: unitIds.map((unitId) => ({
              communityId: community.id,
              unitId,
              residentId: resident.id,
              isPrimary: true,
              startDate: new Date(),
              createdById: actor.id,
            })),
          });
        }
        return { community, userId, units: unitIds.length };
      });

      this.events.publish({
        name: DomainEventName.CommunityCreated,
        ...this.events.from(actor, result.community.id),
        tenantId: result.community.tenantId,
        entityId: result.community.id,
        data: { name: result.community.name, code: result.community.code },
      });

      return {
        community: await this.present(result.community),
        units: result.units,
        owner: {
          userId: result.userId,
          username,
          addedToExistingPortfolio: !!portfolioTenantId,
          // Only a NEW account has a password to hand over.
          temporaryPassword,
        },
      };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('A property with this code already exists in this portfolio');
      }
      throw e;
    }
  }

  /**
   * Reset the community admin's password and (by default) email it to them.
   *
   * The password is only ever knowable at this moment — it is stored as an
   * argon2 hash — so it is both returned to the caller and sent to the account.
   * The email is awaited rather than fired and forgotten: a platform admin who
   * is told "sent" has already dismissed the only screen showing the credential,
   * so a swallowed SMTP failure would strand the community admin locked out.
   */
  async resetCommunityAdminPassword(communityId: string, actor: AuthenticatedUser, sendEmail: boolean) {
    if (!this.tenant.isPlatform) {
      throw new ForbiddenException('Only a Platform Admin can reset a community admin password');
    }
    const community = await this.prisma.community.findFirst({
      where: { id: communityId, deletedAt: null },
      select: { id: true, tenantId: true, name: true },
    });
    if (!community) throw new NotFoundException('Community not found');

    const admin = await this.findAssociationAdmin(community.tenantId, true);
    if (!admin) throw new NotFoundException('This community has no admin or owner');

    const reset = await this.auth.adminResetPassword(admin.id, actor);

    let emailedTo: string | null = null;
    if (sendEmail) {
      await this.mail.sendAdminTemporaryPassword({
        to: admin.email,
        username: admin.email,
        temporaryPassword: reset.temporaryPassword,
        communityName: community.name,
      });
      emailedTo = admin.email;
    }

    return {
      ...reset,
      email: admin.email,
      emailedTo,
    };
  }

  /**
   * Mints a session for a community's Association Admin so a Platform Admin can
   * operate inside that community ("log in as"). Platform-only; the caller keeps
   * their own tokens client-side to return. The impersonation is audit-logged.
   */
  async loginAsCommunity(communityId: string, actor: AuthenticatedUser, meta: RequestMeta) {
    if (!this.tenant.isPlatform) {
      throw new ForbiddenException('Only a Platform Admin can sign in as a community');
    }

    const community = await this.prisma.community.findFirst({
      where: { id: communityId, deletedAt: null },
      select: { id: true, tenantId: true, name: true },
    });
    if (!community) throw new NotFoundException('Community not found');

    const admin = await this.findAssociationAdmin(community.tenantId, true);
    if (!admin) {
      throw new NotFoundException('This community has no admin or owner to sign in as');
    }

    // ponytail: audit trail via the app log; promote to a domain/audit event if
    // impersonation needs to surface in the in-app audit timeline.
    this.logger.warn(
      `Platform admin ${actor.email} (${actor.id}) signed in as ${admin.email} for community "${community.name}" (${community.id})`,
    );

    const principal = await this.rbac.buildPrincipal({
      id: admin.id, email: admin.email, tenantId: admin.tenantId,
    });
    // Stamp the real operator on the session so every action taken while
    // impersonating stays attributable to them (carried across token refresh).
    const pair = await this.tokens.issuePair(principal, false, meta, { id: actor.id, email: actor.email });

    return {
      ...pair,
      user: {
        id: admin.id,
        email: admin.email,
        firstName: admin.firstName,
        lastName: admin.lastName,
        tenantId: admin.tenantId,
        status: admin.status,
        emailVerified: admin.emailVerifiedAt !== null,
        roles: principal.roles.map((r) => r.key),
      },
    };
  }

  /**
   * The community's Association Admin login, for the operator's Communities
   * table.
   *
   * There is deliberately no way to READ the password back: it is stored as an
   * argon2 hash and nothing on the platform can reverse that — not this
   * endpoint, not the database, not us. The honest affordance is "reset and
   * show the new one once", which is `POST /auth/users/:id/reset-password`.
   * This returns who to reset, so the operator can find the account without
   * impersonating first.
   */
  async communityAdmin(communityId: string) {
    if (!this.tenant.isPlatform) {
      throw new ForbiddenException('Only a Platform Admin can view community admin accounts');
    }

    const community = await this.prisma.community.findFirst({
      where: { id: communityId, deletedAt: null },
      select: { tenantId: true },
    });
    if (!community) throw new NotFoundException('Community not found');

    // Not active-only: an operator most needs this when the account is locked
    // or suspended, which is exactly when an active-only lookup would hide it.
    const admin = await this.findAssociationAdmin(community.tenantId, false);
    if (!admin) throw new NotFoundException('This community has no admin or owner');

    return {
      id: admin.id,
      email: admin.email,
      firstName: admin.firstName,
      lastName: admin.lastName,
      status: admin.status,
      mustChangePassword: admin.mustChangePassword,
      lastLoginAt: admin.lastLoginAt,
    };
  }

  /**
   * The community's admin — oldest first, so it is stable. A standalone
   * property has no Association Admin: its owner runs it, so the owner counts.
   */
  private findAssociationAdmin(tenantId: string, activeOnly: boolean) {
    return this.prisma.user.findFirst({
      where: {
        tenantId,
        deletedAt: null,
        ...(activeOnly ? { status: 'ACTIVE' as const } : {}),
        roles: { some: { role: { key: { in: [ROLE_KEYS.ASSOCIATION_ADMIN, ROLE_KEYS.PROPERTY_OWNER] } } } },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, email: true, firstName: true, lastName: true,
        tenantId: true, status: true, emailVerifiedAt: true,
        mustChangePassword: true, lastLoginAt: true,
      },
    });
  }

  private async present<T extends { logoKey: string | null; coverImageKey: string | null }>(c: T) {
    return {
      ...c,
      logoUrl: await this.storage.signedUrl(c.logoKey),
      coverImageUrl: await this.storage.signedUrl(c.coverImageKey),
    };
  }
}

/**
 * Standalone preset (P1-02): what a single owned building does not use is off.
 * Every switch stays available per property in Settings.
 */
const STANDALONE_PRESET = {
  maintenanceBillingEnabled: false,
  servicePackagesEnabled: false,
  servicesEnabled: false,
  gateManagementEnabled: false,
  amenitiesEnabled: false,
  procurementEnabled: true, // P2-09
  ownerApprovalLimit: null,
  billingMode: 'VENDOR_DIRECT',
} as const;

/** Floors × units per floor → "101, 102, 201…" (ground floor "G01"). */
export function generateUnitNumbers(dto: {
  floors?: number;
  unitsPerFloor?: number;
  startFloor?: number;
  unitPrefix?: string;
}): { level: number; numbers: string[] }[] {
  if (!dto.floors || !dto.unitsPerFloor) return [];
  const start = dto.startFloor ?? 1;
  const prefix = dto.unitPrefix ?? '';
  return Array.from({ length: dto.floors }, (_, i) => {
    const level = start + i;
    const numbers = Array.from({ length: dto.unitsPerFloor! }, (_, n) =>
      `${prefix}${level === 0 ? 'G' : level}${String(n + 1).padStart(2, '0')}`,
    );
    return { level, numbers };
  });
}
