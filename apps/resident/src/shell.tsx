import { Suspense, type ReactNode } from 'react';
import { Link, Navigate, Outlet, useRouterState } from '@tanstack/react-router';
import { motion, useReducedMotion } from 'framer-motion';
import { Home, LayoutGrid, ListChecks, Sparkles, User } from 'lucide-react';
import { useAuth, useCommunityFeatures } from '@living/hooks';
import { LoadingState, PasswordChangeGate } from '@living/ui';
import { cn, vocabulary } from '@living/utils';

import { useResidentCommunity } from './community';
import { CommunitySwitcher } from './community-switcher';

import { AnnouncementBanner } from './announcement-banner';
import { GateAlerts } from './gate/gate-alerts';
import { InstallBanner } from './pwa/install';

const TABS = [
  { to: '/', label: 'Home', icon: Home, match: (p: string) => p === '/' },
  { to: '/services', label: 'Services', icon: LayoutGrid, match: (p: string) => p.startsWith('/services') },
  { to: '/requests', label: 'Requests', icon: ListChecks, match: (p: string) => p.startsWith('/requests') },
  { to: '/community', label: 'Community', icon: Sparkles, match: (p: string) => p.startsWith('/community') },
  { to: '/profile', label: 'Profile', icon: User, match: (p: string) => p.startsWith('/profile') },
] as const;

/** The mobile shell: a scrollable page area over a fixed bottom tab bar.
 *  One responsive layout — centred and framed on tablet/desktop. */
export function MobileShell() {
  const { status, session } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  if (status === 'loading') return <LoadingState className="h-dvh" label="Welcome back…" />;
  if (status === 'unauthenticated') return <Navigate to="/login" />;
  // One-time password (or required 2FA) — the API serves nothing else until
  // it is resolved, so show the screen that resolves it instead of the app.
  if (session?.user?.mustChangePassword || session?.user?.mfaSetupRequired) {
    return <PasswordChangeGate mfaSetupRequired={!session.user.mustChangePassword} />;
  }

  return (
    <div className="mx-auto flex h-dvh max-w-md flex-col bg-page sm:my-4 sm:h-[calc(100dvh-2rem)] sm:rounded-2xl sm:border sm:border-border-subtle sm:shadow-lg sm:overflow-hidden">
      <main className="flex-1 overflow-y-auto overscroll-contain pb-24">
        <PageFade key={pathname}>
          {/* Screens load on first open; show the app's own loader meanwhile. */}
          <Suspense fallback={<LoadingState className="h-[60vh]" />}>
            <Outlet />
          </Suspense>
        </PageFade>
      </main>
      {/* Sits above the tab bar; renders nothing unless the app is installable. */}
      <InstallBanner />
      {/* Mounted once, outside the routed area: a delivery at the gate must
          interrupt the resident wherever they are in the app. */}
      <GateAlerts />
      <AnnouncementBanner />
      <BottomNav pathname={pathname} />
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
  // The Services tab follows the community's Services switch.
  const { communityId, community } = useResidentCommunity();
  const servicesOn = useCommunityFeatures(communityId).services;
  // "Property" instead of "Community" for a standalone property (P0-06).
  const word = vocabulary(community?.operatingModel);
  const tabs = servicesOn ? TABS : TABS.filter((t) => t.to !== '/services');
  return (
    <nav
      aria-label="Primary"
      className="absolute inset-x-0 bottom-0 z-20 border-t border-border-subtle bg-raised/90 backdrop-blur-md sm:absolute"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className="mx-auto flex max-w-md items-stretch justify-around">
        {tabs.map((t) => {
          const active = t.match(pathname);
          return (
            <li key={t.to} className="flex-1">
              <Link
                to={t.to as string}
                aria-current={active ? 'page' : undefined}
                className="flex min-h-[56px] flex-col items-center justify-center gap-1 py-2 focus-visible:outline-none"
              >
                <t.icon className={cn('h-5 w-5 transition-colors', active ? 'text-brand' : 'text-subtle')} />
                <span className={cn('text-2xs font-medium transition-colors', active ? 'text-brand' : 'text-subtle')}>{word(t.label)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** A screen header with an optional back button — used inside tab screens. */
export function ScreenHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-3 px-4 pb-3 pt-6">
      <div className="min-w-0">
        {subtitle && <p className="text-2xs font-semibold uppercase tracking-wider text-subtle">{subtitle}</p>}
        <h1 className="truncate font-display text-h2 leading-none tracking-tight text-strong">{title}</h1>
      </div>
      {/* Lives in the shared header so EVERY screen can switch, not just the
          one that happened to get the control. Renders nothing for the single-
          community resident, which is almost everybody. */}
      <div className="flex shrink-0 items-center gap-2">
        <CommunitySwitcher />
        {right}
      </div>
    </header>
  );
}
