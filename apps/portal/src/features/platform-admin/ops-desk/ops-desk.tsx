import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, FilePlus2, Headset } from 'lucide-react';
import type { OpsQueueTab } from '@living/living-sdk';
import { Badge, Button, EmptyState, ErrorState, LoadingState, PageContainer, PageHeader } from '@living/ui';
import { cn, formatDateTime } from '@living/utils';

import { living } from '../../../lib/living';
import { DetailSection } from '../../master-data';
import { OperationsTimeline, PriorityPill } from '../../operations';
import { QuotationCompare, QuotationFormSheet, ScheduleVisitForm, VisitList } from '../../procurement/components';
import { useProcurementActions, useProcurementJob } from '../../procurement/queries';

const TABS: { key: OpsQueueTab; label: string }[] = [
  { key: 'escalated', label: 'Escalated' },
  { key: 'inspections', label: 'Inspections' },
  { key: 'awaiting-quotes', label: 'Awaiting quotes' },
  { key: 'awaiting-owner', label: 'Awaiting owner' },
];

/** Hours a job may wait before its badge turns amber, then red. */
const SLA_WARN_H = 24;
const SLA_BREACH_H = 48;

function SlaBadge({ hours }: { hours: number }) {
  const tone = hours >= SLA_BREACH_H ? 'danger' : hours >= SLA_WARN_H ? 'warning' : 'neutral';
  const text = hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
  return <Badge tone={tone} size="sm">{text}</Badge>;
}

/** Living's ops desk: every escalated job across properties, by where it is stuck (P2-10). */
export function OpsDeskPage() {
  const [tab, setTab] = useState<OpsQueueTab>('escalated');
  const q = useQuery({ queryKey: ['procurement', 'ops-queue'], queryFn: () => living.procurement.opsQueue(), refetchInterval: 60_000 });
  const items = (q.data?.items ?? []).filter((i) => i.stage === tab);

  return (
    <PageContainer>
      <PageHeader title="Operations desk" description="Jobs escalated by standalone properties — inspect, quote and hand to the owner." />
      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-border">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={cn('-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              tab === t.key ? 'border-brand text-strong' : 'border-transparent text-muted hover:text-strong')}>
            {t.label}
            <Badge tone={tab === t.key ? 'brand' : 'neutral'} size="sm">{q.data?.counts[t.key] ?? 0}</Badge>
          </button>
        ))}
      </div>
      {q.isLoading ? <LoadingState />
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : items.length === 0 ? <EmptyState icon={Headset} title="Nothing here" description="No escalated jobs are at this stage." />
        : (
          <ul className="flex flex-col gap-2">
            {items.map((j) => (
              <li key={j.id}>
                <Link to={`/admin/operations/${j.communityId}/${j.id}` as string}
                  className="flex items-center justify-between gap-4 rounded-card living-card border p-4 transition-transform hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 focus-visible:shadow-ring focus-visible:outline-none">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-strong">{j.title}</p>
                    <p className="text-xs text-subtle">
                      {j.propertyName} · {j.unitNumber ? `Unit ${j.unitNumber}` : 'Common area'} · <span className="font-mono">{j.workOrderNumber}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {j.nextVisitAt && <span className="hidden text-xs text-subtle sm:inline">Visit {formatDateTime(j.nextVisitAt)}</span>}
                    {j.quotationCount > 0 && <Badge tone="info" size="sm">{j.quotationCount} quote{j.quotationCount === 1 ? '' : 's'}</Badge>}
                    <PriorityPill priority={j.priority as never} />
                    <SlaBadge hours={j.ageHours} />
                    <ChevronRight className="h-4 w-4 text-subtle" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </PageContainer>
  );
}

/** One escalated job: schedule visits, quote on a vendor's behalf, follow the timeline. */
export function OpsJobPage() {
  const { communityId, workOrderId } = useParams({ strict: false }) as { communityId: string; workOrderId: string };
  const q = useProcurementJob(communityId, workOrderId);
  const actions = useProcurementActions(communityId, workOrderId);
  const [quoting, setQuoting] = useState(false);
  const timeline = useQuery({
    queryKey: ['work-order', workOrderId, 'timeline'],
    queryFn: () => living.workOrder.timeline(workOrderId),
  });
  const job = q.data;

  if (q.isLoading) return <PageContainer><LoadingState /></PageContainer>;
  if (q.isError || !job) return <PageContainer><ErrorState error={q.error} onRetry={() => q.refetch()} /></PageContainer>;
  const pending = job.workOrder.status === 'PENDING_APPROVAL';

  return (
    <PageContainer>
      <PageHeader
        eyebrow={<Link to="/admin/operations" className="text-brand hover:underline">← Operations desk</Link>}
        title={job.workOrder.title}
        description={<><span className="font-mono">{job.workOrder.workOrderNumber}</span> · {job.workOrder.unit ? `Unit ${job.workOrder.unit.unitNumber}` : 'Common area'}</>}
        actions={pending && <Button onClick={() => setQuoting(true)}><FilePlus2 className="h-4 w-4" /> Quote on behalf</Button>}
      />
      {!pending && (
        <p className="mb-4 rounded-control border border-border bg-sunken px-3 py-2 text-sm text-body">
          This job is no longer awaiting a decision ({job.workOrder.status.toLowerCase().replace(/_/g, ' ')}).
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <DetailSection title="Description"><p className="whitespace-pre-wrap text-sm text-body">{job.workOrder.description}</p></DetailSection>
          <DetailSection title="Quotations">
            <QuotationCompare job={job} propertyName="" />
          </DetailSection>
          <DetailSection title="Timeline"><OperationsTimeline events={timeline.data ?? []} /></DetailSection>
        </div>
        <div className="flex flex-col gap-6">
          <DetailSection title="Site visits">
            <VisitList
              visits={job.visits}
              onCancel={pending ? (id) => actions.cancelVisit.mutate(id) : undefined}
              onReschedule={pending ? (id, scheduledAt) => actions.rescheduleVisit.mutate({ id, scheduledAt }) : undefined}
            />
          </DetailSection>
          {pending && (
            <DetailSection title="Schedule a visit">
              <ScheduleVisitForm communityId={communityId} pending={actions.scheduleVisit.isPending} onSubmit={(i) => actions.scheduleVisit.mutate(i)} />
            </DetailSection>
          )}
        </div>
      </div>
      <QuotationFormSheet open={quoting} onOpenChange={setQuoting} communityId={communityId}
        pending={actions.submitQuotation.isPending} onSubmit={(i) => actions.submitQuotation.mutateAsync(i)} />
    </PageContainer>
  );
}
