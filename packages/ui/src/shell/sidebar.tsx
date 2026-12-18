import { type ComponentType, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn } from '@living/utils';

import { Badge } from '../components/badge';

export interface NavItem {
  label: string;
  icon: ComponentType<{ className?: string }>;
  href: string;
  badge?: number;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

/**
 * Dashboard sidebar. Rendering of links is delegated via `renderLink` so the
 * shell stays router-agnostic (TanStack Router in portal, anything elsewhere).
 * `activeHref` drives the selected state.
 */
export function Sidebar({
  sections,
  activeHref,
  header,
  footer,
  renderLink,
  className,
  collapsed = false,
  onToggleCollapsed,
}: {
  sections: NavSection[];
  activeHref?: string;
  header?: ReactNode;
  footer?: ReactNode;
  renderLink: (item: NavItem, content: ReactNode, active: boolean) => ReactNode;
  className?: string;
  /** Icon-only rail. Labels move into tooltips. */
  collapsed?: boolean;
  /** Shows the shrink / expand button when given. */
  onToggleCollapsed?: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  return (
    <nav
      className={cn(
        'living-glass flex h-full flex-col overflow-hidden border-r transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none',
        collapsed ? 'w-[76px]' : 'w-64',
        className,
      )}
      aria-label="Primary"
      // A community theme colours the panel through this hook (design-system/community-theme).
      data-sidebar=""
    >
      {header && !collapsed && <div className="px-4 py-5">{header}</div>}
      {collapsed && <div className="h-4 shrink-0" />}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-2">
        {sections.map((section, i) => (
          <div key={i} className="mb-4">
            {collapsed && i > 0 && <div className="mx-3 mb-2 h-px bg-border-subtle" />}
            {section.title && !collapsed && (
              <p className="px-3 pb-1.5 pt-2 text-2xs font-semibold uppercase tracking-wider text-subtle">
                {section.title}
              </p>
            )}
            <ul className="flex flex-col gap-0.5">
              {section.items.map((item) => {
                const active = activeHref === item.href;
                const content = (
                  <span
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'relative flex items-center gap-3 rounded-pill py-2 text-sm font-medium transition-colors',
                      collapsed ? 'justify-center px-0' : 'px-3',
                      active ? 'text-brand-fg' : 'text-body hover:bg-sunken hover:text-strong',
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="sidebar-pill"
                        aria-hidden
                        className="absolute inset-0 rounded-pill bg-brand shadow-sm"
                        transition={
                          reduced ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 36 }
                        }
                      />
                    )}
                    <item.icon className="relative h-4 w-4 shrink-0" />
                    {collapsed ? (
                      <span className="sr-only">{item.label}</span>
                    ) : (
                      <span className="relative flex-1 truncate">{item.label}</span>
                    )}
                    {item.badge && collapsed ? (
                      <span
                        aria-hidden
                        className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-[var(--brand-accent)] ring-2 ring-[var(--surface-raised)]"
                      />
                    ) : item.badge ? (
                      <Badge className="relative" tone={active ? 'brand' : 'neutral'} size="sm" data-numeric>
                        {item.badge}
                      </Badge>
                    ) : null}
                  </span>
                );
                return <li key={item.href}>{renderLink(item, content, active)}</li>;
              })}
            </ul>
          </div>
        ))}
      </div>
      {footer && !collapsed && <div className="border-t border-border-subtle p-3">{footer}</div>}
      {onToggleCollapsed && (
        <div className="border-t border-border-subtle p-3">
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            className={cn(
              'flex w-full items-center gap-3 rounded-pill py-2 text-sm font-medium text-muted transition-colors hover:bg-sunken hover:text-strong',
              collapsed ? 'justify-center px-0' : 'px-3',
            )}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
      )}
    </nav>
  );
}
