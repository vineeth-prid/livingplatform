import { type FC, lazy } from 'react';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from '@tanstack/react-router';
import { DashboardLayout } from './routes/dashboard-layout';
import { LoginPage } from './pages/login';
import { NotFoundPage } from './pages/not-found';
import { parseListSearch } from './features/master-data';

// Every page is loaded on first visit, so the first screen downloads only what
// it needs. These used to ship in the main bundle (incl. the design showcase).
const DashboardPage = lazy(() => import('./features/dashboard/dashboard-page').then((m) => ({ default: m.DashboardPage })));
const TicketsListPage = lazy(() => import('./features/tickets/tickets-list').then((m) => ({ default: m.TicketsListPage })));
const TicketDetailPage = lazy(() => import('./features/tickets/ticket-detail').then((m) => ({ default: m.TicketDetailPage })));
const ServiceRequestsListPage = lazy(() => import('./features/service-requests/sr-list').then((m) => ({ default: m.ServiceRequestsListPage })));
const ServiceRequestDetailPage = lazy(() => import('./features/service-requests/sr-detail').then((m) => ({ default: m.ServiceRequestDetailPage })));
const WorkOrdersListPage = lazy(() => import('./features/work-orders/wo-list').then((m) => ({ default: m.WorkOrdersListPage })));
const WorkOrderDetailPage = lazy(() => import('./features/work-orders/wo-detail').then((m) => ({ default: m.WorkOrderDetailPage })));
const DesignSystemPage = lazy(() => import('./pages/design-system').then((m) => ({ default: m.DesignSystemPage })));
const CommunityOverviewPage = lazy(() => import('./features/community/community-overview').then((m) => ({ default: m.CommunityOverviewPage })));
const ResidentsListPage = lazy(() => import('./features/residents/residents-list').then((m) => ({ default: m.ResidentsListPage })));
const ResidentDetailPage = lazy(() => import('./features/residents/resident-detail').then((m) => ({ default: m.ResidentDetailPage })));
const StaffListPage = lazy(() => import('./features/staff/staff-list').then((m) => ({ default: m.StaffListPage })));
const StaffDetailPage = lazy(() => import('./features/staff/staff-detail').then((m) => ({ default: m.StaffDetailPage })));
const VendorsListPage = lazy(() => import('./features/vendors/vendors-list').then((m) => ({ default: m.VendorsListPage })));
const VendorDetailPage = lazy(() => import('./features/vendors/vendor-detail').then((m) => ({ default: m.VendorDetailPage })));
const UnitsListPage = lazy(() => import('./features/units/units-list').then((m) => ({ default: m.UnitsListPage })));
const UnitDetailPage = lazy(() => import('./features/units/unit-detail').then((m) => ({ default: m.UnitDetailPage })));

// Asset Management (Frontend Sprint 7) — route-level code splitting.
const AssetsListPage = lazy(() => import('./features/assets/assets-list').then((m) => ({ default: m.AssetsListPage })));
const AssetCreatePage = lazy(() => import('./features/assets/asset-create-page').then((m) => ({ default: m.AssetCreatePage })));
const AssetDetailPage = lazy(() => import('./features/assets/asset-detail').then((m) => ({ default: m.AssetDetailPage })));

// Preventive Maintenance & AMC (Frontend Sprint 8).
const MaintenancePlansPage = lazy(() => import('./features/maintenance/plans-list').then((m) => ({ default: m.MaintenancePlansPage })));
const PlanCreatePage = lazy(() => import('./features/maintenance/plan-create-page').then((m) => ({ default: m.PlanCreatePage })));
const PlanDetailPage = lazy(() => import('./features/maintenance/plan-detail').then((m) => ({ default: m.PlanDetailPage })));
const AmcContractsPage = lazy(() => import('./features/amc/contracts-list').then((m) => ({ default: m.AmcContractsPage })));
const ContractCreatePage = lazy(() => import('./features/amc/contract-create-page').then((m) => ({ default: m.ContractCreatePage })));
const ContractDetailPage = lazy(() => import('./features/amc/contract-detail').then((m) => ({ default: m.ContractDetailPage })));

