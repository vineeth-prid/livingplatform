import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { PERMISSIONS, ROLE_KEYS, SYSTEM_ROLES } from '../rbac/rbac.constants';
import { ApprovalPolicyService } from '../work-order/approval-policy.service';
import { QuotationDecisionService } from './quotation-decision.service';
import { ProcurementService } from './procurement.service';
import { formatQuotationNumber, priceQuotation } from './quotation-math';

const user = (over: Partial<AuthenticatedUser>): AuthenticatedUser =>
  ({ id: 'u', email: 'u@x', tenantId: 't1', tenantIds: ['t1'], roles: [], permissions: [], ...over }) as AuthenticatedUser;

const owner = user({ id: 'owner', roles: [{ key: ROLE_KEYS.PROPERTY_OWNER, scope: 'TENANT', communityId: null }] as never });
const pm = user({ id: 'pm', roles: [{ key: ROLE_KEYS.FACILITY_MANAGER, scope: 'COMMUNITY', communityId: 'p1' }] as never });

describe('quotation math (P2-05)', () => {
  it('rounds each line and its tax to the paisa, and the parts add up', () => {
    const q = priceQuotation([
      { kind: 'LABOUR', description: 'Fit tap', qty: 1, unitPrice: 450, taxRate: 18 },
      { kind: 'MATERIAL', description: 'Cartridge', qty: 3, unitPrice: '333.33', taxRate: 18 },
      { kind: 'OTHER', description: 'Transport', qty: '1.5', unitPrice: '99.99' },
    ]);
    expect(q.lines.map((l) => l.amount.toFixed(2))).toEqual(['450.00', '999.99', '149.99']);
    expect(q.lines.map((l) => l.tax.toFixed(2))).toEqual(['81.00', '180.00', '0.00']);
    expect(q.subtotal.toFixed(2)).toBe('1599.98');
    expect(q.tax.toFixed(2)).toBe('261.00');
    expect(q.total.toFixed(2)).toBe('1860.98');
    expect(q.labour.add(q.material).toFixed(2)).toBe(q.total.toFixed(2));
    expect(q.labour.toFixed(2)).toBe('531.00');
  });

  it('numbers QTN-000123 and marks revisions', () => {
    expect(formatQuotationNumber(123)).toBe('QTN-000123');
    expect(formatQuotationNumber(123, 2)).toBe('QTN-000123-R2');
  });
});

