import { Suspense, type ReactNode } from 'react';
import { Link, Navigate, Outlet, useRouterState } from '@tanstack/react-router';
import { motion, useReducedMotion } from 'framer-motion';
import { Activity, CalendarCheck, CloudOff, ListChecks, ShieldCheck, User, Wallet } from 'lucide-react';
import { useAuth, useCommunityFeatures } from '@living/hooks';
import { LoadingState, PasswordChangeGate } from '@living/ui';
import { cn } from '@living/utils';

import { CommunitySwitcher } from './community-switcher';
import { useOnlineStatus } from './offline';
import { useWorker } from './worker';

/**
 * `permission` gates the tab. Gate duty belongs to the SECURITY role, so an
 * electrician or housekeeper never sees the tab at all — rather than seeing one
 * that tells them they have no access, which is both noise and a hint that
 * something is there to find.
 */
const TABS = [
  { to: '/', label: 'Today', icon: CalendarCheck, match: (p: string) => p === '/' },
  { to: '/jobs', label: 'Jobs', icon: ListChecks, match: (p: string) => p.startsWith('/jobs') },
  {
    to: '/gate',
    label: 'Gate',
    icon: ShieldCheck,
    match: (p: string) => p.startsWith('/gate'),
    permission: 'gate:entry:view',
  },
  { to: '/activity', label: 'Activity', icon: Activity, match: (p: string) => p.startsWith('/activity') },
  // Vendors only — staff are salaried, so there is nothing for them here.
  { to: '/earnings', label: 'Earnings', icon: Wallet, match: (p: string) => p.startsWith('/earnings'), vendorOnly: true },
  { to: '/profile', label: 'Profile', icon: User, match: (p: string) => p.startsWith('/profile') },
] as const satisfies ReadonlyArray<{
  to: string;
  label: string;
  icon: typeof Activity;
  match: (p: string) => boolean;
  permission?: string;
  vendorOnly?: boolean;
}>;

/** The mobile field shell: a scrollable page over a fixed bottom tab bar,
 *  centred and framed on tablet/desktop. */
export function MobileShell() {
  const { status, session } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  if (status === 'loading') return <LoadingState className="h-dvh" label="Loading your work…" />;
  if (status === 'unauthenticated') return <Navigate to="/login" />;
  // One-time password (or required 2FA) — the API serves nothing else until
  // it is resolved, so show the screen that resolves it instead of the app.
  if (session?.user?.mustChangePassword || session?.user?.mfaSetupRequired) {
    return <PasswordChangeGate mfaSetupRequired={!session.user.mustChangePassword} />;
  }

  return (
    <div className="relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-page sm:my-4 sm:h-[calc(100dvh-2rem)] sm:rounded-2xl sm:border sm:border-border-subtle sm:shadow-lg">
      <div className="living-ambient" aria-hidden />
      <OfflineBanner />
      <main className="relative z-[1] flex-1 overflow-y-auto overscroll-contain pb-28">
        <PageFade key={pathname}>
          <Suspense fallback={<LoadingState className="mt-20" label="Loading…" />}>
            <Outlet />
          </Suspense>
        </PageFade>
      </main>
      <BottomNav pathname={pathname} />
    </div>
  );
}

/** A persistent, high-contrast banner when the device drops offline — the app
 *  keeps working from cache and queues changes, so this reassures rather than blocks. */
function OfflineBanner() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-[var(--warning-bg)] px-4 py-1.5 text-xs font-medium text-[var(--warning-fg,var(--warning))]"
    >
      <CloudOff className="h-3.5 w-3.5" /> Offline — showing your last sync. Changes will send when you reconnect.
    </div>
  );
}

function PageFade({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

function BottomNav({ pathname }: { pathname: string }) {
  const { hasPermission } = useAuth();
  const { vendor, communityId } = useWorker();
  // Gate follows the community's switch: off, its API 404s (P0-05).
  const gateOn = useCommunityFeatures(communityId).gateManagement;
  const tabs = TABS.filter(
    (t) =>
      (!('permission' in t) || hasPermission(t.permission)) &&
      (!('vendorOnly' in t) || !!vendor) &&
      (t.to !== '/gate' || gateOn),
  );

  const reduced = useReducedMotion();
  return (
    // Floating glass dock: the active tab sits in a pill that slides between
    // tabs, and only it shows its label (same pattern as the resident app).
    <nav
      aria-label="Primary"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-4"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 14px)' }}
    >
      <ul className="living-glass pointer-events-auto mx-auto flex max-w-md items-stretch gap-1 rounded-pill border p-1.5">
        {tabs.map((t) => {
          const active = t.match(pathname);
          return (
            <li
              key={t.to}
              className={cn('relative', active ? 'flex-[1.6]' : 'flex-1')}
              style={{ transition: 'flex-grow 380ms var(--ease-out)' }}
            >
              {active && (
                <motion.span
                  layoutId="dock-pill"
                  className="absolute inset-0 rounded-pill bg-brand"
                  style={{ boxShadow: '0 6px 18px color-mix(in oklab, var(--brand-primary) 35%, transparent)' }}
                  transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <Link
                to={t.to as string}
                aria-current={active ? 'page' : undefined}
                aria-label={t.label}
                className="relative flex min-h-[52px] items-center justify-center gap-1.5 rounded-pill px-2 transition-transform focus-visible:shadow-ring focus-visible:outline-none active:scale-[0.96]"
              >
                <t.icon className={cn('h-5 w-5 shrink-0 transition-colors', active ? 'text-brand-fg' : 'text-muted')} />
                {active && <span className="truncate text-xs font-semibold text-brand-fg">{t.label}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** A screen header with a title and optional subtitle/right slot. */
export function ScreenHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-3 px-4 pb-3 pt-6">
      <div className="min-w-0">
        {subtitle && <p className="text-2xs font-semibold uppercase tracking-wider text-subtle">{subtitle}</p>}
        <h1 className="truncate font-display text-h2 leading-none tracking-tight text-strong">{title}</h1>
      </div>
      {/* In the shared header so every screen can switch. Renders nothing for
          the single-community worker, which is almost everybody. */}
      <div className="flex shrink-0 items-center gap-2">
        <CommunitySwitcher />
        {right}
      </div>
    </header>
  );
}