// Platform-Admin control plane — community provisioning + executive portal.
const AdminCommunitiesPage = lazy(() => import('./features/admin/admin-communities').then((m) => ({ default: m.AdminCommunitiesPage })));
const PlatformDashboardPage = lazy(() => import('./features/platform-admin/platform-dashboard').then((m) => ({ default: m.PlatformDashboardPage })));
const PlatformAuditPage = lazy(() => import('./features/platform-admin/platform-audit').then((m) => ({ default: m.PlatformAuditPage })));
const PlatformSystemPage = lazy(() => import('./features/platform-admin/platform-system').then((m) => ({ default: m.PlatformSystemPage })));
const PlatformNotificationsPage = lazy(() => import('./features/platform-admin/platform-notifications').then((m) => ({ default: m.PlatformNotificationsPage })));
const PlatformWhatsAppPage = lazy(() => import('./features/platform-admin/platform-whatsapp').then((m) => ({ default: m.PlatformWhatsAppPage })));
const PlatformPaymentsPage = lazy(() => import('./features/platform-admin/platform-payments').then((m) => ({ default: m.PlatformPaymentsPage })));
const OpsDeskPage = lazy(() => import('./features/platform-admin/ops-desk/ops-desk').then((m) => ({ default: m.OpsDeskPage })));
const OpsJobPage = lazy(() => import('./features/platform-admin/ops-desk/ops-desk').then((m) => ({ default: m.OpsJobPage })));
const ApprovalsPage = lazy(() => import('./features/procurement/approvals').then((m) => ({ default: m.ApprovalsPage })));
const ApprovalDetailPage = lazy(() => import('./features/procurement/approvals').then((m) => ({ default: m.ApprovalDetailPage })));

// Payments & Maintenance Billing (Sprint 11).
const PaymentSettingsPage = lazy(() => import('./features/billing/payment-settings').then((m) => ({ default: m.PaymentSettingsPage })));
const ExpensesPage = lazy(() => import('./features/expenses/expenses-page').then((m) => ({ default: m.ExpensesPage })));
const VendorPayoutsPage = lazy(() => import('./features/vendor-finance/vendor-finance').then((m) => ({ default: m.VendorPayoutsPage })));
const MaintenanceConfigPage = lazy(() => import('./features/billing/maintenance-config').then((m) => ({ default: m.MaintenanceConfigPage })));
const CollectionDashboardPage = lazy(() => import('./features/billing/collection-dashboard').then((m) => ({ default: m.CollectionDashboardPage })));
const NotificationPreferencesPage = lazy(() => import('./features/billing/notification-preferences').then((m) => ({ default: m.NotificationPreferencesPage })));

// Community configuration, service catalog and packages (Sprint 12).
const CommunitySettingsPage = lazy(() => import('./features/settings/community-settings').then((m) => ({ default: m.CommunitySettingsPage })));
const ServicesPage = lazy(() => import('./features/services/services-page').then((m) => ({ default: m.ServicesPage })));
const CategoriesPage = lazy(() => import('./features/categories/categories-page').then((m) => ({ default: m.CategoriesPage })));
const ProfilePage = lazy(() => import('./features/profile/profile-page').then((m) => ({ default: m.ProfilePage })));
const PackagesPage = lazy(() => import('./features/packages/packages-page').then((m) => ({ default: m.PackagesPage })));
const PlatformBusinessPage = lazy(() => import('./features/platform-admin/platform-business').then((m) => ({ default: m.PlatformBusinessPage })));

// Community Operations (Frontend Sprint 9).
// Gate Management (Sprint 13) — delivery register, analytics and audit trail.
const GateDeliveriesPage = lazy(() => import('./features/gate/gate-list').then((m) => ({ default: m.GateDeliveriesPage })));
const GateAnalyticsPage = lazy(() => import('./features/gate/gate-analytics').then((m) => ({ default: m.GateAnalyticsPage })));
const GateEntryDetailPage = lazy(() => import('./features/gate/gate-detail').then((m) => ({ default: m.GateEntryDetailPage })));

const VisitorsPage = lazy(() => import('./features/visitors/visitors-list').then((m) => ({ default: m.VisitorsPage })));
const AmenitiesPage = lazy(() => import('./features/amenities/amenities').then((m) => ({ default: m.AmenitiesPage })));
const BookingsPage = lazy(() => import('./features/bookings/bookings').then((m) => ({ default: m.BookingsPage })));
const DocumentsPage = lazy(() => import('./features/documents/documents').then((m) => ({ default: m.DocumentsPage })));
const AnnouncementsPage = lazy(() => import('./features/announcements/announcements').then((m) => ({ default: m.AnnouncementsPage })));

const editSearch = (s: Record<string, unknown>): { edit?: number } => (s.edit ? { edit: 1 } : {});

const rootRoute = createRootRoute({
  component: Outlet,
  notFoundComponent: NotFoundPage,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
});

// Authenticated shell (layout route with no path).
const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'dashboard',
  component: DashboardLayout,
});

const page = (path: string, component: FC) =>
  createRoute({ getParentRoute: () => dashboardRoute, path, component });

/** A master-data list route with deep-linkable search state. */
const listPage = (path: string, component: FC) =>
  createRoute({ getParentRoute: () => dashboardRoute, path, component, validateSearch: parseListSearch });

/** A detail route with an `$id` param. */
const detailPage = (path: string, component: FC) =>
  createRoute({ getParentRoute: () => dashboardRoute, path, component });

