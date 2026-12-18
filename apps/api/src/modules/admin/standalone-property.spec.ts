import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { NotificationEvent, Prisma } from '@prisma/client';

import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import type { AuthService } from '../auth/auth.service';
import type { TokensService } from '../auth/tokens.service';
import type { DomainEventsService } from '../events/domain-events.service';
import type { MailService } from '../mail/mail.service';
import { NotificationPreferenceService } from '../notifications/preferences/notification-preference.service';
import { AccountProvisioningService } from '../people/account-provisioning.service';
import type { PrismaService } from '../prisma/prisma.service';
import { PERMISSIONS as P, ROLE_KEYS, SYSTEM_ROLES } from '../rbac/rbac.constants';
import type { RbacService } from '../rbac/rbac.service';
import type { StorageService } from '../storage/storage.service';
import type { CommunityAccessService } from '../tenancy/community-access.service';
import type { TenantContextService } from '../tenancy/tenant-context.service';
import { VacateNoticeService } from '../vacate-notice/vacate-notice.service';
import { generateUnitNumbers, ProvisioningService } from './provisioning.service';

const actor = { id: 'u-admin', email: 'admin@living.local' } as AuthenticatedUser;
const perms = (key: string) => {
  const role = SYSTEM_ROLES.find((r) => r.key === key)!;
  return new Set<string>(role.permissions === '*' ? [] : role.permissions);
};

describe('Standalone P1 — unit generator', () => {
  it('numbers floors × units, ground floor as G', () => {
    expect(generateUnitNumbers({ floors: 2, unitsPerFloor: 2 })).toEqual([
      { level: 1, numbers: ['101', '102'] },
      { level: 2, numbers: ['201', '202'] },
    ]);
    expect(generateUnitNumbers({ floors: 1, unitsPerFloor: 3, startFloor: 0, unitPrefix: 'A-' })[0]!.numbers)
      .toEqual(['A-G01', 'A-G02', 'A-G03']);
  });

  it('generates nothing without both counts', () => {
    expect(generateUnitNumbers({ floors: 3 })).toEqual([]);
    expect(generateUnitNumbers({})).toEqual([]);
  });
});

describe('Standalone P1 — role grants (P1-04)', () => {
  it('owner holds everything an association admin holds, plus vacate notices', () => {
    const owner = perms(ROLE_KEYS.PROPERTY_OWNER);
    for (const p of perms(ROLE_KEYS.ASSOCIATION_ADMIN)) expect(owner.has(p)).toBe(true);
    expect(owner.has(P.VACATE_NOTICE_READ)).toBe(true);
    expect(owner.has(P.VENDOR_CREATE) && owner.has(P.STAFF_CREATE)).toBe(true);
  });

  it('caretaker triages and recommends but never approves or touches money', () => {
    const c = perms(ROLE_KEYS.CARETAKER);
    for (const p of perms(ROLE_KEYS.STAFF)) expect(c.has(p)).toBe(true);
    expect(c.has(P.WORKORDER_RECOMMEND) && c.has(P.TICKET_ASSIGN) && c.has(P.PROCUREMENT_ESCALATE)).toBe(true);
    expect(c.has(P.WORKORDER_APPROVE)).toBe(false);
    for (const p of c) expect(p).not.toMatch(/^(billing|payment|expense|package|quotation|work-invoice)/);
  });

  it('only occupants raise notices; only owner and property manager read them', () => {
    expect(perms(ROLE_KEYS.RESIDENT).has(P.VACATE_NOTICE_CREATE)).toBe(true);
    const readers = SYSTEM_ROLES.filter(
      (r) => r.permissions !== '*' && (r.permissions as string[]).includes(P.VACATE_NOTICE_READ),
    );
    expect(readers.map((r) => r.key).sort()).toEqual([ROLE_KEYS.FACILITY_MANAGER, ROLE_KEYS.PROPERTY_OWNER].sort());
  });

  it('maps only caretaker and property-manager titles to roles', () => {
    expect(AccountProvisioningService.propertyRoleFor('Caretaker')).toBe(ROLE_KEYS.CARETAKER);
    expect(AccountProvisioningService.propertyRoleFor('property manager')).toBe(ROLE_KEYS.FACILITY_MANAGER);
    expect(AccountProvisioningService.propertyRoleFor('FACILITY_MANAGER')).toBe(ROLE_KEYS.FACILITY_MANAGER);
    expect(AccountProvisioningService.propertyRoleFor('PLUMBER')).toBeNull();
    expect(AccountProvisioningService.propertyRoleFor(null)).toBeNull();
  });
});

