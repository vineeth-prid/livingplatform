import { describe, expect, it } from 'vitest';

import { parseCost } from '../features/work-orders/wo-verification';
import { vocabulary } from '@living/utils';

import { applyModuleToggles, applyVocabulary, platformNav, sections } from './dashboard-layout';

const hrefs = (s: ReturnType<typeof applyModuleToggles>) => s.flatMap((x) => x.items.map((i) => i.href));
const on = { maintenanceBilling: true, servicePackages: true, services: true };

describe('portal navigation follows community modules', () => {
  it('shows Services, Packages and Expenses when everything is on', () => {
    const nav = hrefs(applyModuleToggles(sections, on, true));
    expect(nav).toEqual(expect.arrayContaining(['/services', '/packages', '/service-requests', '/expenses']));
  });

  it('Services off hides the catalogue and packages, keeps service-request history', () => {
    const nav = hrefs(applyModuleToggles(sections, { ...on, services: false }, true));
    expect(nav).not.toContain('/services');
    expect(nav).not.toContain('/packages');
    expect(nav).toContain('/service-requests');
    expect(nav).toContain('/work-orders');
  });

  it('Expenses stay when maintenance billing is off, and need expense:read', () => {
    expect(hrefs(applyModuleToggles(sections, { ...on, maintenanceBilling: false }, true))).toContain('/expenses');
    expect(hrefs(applyModuleToggles(sections, on, false))).not.toContain('/expenses');
  });
});

describe('gate and amenity toggles (P0-05)', () => {
  it('gate off hides gate, gate analytics and visitors', () => {
    const nav = hrefs(applyModuleToggles(sections, { ...on, gateManagement: false }, true));
    expect(nav).not.toContain('/gate');
    expect(nav).not.toContain('/gate/analytics');
    expect(nav).not.toContain('/visitors');
    expect(nav).toContain('/amenities');
  });

  it('amenities off hides amenities and bookings', () => {
    const nav = hrefs(applyModuleToggles(sections, { ...on, amenities: false }, true));
    expect(nav).not.toContain('/amenities');
    expect(nav).not.toContain('/bookings');
    expect(nav).toContain('/gate');
  });
});

describe('vocabulary map (P0-06)', () => {
  const labels = (s: ReturnType<typeof applyVocabulary>) =>
    s.map((x) => [x.title ?? '', ...x.items.map((i) => i.label)]);

  it('community labels are identical to today', () => {
    expect(labels(applyVocabulary(sections, vocabulary('RESIDENTIAL_COMMUNITY')))).toEqual(labels(sections));
    expect(labels(applyVocabulary(sections, vocabulary(undefined)))).toEqual(labels(sections));
    expect(labels(applyVocabulary(sections, vocabulary('RESIDENTIAL_COMMUNITY')))).toMatchInlineSnapshot(`
      [
        [
          "",
          "Dashboard",
        ],
        [
          "Operations",
          "Tickets",
          "Service requests",
          "Work orders",
          "Approvals",
          "Assets",
          "Maintenance",
          "AMC",
        ],
        [
          "Community",
          "Community",
          "Units",
          "Residents",
          "Staff",
          "Vendors",
          "Vendor payouts",
          "Settings",
        ],
        [
          "Billing",
          "Collection",
          "Expenses",
          "Maintenance charges",
          "Payment settings",
          "Notifications",
        ],
        [
          "Catalog",
          "Services",
          "Categories",
          "Packages",
        ],
        [
          "Community ops",
          "Visitors",
          "Gate",
          "Gate analytics",
          "Amenities",
          "Bookings",
          "Documents",
          "Announcements",
        ],
      ]
    `);
  });

  it('a standalone property reads Property and Occupants', () => {
    const flat = labels(applyVocabulary(sections, vocabulary('STANDALONE_PROPERTY'))).flat();
    expect(flat).toContain('Property');
    expect(flat).toContain('Occupants');
    expect(flat).toContain('Property ops');
    expect(flat).not.toContain('Residents');
  });
});

describe('parseCost', () => {
  it('accepts rupees with up to two decimals, blank as no value', () => {
    expect(parseCost('')).toBeUndefined();
    expect(parseCost('2500')).toBe(2500);
    expect(parseCost('99.5')).toBe(99.5);
    expect(parseCost('-1')).toBeNaN();
    expect(parseCost('1.234')).toBeNaN();
  });
});

describe('procurement navigation (P2-03, P2-11)', () => {
  it('Approvals shows only with procurement on and quotation:approve', () => {
    expect(hrefs(applyModuleToggles(sections, on, true))).not.toContain('/approvals');
    expect(hrefs(applyModuleToggles(sections, { ...on, procurement: true }, true, true, false))).not.toContain('/approvals');
    expect(hrefs(applyModuleToggles(sections, { ...on, procurement: true }, true, true, true))).toContain('/approvals');
  });

  it('Living Operations sees only the desk; a platform admin sees everything', () => {
    const ops = new Set(['procurement:dispatch']);
    expect(platformNav((p) => ops.has(p)).items.map((i) => i.href)).toEqual(['/admin/operations']);
    const admin = platformNav(() => true).items.map((i) => i.href);
    expect(admin).toEqual(expect.arrayContaining(['/admin/dashboard', '/admin/communities', '/admin/operations']));
  });
});
