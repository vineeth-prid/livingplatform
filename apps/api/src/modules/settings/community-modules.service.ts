import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

/** Models a route can be gated through by record id (see @ModuleEntity). */
export type ModuleEntityModel = 'amenity' | 'amenityBooking' | 'visitor' | 'gateEntry' | 'gate';

/** The optional modules a community can switch on or off. */
export interface CommunityFeatures {
  maintenanceBilling: boolean;
  servicePackages: boolean;
  /** Master switch for the whole Services section (catalogue, bookings, packages). */
  services: boolean;
  // Gate Management (Sprint 13). Carried here rather than on the settings
  // document because residents need them and hold no `settings:read` — this
  // endpoint exists precisely to answer "what should I render?" cheaply.
  gateManagement: boolean;
  gateApproval: boolean;
  /** Whether the resident app plays a chime + vibrates for a gate popup. */
  gateSound: boolean;
  /** Amenities and bookings (P0-04). */
  amenities: boolean;
  /** Site inspection + quotations (Standalone Property). Off by default. */
  procurement: boolean;
}

const NOT_ENABLED: Partial<Record<keyof CommunityFeatures, string>> = {
  maintenanceBilling: 'Maintenance billing is not enabled for this community',
  services: 'Services are turned off for this community',
  servicePackages: 'Service packages are not enabled for this community',
  gateManagement: 'Gate management is not enabled for this community',
  amenities: 'Amenities are not enabled for this community',
  procurement: 'Procurement is not enabled for this community',
};

/** Every optional module is ON until a community says otherwise — except
 *  procurement, which only standalone properties switch on. */
const DEFAULTS: CommunityFeatures = {
  maintenanceBilling: true,
  servicePackages: true,
  services: true,
  gateManagement: true,
  gateApproval: true,
  gateSound: true,
  amenities: true,
  procurement: false,
};

/**
 * Reads community module toggles. **Deliberately a singleton.**
 *
 * This exists as its own service, rather than as methods on SettingsService,
 * because of who needs to ask the question:
 *
 *   • `ModuleEnabledGuard` is a global APP_GUARD
 *   • `BillingSchedulerService` owns `@Cron` handlers
 *
 * Neither may be request-scoped. `SettingsService` is — it injects
 * `CommunityAccessService`, which injects the REQUEST-scoped
 * `TenantContextService` — and Nest bubbles that scope to every consumer. A
 * request-scoped global guard resolves `@Inject(REQUEST)` on every single
 * request, and `ScheduleModule` only discovers cron handlers on singletons, so
 * a request-scoped scheduler silently never runs.
 *
 * So this class depends on PrismaService and nothing else. Adding any
 * request-scoped dependency here would break both of those consumers again —
 * community-modules.spec.ts asserts it stays resolvable as a singleton.
 *
 * Tenant scoping is not lost: the guard only gates routes whose service layer
 * already calls `CommunityAccessService.assert(communityId)`, and reading two
 * booleans for an id the caller cannot reach leaks nothing.
 */
@Injectable()
export class CommunityModulesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Which modules a community runs. A community with no settings row yet gets
   * the defaults — that is what keeps the toggles non-breaking for every
   * community that predates them.
   */
  async features(communityId: string): Promise<CommunityFeatures> {
    const row = await this.prisma.communitySettings.findUnique({
      where: { communityId },
      select: {
        maintenanceBillingEnabled: true,
        servicePackagesEnabled: true,
        servicesEnabled: true,
        gateManagementEnabled: true,
        gateApprovalEnabled: true,
        gateSoundEnabled: true,
        amenitiesEnabled: true,
        procurementEnabled: true,
      },
    });
    if (!row) return { ...DEFAULTS };
    return {
      maintenanceBilling: row.maintenanceBillingEnabled,
      servicePackages: row.servicePackagesEnabled,
      services: row.servicesEnabled,
      gateManagement: row.gateManagementEnabled,
      gateApproval: row.gateApprovalEnabled,
      gateSound: row.gateSoundEnabled,
      amenities: row.amenitiesEnabled,
      procurement: row.procurementEnabled,
    };
  }

  async isEnabled(communityId: string, feature: keyof CommunityFeatures): Promise<boolean> {
    return (await this.features(communityId))[feature];
  }

  /**
   * Guard for maintenance-billing reads and writes. 404 rather than 403: for a
   * community that has not enabled the module these endpoints genuinely do not
   * exist, and a 403 would confirm the feature is merely switched off.
   */
  async assertEnabled(communityId: string, feature: keyof CommunityFeatures): Promise<void> {
    if (await this.isEnabled(communityId, feature)) return;
    throw new NotFoundException(NOT_ENABLED[feature] ?? 'This module is not enabled for this community');
  }

  /** The community a record belongs to, for id-only routes. Null when unknown. */
  async communityOfEntity(model: ModuleEntityModel, id: string): Promise<string | null> {
    const delegate = this.prisma[model] as unknown as {
      findUnique(args: { where: { id: string }; select: { communityId: true } }): Promise<{ communityId: string } | null>;
    };
    const row = await delegate.findUnique({ where: { id }, select: { communityId: true } });
    return row?.communityId ?? null;
  }

  /** Bulk lookup for dashboards and the nightly sweep — one query instead of N. */
  async maintenanceEnabledByCommunity(communityIds: string[]): Promise<Map<string, boolean>> {
    if (communityIds.length === 0) return new Map();
    const rows = await this.prisma.communitySettings.findMany({
      where: { communityId: { in: communityIds } },
      select: { communityId: true, maintenanceBillingEnabled: true },
    });
    const byId = new Map(rows.map((r) => [r.communityId, r.maintenanceBillingEnabled]));
    return new Map(
      communityIds.map((id) => [id, byId.get(id) ?? DEFAULTS.maintenanceBilling]),
    );
  }
}
