import { useCallback, useState, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useIsDesktop } from '@living/hooks';

import { drawer, reduce, scrim } from '../motion';
import { Header, type Breadcrumb } from './header';
import { Sidebar, type NavSection, type NavItem } from './sidebar';

const MotionContent = motion.create(DialogPrimitive.Content);
const COLLAPSE_KEY = 'living.sidebarCollapsed';

/**
 * The responsive application shell: a fixed sidebar on desktop, a slide-in
 * drawer on mobile, and a sticky header. One component drives every viewport —
 * no duplicate layouts. `onSearchClick` wires to the command palette.
 */
export function AppShell({
  sections,
  activeHref,
  breadcrumbs,
  renderLink,
  renderCrumb,
  sidebarHeader,
  sidebarFooter,
  headerRight,
  onSearchClick,
  notificationCount,
  children,
}: {
  sections: NavSection[];
  activeHref?: string;
  breadcrumbs?: Breadcrumb[];
  renderLink: (item: NavItem, content: ReactNode, active: boolean) => ReactNode;
  renderCrumb?: (crumb: Breadcrumb, content: ReactNode) => ReactNode;
  sidebarHeader?: ReactNode;
  sidebarFooter?: ReactNode;
  headerRight?: ReactNode;
  onSearchClick?: () => void;
  notificationCount?: number;
  children: ReactNode;
}) {
  const isDesktop = useIsDesktop();
  const [mobileOpen, setMobileOpen] = useState(false);
  const reduced = useReducedMotion() ?? false;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* storage unavailable: keep it for this session only */
      }
      return !c;
    });
  }, []);

  const sidebar = (closeOnNav: boolean) => (
    <Sidebar
      className={closeOnNav ? undefined : 'rounded-2xl border'}
      collapsed={!closeOnNav && collapsed}
      onToggleCollapsed={closeOnNav ? undefined : toggleCollapsed}
      sections={sections}
      activeHref={activeHref}
      header={sidebarHeader}
      footer={sidebarFooter}
      renderLink={(item, content, active) =>
        closeOnNav ? (
          <span onClick={() => setMobileOpen(false)}>{renderLink(item, content, active)}</span>
        ) : (
          renderLink(item, content, active)
        )
      }
    />
  );

  return (
    <div className="relative flex h-dvh overflow-hidden bg-page">
      <div className="living-ambient" aria-hidden />
      {isDesktop && (
        <aside className="relative z-[1] shrink-0 p-3 pr-0">
          {sidebar(false)}
        </aside>
      )}

      {!isDesktop && (
        <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <AnimatePresence>
            {mobileOpen && (
              <DialogPrimitive.Portal forceMount>
                <motion.div variants={reduce(scrim, reduced)} initial="initial" animate="animate" exit="exit">
                  <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[var(--surface-scrim)] backdrop-blur-sm" />
                </motion.div>
                <MotionContent
                  aria-label="Navigation"
                  variants={reduce(drawer('left'), reduced)}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="fixed inset-y-0 left-0 z-50 focus:outline-none"
                >
                  {sidebar(true)}
                </MotionContent>
              </DialogPrimitive.Portal>
            )}
          </AnimatePresence>
        </DialogPrimitive.Root>
      )}

      <div className="relative z-[1] flex min-w-0 flex-1 flex-col">
        <Header
          breadcrumbs={breadcrumbs}
          onMenuClick={() => setMobileOpen(true)}
          onSearchClick={onSearchClick}
          right={headerRight}
          renderCrumb={renderCrumb}
          notificationCount={notificationCount}
        />
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