describe('Standalone P1 — staff job title → login role (P1-05)', () => {
  const make = (operatingModel: string) => {
    const prisma = {
      community: { findUnique: jest.fn().mockResolvedValue({ operatingModel }) },
      role: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'r-care', key: ROLE_KEYS.CARETAKER },
          { id: 'r-fm', key: ROLE_KEYS.FACILITY_MANAGER },
        ]),
      },
      userRole: { upsert: jest.fn(), deleteMany: jest.fn() },
    };
    return { prisma, svc: new AccountProvisioningService(prisma as unknown as PrismaService) };
  };

  it('grants caretaker and removes property manager in a standalone property', async () => {
    const { prisma, svc } = make('STANDALONE_PROPERTY');
    await svc.syncPropertyRoles('u1', 'c1', 'CARETAKER', 'a1');
    expect(prisma.userRole.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ roleId: 'r-care', communityId: 'c1' }),
    }));
    expect(prisma.userRole.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1', roleId: 'r-fm', communityId: 'c1' } });
  });

  it('never confers a manager role in a community', async () => {
    const { prisma, svc } = make('RESIDENTIAL_COMMUNITY');
    await svc.syncPropertyRoles('u1', 'c1', 'FACILITY_MANAGER', 'a1');
    expect(prisma.role.findMany).not.toHaveBeenCalled();
    expect(prisma.userRole.upsert).not.toHaveBeenCalled();
  });
});

describe('Standalone P1 — vacate notice channels (P1-08)', () => {
  const make = (row: unknown) =>
    new NotificationPreferenceService({
      communityNotificationPreference: { findUnique: jest.fn().mockResolvedValue(row) },
      communitySettings: { findUnique: jest.fn().mockResolvedValue({ emailEnabled: false, whatsappEnabled: false }) },
    } as unknown as PrismaService, {} as never, {} as never);

  it('goes out on all four channels even where the community defaults are off', async () => {
    const r = await make(null).resolve('c1', NotificationEvent.VACATE_NOTICE_RAISED);
    expect(r).toEqual({ enabled: true, channels: ['inapp', 'push', 'email', 'whatsapp'] });
  });

  it('respects a per-event switch-off', async () => {
    const r = await make({ enabled: false }).resolve('c1', NotificationEvent.VACATE_NOTICE_RAISED);
    expect(r.enabled).toBe(false);
  });
});

