import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CalendarPlus, LayoutGrid, PackageOpen, Plus, UserRound, Wallet } from 'lucide-react';
import { useAuth, useCommunityFeatures } from '@living/hooks';
import { formatDate } from '@living/utils';
import { BrandMark, EmptyState, Skeleton } from '@living/ui';

import { useResidentCommunity } from '../community';
import { CommunitySwitcher } from '../community-switcher';
import { useMyBookings, useMyResident } from '../community-ops';
import { HeroBanner } from '../hero-banner';
import { CreateRequestSheet } from '../create-request-sheet';
import { living } from '../lib/living';
import { useMyRequests } from '../queries';
import { ListCard, QuickAction, Section, StatusPill } from '../components';
import { ApprovalsCard } from './approvals';

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * The resident home.
 *
 * Ordered by what a resident actually opens the app for: what's happening
 * (banner), what they came to do (quick actions), then what is already in
 * flight. Sections that have nothing to say render nothing at all rather than
 * an empty placeholder — an uncluttered home is the feature.
 */
export function HomeScreen() {
  const { session } = useAuth();
  const { community, communityId } = useResidentCommunity();
  const features = useCommunityFeatures(communityId);
  const { open, isLoading } = useMyRequests();
  const bookings = useMyBookings();
  const { ownsAUnit } = useMyResident();
  const [complaint, setComplaint] = useState(false);

  // Only genuinely upcoming bookings — a past booking is not "upcoming".
  const upcomingBookings = useMemo(() => {
    const now = Date.now();
    return (bookings.data?.items ?? [])
      .filter(
        (b) =>
          (b.status === 'CONFIRMED' || b.status === 'PENDING') &&
          new Date(b.endTime).getTime() >= now,
      )
      .slice(0, 2);
  }, [bookings.data]);

  return (
    <div className="px-4">
      <header className="pb-4 pt-8">
        {/* Home is where people land, so a resident of two communities must be
            able to switch here too. Renders nothing for everyone else. */}
        <div className="flex justify-end">
          <CommunitySwitcher />
        </div>
        {/* The community's logo, centred and prominent (Living's when it has
            none); the name stays as text either way. */}
        <BrandMark logoUrl={community?.logoUrl} name={community?.name} className="mb-4" />
        <p className="text-2xs font-semibold uppercase tracking-wider text-subtle">
          {community?.name ?? 'Living'}
        </p>
        <h1 className="mt-1 font-display text-h1 leading-tight tracking-tight text-strong">
          {greeting()}
          {session?.user.firstName ? `, ${session.user.firstName}` : ''}.
        </h1>
      </header>

      <HeroBanner />

      {/* Maintenance is billed to the OWNER. A tenant is not shown their
          landlord's dues — the API returns nothing for them either way, so this
          only avoids an empty card that reads like something is broken. */}
      {features.maintenanceBilling && ownsAUnit && <MaintenanceDueCard />}
      {/* Owners: quotations waiting on their decision (P2-12). */}
      <ApprovalsCard />

      {/* Quick actions lead — this is what people open the app to do. */}
      <Section title="Quick actions">
        <div className="grid grid-cols-2 gap-3">
          <QuickAction icon={Plus} label="Raise a complaint" onClick={() => setComplaint(true)} />
          {features.services && <QuickAction icon={LayoutGrid} label="Book a service" to="/services" />}
          {/* Gate and amenities follow their switches: off, their APIs 404 (P0-05). */}
          {features.gateManagement && <QuickAction icon={UserRound} label="Invite a visitor" to="/visitors" />}
          {features.amenities && <QuickAction icon={CalendarPlus} label="Book an amenity" to="/amenities" />}
          {features.gateManagement && <QuickAction icon={PackageOpen} label="At the gate" to="/gate" />}
        </div>
      </Section>

      <Section
        title="Open requests"
        action={
          open.length > 0 ? (
            <Link to={'/requests' as string} className="text-sm text-brand">
              See all
            </Link>
          ) : undefined
        }
      >
        {isLoading ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <Skeleton key={i} className="h-16 rounded-card" />
            ))}
          </div>
        ) : open.length === 0 ? (
          <EmptyState title="Nothing open" description="You’re all caught up." />
        ) : (
          <div className="flex flex-col gap-2">
            {open.slice(0, 3).map((r) => (
              <ListCard
                key={r.id}
                to={r.detailPath}
                title={r.title}
                subtitle={<span className="font-mono">{r.number}</span>}
                trailing={<StatusPill status={r.status} />}
              />
            ))}
          </div>
        )}
      </Section>

      {/* Only when there IS one — no empty "no bookings" card on the home. */}
      {upcomingBookings.length > 0 && (
        <Section title="Upcoming booking">
          <div className="flex flex-col gap-2">
            {upcomingBookings.map((b) => (
              <ListCard
                key={b.id}
                to={'/bookings' as string}
                title={b.amenity?.name ?? 'Amenity'}
                subtitle={`${formatDate(b.bookingDate)} · ${time(b.startTime)}`}
                trailing={<StatusPill status={b.status} />}
              />
            ))}
          </div>
        </Section>
      )}

      <CreateRequestSheet open={complaint} onOpenChange={setComplaint} mode="complaint" />
    </div>
  );
}

/**
 * Outstanding maintenance, surfaced above the fold because it is the one thing
 * with a deadline. Renders nothing when the resident owes nothing, so a settled
 * account keeps a calm home screen.
 */
function MaintenanceDueCard() {
  const { communityId } = useResidentCommunity();
  const dues = useQuery({
    queryKey: ['maintenance', 'my-dues', communityId],
    queryFn: () => living.billing.myDues(communityId!),
    enabled: !!communityId,
  });

  const outstanding = dues.data?.outstanding ?? 0;
  if (dues.isLoading || outstanding <= 0) return null;

  const overdue = (dues.data?.overdueCount ?? 0) > 0;
  const amount = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(outstanding);

  return (
    <Link
      to={'/maintenance' as string}
      className="mb-6 block rounded-card focus-visible:outline-none focus-visible:shadow-ring"
    >
      {/* The money moment: a Montara-blue card with a lime light tracing its edge. */}
      <div className="living-trace rounded-[calc(var(--radius-xl)+1.5px)] p-[1.5px]">
        <div className="living-ink rounded-xl p-5">
          <div className="relative z-[1] flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-champagne-300">
                Maintenance {overdue ? 'overdue' : 'due'}
              </p>
              <p className="mt-2 text-[2rem] font-medium leading-none tracking-tight" data-numeric>
                {amount}
              </p>
            </div>
            <span className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-pill bg-champagne-300 px-4 text-sm font-semibold text-navy-950">
              <Wallet className="h-4 w-4" />
              Pay now
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
