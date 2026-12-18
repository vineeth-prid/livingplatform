import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import type { Community } from '@living/types';
import { MotionConfig, motion } from 'framer-motion';
import { Building2 } from 'lucide-react';
import { useAuth } from '@living/hooks';
import { listContainer } from '@living/ui/motion';
import { Card, EmptyState, ErrorState, PageContainer } from '@living/ui';

import { living } from '../../lib/living';

import { useCommunity } from '../community/community-context';
import {
  buildActivity, buildAttention, buildMyWork, computeHealth, computeKpis,
} from './derive';
import { useDashboardData } from './queries';
import { Hero } from './sections/hero';
import { QuickActions } from './sections/quick-actions';
import { TodaysOperations } from './sections/todays-operations';
import { AttentionRequired } from './sections/attention-required';
import { BusinessIntelligenceSection } from './sections/business-intelligence';
import { RecentActivity } from './sections/recent-activity';
import { CommunityHealth } from './sections/community-health';
import { MyWork } from './sections/my-work';

/**
 * The Operations Dashboard — the control center. Composes the data layer
 * (SDK + Query) with pure derivations and the section components. One responsive
 * layout; motion respects reduced-motion via MotionConfig; permission-aware
 * throughout.
 */
/**
 * An owner with more than one standalone property sees each one's totals side
 * by side (P1-19). Communities never render this.
 */
function PortfolioCard({ properties }: { properties: Community[] }) {
  const results = useQueries({
    queries: properties.map((p) => ({
      queryKey: ['portfolio', p.id],
      queryFn: async () => {
        const [detail, tickets] = await Promise.all([living.community.get(p.id), living.ticket.dashboard(p.id)]);
        return { units: detail.statistics?.units ?? 0, openTickets: tickets.open + tickets.assigned + tickets.inProgress };
      },
      staleTime: 60_000,
    })),
  });
  const total = results.reduce(
    (acc, r) => ({ units: acc.units + (r.data?.units ?? 0), openTickets: acc.openTickets + (r.data?.openTickets ?? 0) }),
    { units: 0, openTickets: 0 },
  );
  return (
    <Card className="mb-6 p-0">
      <div className="flex items-baseline justify-between border-b border-border-subtle px-5 py-3">
        <h2 className="text-sm font-semibold text-strong">Your properties</h2>
        <span className="text-xs text-subtle">{total.units} units · {total.openTickets} open tickets</span>
      </div>
      <ul className="divide-y divide-border-subtle">
        {properties.map((p, i) => (
          <li key={p.id} className="flex items-center justify-between px-5 py-3 text-sm">
            <span className="text-strong">{p.name}</span>
            <span className="text-xs text-subtle">
              {results[i]?.data ? `${results[i]!.data!.units} units · ${results[i]!.data!.openTickets} open tickets` : '…'}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function DashboardPage() {
  const { session } = useAuth();
  const { community, communities, communityId, isLoading: communityLoading } = useCommunity();
  const properties = communities.filter((c) => c.operatingModel === 'STANDALONE_PROPERTY');
  const data = useDashboardData(communityId);

  const userId = session?.user.id ?? '';
  const canVerify = useMemo(
    () => (session?.permissions ?? []).includes('workorder:verify'),
    [session?.permissions],
  );

  const derived = useMemo(() => {
    const kpis = computeKpis({ summary: data.summary, serviceRequests: data.serviceRequests, workOrders: data.workOrders });
    const attention = buildAttention({ tickets: data.tickets, serviceRequests: data.serviceRequests, workOrders: data.workOrders });
    const activity = buildActivity({ tickets: data.tickets, serviceRequests: data.serviceRequests, workOrders: data.workOrders, residents: data.residents });
    const health = computeHealth({
      summary: data.summary, serviceRequests: data.serviceRequests, workOrders: data.workOrders,
      totalUnits: data.community?.statistics?.units, occupiedUnits: data.occupiedUnits,
    });
    const myWork = buildMyWork({ userId, canVerify, tickets: data.tickets, serviceRequests: data.serviceRequests, workOrders: data.workOrders });
    return { kpis, attention, activity, health, myWork };
  }, [data, userId, canVerify]);

  // No community to operate on (e.g. a fresh tenant).
  if (!communityLoading && !communityId) {
    return (
      <PageContainer>
        <EmptyState
          icon={Building2}
          title="No community yet"
          description="Once a community is set up, your operations dashboard appears here."
        />
      </PageContainer>
    );
  }

  if (data.isError) {
    return (
      <PageContainer>
        <Hero firstName={session?.user.firstName} communityName={community?.name} />
        <ErrorState error={data.error} onRetry={data.refetch} />
      </PageContainer>
    );
  }

  const loading = communityLoading || data.isLoading;

  return (
    <MotionConfig reducedMotion="user">
      <PageContainer>
        <Hero firstName={session?.user.firstName} communityName={community?.name} />

        {community?.operatingModel === 'STANDALONE_PROPERTY' && properties.length > 1 && (
          <PortfolioCard properties={properties} />
        )}

        <motion.div variants={listContainer} initial="initial" animate="animate">
          <QuickActions />
          <TodaysOperations kpis={derived.kpis} loading={loading} />
          <BusinessIntelligenceSection />
          <AttentionRequired groups={derived.attention} loading={loading} />

          <div className="grid gap-6 lg:grid-cols-2">
            <RecentActivity events={derived.activity} loading={loading} />
            <div>
              <CommunityHealth health={derived.health} loading={loading} />
              <MyWork work={derived.myWork} loading={loading} />
            </div>
          </div>
        </motion.div>
      </PageContainer>
    </MotionConfig>
  );
}