const routeTree = rootRoute.addChildren([
  loginRoute,
  dashboardRoute.addChildren([
    page('/', DashboardPage),
    page('/design-system', DesignSystemPage),

    // Platform-Admin control plane
    createRoute({ getParentRoute: () => dashboardRoute, path: '/admin/dashboard', component: PlatformDashboardPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/admin/audit', component: PlatformAuditPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/admin/system', component: PlatformSystemPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/admin/notifications', component: PlatformNotificationsPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/admin/whatsapp', component: PlatformWhatsAppPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/admin/payments', component: PlatformPaymentsPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/admin/business', component: PlatformBusinessPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/admin/communities', component: AdminCommunitiesPage }),
    page('/admin/operations', OpsDeskPage),
    detailPage('/admin/operations/$communityId/$workOrderId', OpsJobPage),
    page('/approvals', ApprovalsPage),
    detailPage('/approvals/$workOrderId', ApprovalDetailPage),

    // Community & People Management (this sprint)
    page('/community', CommunityOverviewPage),
    listPage('/residents', ResidentsListPage),
    detailPage('/residents/$residentId', ResidentDetailPage),
    listPage('/staff', StaffListPage),
    detailPage('/staff/$staffId', StaffDetailPage),
    listPage('/vendors', VendorsListPage),
    detailPage('/vendors/$vendorId', VendorDetailPage),
    listPage('/units', UnitsListPage),
    detailPage('/units/$unitId', UnitDetailPage),

    // Asset Management (Frontend Sprint 7) — lazy, so declared directly.
    createRoute({ getParentRoute: () => dashboardRoute, path: '/assets', component: AssetsListPage, validateSearch: parseListSearch }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/assets/new', component: AssetCreatePage }),
    createRoute({
      getParentRoute: () => dashboardRoute,
      path: '/assets/$assetId',
      component: AssetDetailPage,
      validateSearch: editSearch,
    }),

    // Preventive Maintenance (Frontend Sprint 8)
    createRoute({ getParentRoute: () => dashboardRoute, path: '/maintenance', component: MaintenancePlansPage, validateSearch: parseListSearch }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/maintenance/new', component: PlanCreatePage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/maintenance/$planId', component: PlanDetailPage, validateSearch: editSearch }),

    // AMC Management (Frontend Sprint 8)
    createRoute({ getParentRoute: () => dashboardRoute, path: '/amc', component: AmcContractsPage, validateSearch: parseListSearch }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/amc/new', component: ContractCreatePage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/amc/$contractId', component: ContractDetailPage, validateSearch: editSearch }),

    // Community Operations (Frontend Sprint 9)
    createRoute({ getParentRoute: () => dashboardRoute, path: '/visitors', component: VisitorsPage, validateSearch: parseListSearch }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/amenities', component: AmenitiesPage, validateSearch: parseListSearch }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/bookings', component: BookingsPage, validateSearch: parseListSearch }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/documents', component: DocumentsPage, validateSearch: parseListSearch }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/announcements', component: AnnouncementsPage, validateSearch: parseListSearch }),

    // Gate Management (Sprint 13). `/gate/analytics` is declared BEFORE
    // `/gate/$entryId`, or the param route would capture it.
    createRoute({ getParentRoute: () => dashboardRoute, path: '/gate', component: GateDeliveriesPage, validateSearch: parseListSearch }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/gate/analytics', component: GateAnalyticsPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/gate/$entryId', component: GateEntryDetailPage }),

    // Payments & Maintenance Billing (Sprint 11)
    createRoute({ getParentRoute: () => dashboardRoute, path: '/billing', component: CollectionDashboardPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/billing/charges', component: MaintenanceConfigPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/billing/payment-settings', component: PaymentSettingsPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/expenses', component: ExpensesPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/vendor-payouts', component: VendorPayoutsPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/billing/notifications', component: NotificationPreferencesPage }),

    // Community configuration, catalog and packages (Sprint 12)
    createRoute({ getParentRoute: () => dashboardRoute, path: '/settings', component: CommunitySettingsPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/services', component: ServicesPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/categories', component: CategoriesPage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/profile', component: ProfilePage }),
    createRoute({ getParentRoute: () => dashboardRoute, path: '/packages', component: PackagesPage }),

    // Operations execution
    listPage('/tickets', TicketsListPage),
    detailPage('/tickets/$ticketId', TicketDetailPage),
    listPage('/service-requests', ServiceRequestsListPage),
    detailPage('/service-requests/$serviceRequestId', ServiceRequestDetailPage),
    listPage('/work-orders', WorkOrdersListPage),
    detailPage('/work-orders/$workOrderId', WorkOrderDetailPage),
  ]),
]);

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  scrollRestoration: true,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