describe('Standalone P1 — VacateNoticeService', () => {
  const tomorrow = new Date(Date.now() + 86_400_000);
  const notice = {
    id: 'n1', communityId: 'c1', unitId: 'unit-1', intendedMoveOutDate: tomorrow, reason: null,
    status: 'OPEN', withdrawnAt: null, createdAt: new Date(),
    unit: { unitNumber: '101' },
    residentUnit: { resident: { id: 'r1', firstName: 'Ravi', lastName: 'K', mobile: '9000000001' } },
  };
  const make = (opts: { model?: string; occupancy?: unknown; existing?: unknown } = {}) => {
    const tx = {
      vacateNotice: {
        create: jest.fn().mockResolvedValue(notice),
        update: jest.fn().mockResolvedValue({ ...notice, status: 'WITHDRAWN' }),
      },
      residentUnit: { update: jest.fn() },
    };
    const prisma = {
      community: { findUnique: jest.fn().mockResolvedValue({ operatingModel: opts.model ?? 'STANDALONE_PROPERTY' }) },
      residentUnit: {
        findFirst: jest.fn().mockResolvedValue(opts.occupancy === undefined ? { id: 'ru1', unitId: 'unit-1' } : opts.occupancy),
      },
      vacateNotice: { findFirst: jest.fn().mockResolvedValue(opts.existing ?? null) },
      $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const events = { publish: jest.fn(), from: jest.fn().mockReturnValue({}) };
    const access = { assert: jest.fn().mockResolvedValue({ id: 'c1', tenantId: 't1' }) };
    const svc = new VacateNoticeService(
      prisma as unknown as PrismaService,
      access as unknown as CommunityAccessService,
      events as unknown as DomainEventsService,
    );
    return { svc, prisma, tx, events };
  };

  it('is not available in a community (404)', async () => {
    const { svc } = make({ model: 'RESIDENTIAL_COMMUNITY' });
    await expect(svc.raise('c1', { intendedMoveOutDate: tomorrow }, actor)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a past date and a caller with no occupancy', async () => {
    await expect(make().svc.raise('c1', { intendedMoveOutDate: new Date('2020-01-01') }, actor))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(make({ occupancy: null }).svc.raise('c1', { intendedMoveOutDate: tomorrow }, actor))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('records the date on the occupancy and announces it', async () => {
    const { svc, tx, events } = make();
    const out = await svc.raise('c1', { intendedMoveOutDate: tomorrow, reason: ' Job move ' }, actor);
    expect(tx.vacateNotice.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ residentUnitId: 'ru1', raisedById: actor.id, reason: 'Job move' }),
    }));
    expect(tx.residentUnit.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'ru1' }, data: expect.objectContaining({ moveOutDate: tomorrow }),
    }));
    expect(events.publish).toHaveBeenCalledWith(expect.objectContaining({ name: 'vacate_notice.raised', entityId: 'n1' }));
    expect(out.unitNumber).toBe('101');
  });

  it('maps a second open notice to 409', async () => {
    const { svc, tx } = make();
    tx.vacateNotice.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
    );
    await expect(svc.raise('c1', { intendedMoveOutDate: tomorrow }, actor)).rejects.toBeInstanceOf(ConflictException);
  });

  it('lets only the raiser withdraw an open notice, and clears the date', async () => {
    await expect(make({ existing: null }).svc.withdraw('c1', 'n1', actor)).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      make({ existing: { id: 'n1', status: 'WITHDRAWN', residentUnitId: 'ru1' } }).svc.withdraw('c1', 'n1', actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    const { svc, tx } = make({ existing: { id: 'n1', status: 'OPEN', residentUnitId: 'ru1' } });
    const out = await svc.withdraw('c1', 'n1', actor);
    expect(tx.residentUnit.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ moveOutDate: null }) }),
    );
    expect(out.status).toBe('WITHDRAWN');
  });
});

