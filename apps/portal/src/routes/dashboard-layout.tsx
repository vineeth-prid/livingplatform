import { Suspense, useEffect, useMemo } from 'react';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import {
  Activity, BellRing, Boxes, Building2, CalendarCheck, CalendarClock, CreditCard, DoorOpen,
  FileSignature, FileText, Hammer, HandCoins, HardHat, Headset, Inbox, LayoutDashboard, LifeBuoy, Megaphone, MessageCircle,
  Package, Receipt, ReceiptIndianRupee, Server, Settings, ShieldCheck, Sparkles, Store, Tags, TrendingUp, Truck,
  User, UserRound, Users, Wallet, Wrench,
} from 'lucide-react';
import { useAuth, useCommunityFeatures } from '@living/hooks';
import {
  AppShell, DropdownMenuItem, LoadingState, ProfileMenu, ThemeSwitch, WorkspaceSwitcher,
  useCommandPalette, useCommunityBranding, type NavSection,
} from '@living/ui';
import { applyCommunityTheme } from '@living/design-system';
import { vocabulary } from '@living/utils';

import { useCommunity } from '../features/community/community-context';
import { clearImpersonation, exitImpersonation, getImpersonation } from '../features/admin/impersonation';
import { ChangePasswordGate } from '../pages/change-password';
import { MfaSetupGate } from '../pages/mfa-setup';
import { RequireAuth } from './guards';

// Foundation nav — feature sprints extend these sections. Hrefs are illustrative;
// the pages themselves are built in later sprints (this sprint ships only the shell).
export const sections: NavSection[] = [
  {
    items: [
      { label: 'Dashboard', icon: LayoutDashboard, href: '/' },
    ],
  },
  {
    title: 'Operations',
    items: [
      { label: 'Tickets', icon: LifeBuoy, href: '/tickets' },
      { label: 'Service requests', icon: Wrench, href: '/service-requests' },
      { label: 'Work orders', icon: Hammer, href: '/work-orders' },
      { label: 'Approvals', icon: Inbox, href: '/approvals' },
      { label: 'Assets', icon: Boxes, href: '/assets' },
      { label: 'Maintenance', icon: CalendarClock, href: '/maintenance' },
      { label: 'AMC', icon: FileSignature, href: '/amc' },
    ],
  },
  {
    title: 'Community',
    items: [
      { label: 'Community', icon: Building2, href: '/community' },
      { label: 'Units', icon: DoorOpen, href: '/units' },
      { label: 'Residents', icon: Users, href: '/residents' },
      { label: 'Staff', icon: HardHat, href: '/staff' },
      { label: 'Vendors', icon: Store, href: '/vendors' },
      { label: 'Vendor payouts', icon: HandCoins, href: '/vendor-payouts' },
      { label: 'Settings', icon: Settings, href: '/settings' },
    ],
  },
  {
    title: 'Billing',
    items: [
      { label: 'Collection', icon: Wallet, href: '/billing' },
      { label: 'Expenses', icon: ReceiptIndianRupee, href: '/expenses' },
      { label: 'Maintenance charges', icon: Receipt, href: '/billing/charges' },
      { label: 'Payment settings', icon: CreditCard, href: '/billing/payment-settings' },
      { label: 'Notifications', icon: BellRing, href: '/billing/notifications' },
    ],
  },
  {
    title: 'Catalog',
    items: [
      { label: 'Services', icon: Wrench, href: '/services' },
      { label: 'Categories', icon: Tags, href: '/categories' },
      { label: 'Packages', icon: Package, href: '/packages' },
    ],
  },
  {
    title: 'Community ops',
    items: [
      { label: 'Visitors', icon: UserRound, href: '/visitors' },
      { label: 'Gate', icon: Truck, href: '/gate' },
      { label: 'Gate analytics', icon: TrendingUp, href: '/gate/analytics' },
      { label: 'Amenities', icon: Sparkles, href: '/amenities' },
      { label: 'Bookings', icon: CalendarCheck, href: '/bookings' },
      { label: 'Documents', icon: FileText, href: '/documents' },
      { label: 'Announcements', icon: Megaphone, href: '/announcements' },
    ],
  },
];