describe('approval limit (P2-07, property manager optional)', () => {
  const policy = (limit: number | null, model = 'STANDALONE_PROPERTY') =>
    new ApprovalPolicyService({
      community: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'p1', tenantId: 't1', operatingModel: model,
          settings: { ownerApprovalLimit: limit == null ? null : new Prisma.Decimal(limit) },
        }),
      },
    } as never);

  it('owner decides any amount, limit or not', async () => {
    await expect(policy(null).assertMayApprove('p1', 999999, owner)).resolves.toBeUndefined();
    await expect(policy(1000).assertMayApprove('p1', 5000, owner)).resolves.toBeUndefined();
  });

  it('property manager decides up to the limit', async () => {
    await expect(policy(1000).assertMayApprove('p1', 1000, pm)).resolves.toBeUndefined();
  });

  it('property manager over the limit is refused', async () => {
    await expect(policy(1000).assertMayApprove('p1', 1000.01, pm)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('with no limit set, only the owner decides (no PM needed)', async () => {
    await expect(policy(null).assertMayApprove('p1', 1, pm)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('an owner of another portfolio is not this property’s owner', async () => {
    const stranger = user({ tenantId: 't2', roles: owner.roles });
    await expect(policy(null).assertMayApprove('p1', 1, stranger)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('communities are untouched: the permission alone decides', async () => {
    await expect(policy(null, 'RESIDENTIAL_COMMUNITY').assertMayApprove('p1', 999999, pm)).resolves.toBeUndefined();
  });
});

describe('roles (P2-03)', () => {
  const perms = (key: string) => SYSTEM_ROLES.find((r) => r.key === key)!.permissions as string[];

  it('LIVING_OPS works the desk and holds no settings, user or approval power', () => {
    const ops = perms(ROLE_KEYS.LIVING_OPS);
    expect(ops).toEqual(expect.arrayContaining([PERMISSIONS.PROCUREMENT_DISPATCH, PERMISSIONS.QUOTATION_SUBMIT, PERMISSIONS.SITE_VISIT_SCHEDULE]));
    expect(ops.some((p) => /^(settings|user|role|community:update|tenant)/.test(p))).toBe(false);
    expect(ops).not.toContain(PERMISSIONS.QUOTATION_APPROVE);
    expect(ops).not.toContain(PERMISSIONS.WORKORDER_APPROVE);
  });

  it('a caretaker escalates and follows, never accepts', () => {
    const ct = perms(ROLE_KEYS.CARETAKER);
    expect(ct).toContain(PERMISSIONS.PROCUREMENT_ESCALATE);
    expect(ct).not.toContain(PERMISSIONS.QUOTATION_APPROVE);
  });

  it('owner and property manager may decide', () => {
    expect(perms(ROLE_KEYS.PROPERTY_OWNER)).toContain(PERMISSIONS.QUOTATION_APPROVE);
    expect(perms(ROLE_KEYS.FACILITY_MANAGER)).toContain(PERMISSIONS.QUOTATION_APPROVE);
  });
});

describe('accepting a quotation (P2-06)', () => {
  const quote = {
    id: 'q1', communityId: 'p1', workOrderId: 'wo1', vendorId: 'v1', status: 'SUBMITTED',
    validUntil: new Date(Date.now() + 86_400_000), total: new Prisma.Decimal('1180.00'),
    workOrder: { unitId: 'unit-1' },
    lines: [{ kind: 'LABOUR', description: 'x', qty: new Prisma.Decimal(1), unitPrice: new Prisma.Decimal(1000), taxRate: new Prisma.Decimal(18) }],
  };

  const setup = (status = 'SUBMITTED') => {
    const tx = { quotation: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) } };
    const prisma = { quotation: { findFirst: jest.fn().mockResolvedValue({ ...quote, status }) } };
    const workOrders = {
      approveWithVendor: jest.fn(async (_id: string, _in: unknown, _a: unknown, within: (t: unknown) => Promise<void>) => within(tx)),
    };
    const procurement = { job: jest.fn().mockResolvedValue({ job: 'wo1' }), publish: jest.fn() };
    const svc = new QuotationDecisionService(
      prisma as never,
      { assert: jest.fn() } as never,
      { assertMayApprove: jest.fn() } as never,
      workOrders as never,
      { record: jest.fn() } as never,
      procurement as never,
    );
    return { svc, tx, workOrders, procurement };
  };

  it('accepts, rejects the siblings, approves and assigns the vendor in one go', async () => {
    const { svc, tx, workOrders, procurement } = setup();
    await svc.accept('p1', 'q1', {}, owner);
    const [id, input] = workOrders.approveWithVendor.mock.calls[0] as unknown as [string, { labour: Prisma.Decimal }];
    expect(id).toBe('wo1');
    expect(input).toMatchObject({ vendorId: 'v1', reference: 'q1' });
    expect(input.labour.toFixed(2)).toBe('1180.00');
    expect(tx.quotation.updateMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { id: 'q1', status: 'SUBMITTED' } }));
    expect(tx.quotation.updateMany.mock.calls[1][0]).toMatchObject({
      where: { workOrderId: 'wo1', id: { not: 'q1' } },
      data: { status: 'REJECTED' },
    });
    expect(procurement.publish).toHaveBeenCalledWith('procurement.quotation_decided', 'p1', 'wo1', owner, expect.objectContaining({ decision: 'ACCEPTED' }));
  });

  it('is idempotent: accepting again returns the job without touching anything', async () => {
    const { svc, workOrders } = setup('ACCEPTED');
    await expect(svc.accept('p1', 'q1', {}, owner)).resolves.toEqual({ job: 'wo1' });
    expect(workOrders.approveWithVendor).not.toHaveBeenCalled();
  });

  it('a rejected or withdrawn quote cannot be accepted', async () => {
    const { svc } = setup('WITHDRAWN');
    await expect(svc.accept('p1', 'q1', {}, owner)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('quotation expiry (P2-05)', () => {
  it('marks submitted quotes past validity EXPIRED', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 2 });
    const svc = new ProcurementService({ quotation: { updateMany } } as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const now = new Date('2027-01-10T00:00:00Z');
    await expect(svc.expireStale(now)).resolves.toBe(2);
    expect(updateMany).toHaveBeenCalledWith({ where: { status: 'SUBMITTED', validUntil: { lt: now } }, data: { status: 'EXPIRED' } });
  });
});

describe('approval: unit jobs belong to the unit’s primary owner (P2-07)', () => {
  const policy = (primaryUserId: string | null, limit: number | null = 5000) =>
    new ApprovalPolicyService({
      community: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'p1', tenantId: 't1', operatingModel: 'STANDALONE_PROPERTY',
          settings: { ownerApprovalLimit: limit == null ? null : new Prisma.Decimal(limit) },
        }),
      },
      unitOwnership: {
        findFirst: jest.fn().mockResolvedValue(primaryUserId ? { resident: { userId: primaryUserId } } : null),
      },
    } as never);
  const coOwner = user({ id: 'co', roles: [{ key: ROLE_KEYS.PROPERTY_OWNER, scope: 'TENANT', communityId: null }] as never });

  it('the primary owner decides any amount on their unit', async () => {
    await expect(policy('owner').decide('p1', 90_000, owner, 'unit-1')).resolves.toMatchObject({ allowed: true });
  });

  it('a non-primary co-owner is refused above the limit (403)', async () => {
    await expect(policy('owner').assertMayApprove('p1', 90_000, coOwner, 'unit-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a co-owner still decides within the limit, like a property manager', async () => {
    await expect(policy('owner').decide('p1', 1000, coOwner, 'unit-1')).resolves.toMatchObject({ allowed: true });
  });

  it('a unit with no primary owner login, or a common-area job, is any owner’s call', async () => {
    await expect(policy(null).decide('p1', 90_000, coOwner, 'unit-1')).resolves.toMatchObject({ allowed: true });
    await expect(policy('owner').decide('p1', 90_000, coOwner, null)).resolves.toMatchObject({ allowed: true });
  });
});