describe('Standalone P1 — provisionProperty (P1-01, P1-03)', () => {
  const dto = {
    name: 'Sai Residency', code: 'sai', ownerFirstName: 'Asha', ownerLastName: 'Rao',
    ownerPhone: '+91 98765 43210', floors: 2, unitsPerFloor: 2,
  };
  const make = (opts: { isPlatform?: boolean; existing?: unknown; ownerGrant?: unknown; failAt?: string } = {}) => {
    const tx = {
      tenant: { create: jest.fn().mockResolvedValue({ id: 't-new' }) },
      community: {
        create: jest.fn().mockImplementation(({ data }) =>
          opts.failAt === 'community'
            ? Promise.reject(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }))
            : Promise.resolve({
                id: 'c-new', tenantId: data.tenantId, name: data.name, code: data.code, logoKey: null, coverImageKey: null,
              }),
        ),
      },
      block: { create: jest.fn().mockResolvedValue({ id: 'b1' }) },
      floor: { create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: `f${data.level}` })) },
      unit: { create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: `u-${data.unitNumber}` })) },
      user: { create: jest.fn().mockResolvedValue({ id: 'owner-new' }) },
      userRole: { create: jest.fn() },
      resident: { create: jest.fn().mockResolvedValue({ id: 'res-1' }) },
      unitOwnership: { createMany: jest.fn() },
    };
    const prisma = {
      role: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'r-owner', key: ROLE_KEYS.PROPERTY_OWNER },
          { id: 'r-res', key: ROLE_KEYS.RESIDENT },
        ]),
      },
      user: {
        findUnique: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(where.username ? opts.existing ?? null : null),
        ),
      },
      userRole: { findFirst: jest.fn().mockResolvedValue(opts.ownerGrant ?? null) },
      $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const svc = new ProvisioningService(
      prisma as unknown as PrismaService,
      { isPlatform: opts.isPlatform ?? true } as unknown as TenantContextService,
      { signedUrl: jest.fn().mockResolvedValue(null) } as unknown as StorageService,
      { publish: jest.fn(), from: jest.fn().mockReturnValue({}) } as unknown as DomainEventsService,
      {} as RbacService, {} as TokensService, {} as AuthService, {} as MailService,
    );
    return { svc, tx };
  };

  it('is platform-only', async () => {
    await expect(make({ isPlatform: false }).svc.provisionProperty(dto, actor)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('creates a portfolio, the building, its units and a tenant-wide owner', async () => {
    const { svc, tx } = make();
    const out = await svc.provisionProperty(dto, actor);
    expect(tx.tenant.create).toHaveBeenCalled();
    const community = tx.community.create.mock.calls[0][0].data;
    expect(community).toMatchObject({ operatingModel: 'STANDALONE_PROPERTY', code: 'SAI', tenantId: 't-new' });
    expect(community.settings.create).toMatchObject({
      gateManagementEnabled: false, amenitiesEnabled: false, maintenanceBillingEnabled: false, procurementEnabled: false,
    });
    expect(tx.block.create.mock.calls[0][0].data.name).toBe('Main Building');
    expect(tx.unit.create).toHaveBeenCalledTimes(4);
    expect(tx.user.create.mock.calls[0][0].data).toMatchObject({
      username: '9876543210', mustChangePassword: true, tenantId: 't-new',
    });
    expect(tx.userRole.create).toHaveBeenCalledWith({ data: expect.objectContaining({ roleId: 'r-owner', communityId: null }) });
    expect(tx.unitOwnership.createMany.mock.calls[0][0].data).toHaveLength(4);
    expect(out.owner.temporaryPassword).toEqual(expect.any(String));
    expect(out.units).toBe(4);
  });

  it('adds to an existing owner portfolio with no new owner grant or password', async () => {
    const { svc, tx } = make({ existing: { id: 'owner-1', tenantId: 't-own' }, ownerGrant: { id: 'g1' } });
    const out = await svc.provisionProperty(dto, actor);
    expect(tx.tenant.create).not.toHaveBeenCalled();
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.community.create.mock.calls[0][0].data.tenantId).toBe('t-own');
    expect(tx.userRole.create).toHaveBeenCalledTimes(1); // the resident grant only
    expect(out.owner).toMatchObject({ addedToExistingPortfolio: true, temporaryPassword: null });
  });

  it('scopes the owner grant to the property for an account from another tenant', async () => {
    const { svc, tx } = make({ existing: { id: 'u-elsewhere', tenantId: 't-other' } });
    await svc.provisionProperty(dto, actor);
    expect(tx.tenant.create).toHaveBeenCalled();
    expect(tx.userRole.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ roleId: 'r-owner', communityId: 'c-new' }),
    });
  });

  it('maps a duplicate code to 409 (the transaction rolls back)', async () => {
    await expect(make({ failAt: 'community' }).svc.provisionProperty(dto, actor)).rejects.toBeInstanceOf(ConflictException);
  });
});