// Platform-Admin-only portal — the executive command centre for Living itself.
// Deliberately excludes operational modules (tickets, residents, work orders …)
// which belong to the Community Admin, not the platform operator.
const adminSection: NavSection = {
  title: 'Platform admin',
  items: [
    { label: 'Dashboard', icon: LayoutDashboard, href: '/admin/dashboard' },
    { label: 'Audit & monitoring', icon: Activity, href: '/admin/audit' },
    { label: 'System', icon: Server, href: '/admin/system' },
    { label: 'Notifications', icon: Megaphone, href: '/admin/notifications' },
    { label: 'WhatsApp', icon: MessageCircle, href: '/admin/whatsapp' },
    { label: 'Payments', icon: CreditCard, href: '/admin/payments' },
    { label: 'Business', icon: TrendingUp, href: '/admin/business' },
    { label: 'Community management', icon: ShieldCheck, href: '/admin/communities' },
    { label: 'Operations desk', icon: Headset, href: '/admin/operations' },
  ],
};

/**
 * Platform roles see only what they can open: Living Operations gets the desk
 * and nothing else (P2-03); a platform admin holds every permission.
 */
export function platformNav(has: (p: string) => boolean): NavSection {
  return {
    ...adminSection,
    items: adminSection.items.filter((i) =>
      i.href === '/admin/operations' ? has('procurement:dispatch') : has('tenant:read'),
    ),
  };
}

/**
 * Drop nav items whose community module is switched off.
 *
 * The API already 404s those routes, so this is not the security boundary — it
 * is what stops the portal advertising a module the community does not run.
 */
export function applyModuleToggles(
  navSections: NavSection[],
  features: {
    maintenanceBilling: boolean;
    servicePackages: boolean;
    services: boolean;
    gateManagement?: boolean;
    amenities?: boolean;
    procurement?: boolean;
  },
  canReadExpenses: boolean,
  canReadVendorFinance = true,
  canApproveQuotes = false,
): NavSection[] {
  const hidden = new Set<string>();
  // Quotation approvals: standalone properties only, owner and property manager.
  if (!features.procurement || !canApproveQuotes) hidden.add('/approvals');
  if (!canReadVendorFinance) hidden.add('/vendor-payouts');
  if (!features.maintenanceBilling) {
    hidden.add('/billing');
    hidden.add('/billing/charges');
    hidden.add('/billing/payment-settings');
  }
  if (!features.servicePackages) hidden.add('/packages');
  // Services section off: the catalogue and packages go. Service requests stay
  // as read-only history so open jobs can still be followed and closed.
  if (!features.services) {
    hidden.add('/services');
    hidden.add('/packages');
  }
  // Gate and amenities: their routes 404 when off (P0-05), so their screens go.
  if (features.gateManagement === false) {
    hidden.add('/gate');
    hidden.add('/gate/analytics');
    hidden.add('/visitors');
  }
  if (features.amenities === false) {
    hidden.add('/amenities');
    hidden.add('/bookings');
  }
  if (!canReadExpenses) hidden.add('/expenses');
  if (hidden.size === 0) return navSections;

  return navSections
    .map((section) => ({ ...section, items: section.items.filter((i) => !hidden.has(i.href)) }))
    .filter((section) => section.items.length > 0);
}

/** Nav labels in the active community's vocabulary (P0-06). Identity for communities. */
export function applyVocabulary(navSections: NavSection[], t: (term: string) => string): NavSection[] {
  return navSections.map((section) => ({
    ...section,
    title: section.title ? t(section.title) : section.title,
    items: section.items.map((item) => ({ ...item, label: t(item.label) })),
  }));
}

/** The authenticated dashboard shell wrapping every protected route. */
export function DashboardLayout() {
  const { session, logout, hasPermission } = useAuth();
  const { communities, community, communityId, setCommunityId } = useCommunity();
  const navigate = useNavigate();
  const commandPalette = useCommandPalette();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  // Platform Admins run the control plane only — provisioning/config. The
  // operational sections (assets, AMC, tickets, community ops…) belong to the
  // association that runs each community, so a Platform Admin never sees them.
  const isPlatform = (session?.roles ?? []).some((r) => r.scope === 'PLATFORM');
  const features = useCommunityFeatures(isPlatform ? null : communityId);
  // The admin portal wears the community's theme; the platform console stays Living.
  useCommunityBranding(isPlatform ? null : communityId);
  useEffect(() => {
    if (isPlatform) applyCommunityTheme(null);
  }, [isPlatform]);
  const canReadExpenses = hasPermission('expense:read');
  const canReadVendorFinance = hasPermission('vendor-finance:read');
  const canApproveQuotes = hasPermission('quotation:approve');
  const operatingModel = community?.operatingModel;
  const visibleSections = useMemo(
    () =>
      isPlatform
        ? [platformNav(hasPermission)]
        : applyVocabulary(
            applyModuleToggles(sections, features, canReadExpenses, canReadVendorFinance, canApproveQuotes),
            vocabulary(operatingModel),
          ),
    [isPlatform, hasPermission, features, canReadExpenses, canReadVendorFinance, canApproveQuotes, operatingModel],
  );

  // A Platform Admin has no operational dashboard — land them on the executive
  // one; Living Operations lands on the desk, the only screen it has.
  const platformHome = hasPermission('tenant:read') ? '/admin/dashboard' : '/admin/operations';
  useEffect(() => {
    if (isPlatform && pathname === '/') {
      navigate({ to: platformHome, replace: true });
    }
  }, [isPlatform, pathname, navigate, platformHome]);

  // Register global command-palette actions for navigation.
  useEffect(() => {
    const items = visibleSections.flatMap((s) => s.items);
    return commandPalette.register(
      items.map((item) => ({
        id: `nav:${item.href}`,
        label: item.label,
        group: 'Navigate',
        perform: () => navigate({ to: item.href }),
      })),
    );
  }, [commandPalette, navigate, visibleSections]);

  const user = session?.user;
  const fullName = user ? `${user.firstName} ${user.lastName}` : 'Living';
  // Non-reactive (only changes across a full reload) — read once per render.
  const impersonating = getImpersonation();

  return (
    <RequireAuth>
      {user?.mustChangePassword && !impersonating ? (
        <ChangePasswordGate />
      ) : user?.mfaSetupRequired && !impersonating ? (
        <MfaSetupGate />
      ) : (
      <AppShell
        sections={visibleSections}
        activeHref={pathname}
        breadcrumbs={[{ label: 'Living' }, { label: 'Dashboard' }]}
        onSearchClick={commandPalette.open}
        renderLink={(item, content) => (
          <Link to={item.href} className="block">
            {content}
          </Link>
        )}
        sidebarHeader={
          isPlatform ? (
            <div className="flex items-center gap-2 px-1 py-1.5">
              <ShieldCheck className="h-5 w-5 text-brand" />
              <span className="text-sm font-semibold text-strong">Platform admin</span>
            </div>
          ) : (
            <WorkspaceSwitcher
              workspaces={communities.map((c) => ({
                id: c.id,
                name: c.name,
                subtitle: [c.city, c.state].filter(Boolean).join(', ') || undefined,
                logoUrl: c.logoUrl,
              }))}
              activeId={communityId ?? undefined}
              onSelect={setCommunityId}
            />
          )
        }
        headerRight={
          <div className="flex items-center gap-2">
            <ThemeSwitch />
            <ProfileMenu
              name={fullName}
              email={user?.email ?? ''}
              // The default "Profile" item is an inert placeholder with no
              // handler — supplying our own is what makes it actually open.
              extraItems={
                <DropdownMenuItem onSelect={() => void navigate({ to: '/profile' })}>
                  <User className="h-4 w-4" /> My profile
                </DropdownMenuItem>
              }
              onSignOut={() => {
                clearImpersonation();
                void logout().then(() => navigate({ to: '/login' }));
              }}
            />
          </div>
        }
      >
        {impersonating && (
          <div className="flex items-center justify-between gap-3 bg-brand px-4 py-2 text-inverse">
            <span className="text-sm font-medium">
              Viewing <strong>{impersonating}</strong> as its admin — changes apply to this community.
            </span>
            <button
              type="button"
              onClick={exitImpersonation}
              className="rounded-control border border-white/30 px-3 py-1 text-sm font-medium transition-colors hover:bg-white/15"
            >
              Exit to platform admin
            </button>
          </div>
        )}
        <Suspense fallback={<LoadingState className="h-[60vh]" />}>
          <Outlet />
        </Suspense>
      </AppShell>
      )}
    </RequireAuth>
  );
}
