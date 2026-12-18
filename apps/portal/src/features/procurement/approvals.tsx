import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Inbox } from 'lucide-react';
import { useCommunityFeatures } from '@living/hooks';
import type { Quotation } from '@living/living-sdk';
import {
  Badge, Button, EmptyState, ErrorState, LoadingState, PageContainer, PageHeader, useConfirm,
} from '@living/ui';
import { formatDate, formatDateTime, timeAgo } from '@living/utils';

import { living } from '../../lib/living';
import { formatMoney } from '../amc/config';
import { useCommunity } from '../community/community-context';
import { DetailSection } from '../master-data';
import { QuotationCompare, VisitList } from './components';
import { useProcurementActions, useProcurementJob } from './queries';

const limitText = (limit: number | null) =>
  limit == null ? 'No approval limit is set — the owner decides every quotation.' : `Property manager may approve up to ${formatMoney(limit)}; above that, the owner decides.`;

/** Jobs in this property waiting on the owner's (or PM's) decision (P2-11). */
export function ApprovalsPage() {
  const { communityId, community } = useCommunity();
  const { procurement, isLoading: featuresLoading } = useCommunityFeatures(communityId);
  const q = useQuery({
    queryKey: ['procurement', communityId, 'approvals'],
    queryFn: () => living.procurement.approvals(communityId!),
    enabled: !!communityId && procurement,
  });

  return (
    <PageContainer>
      <PageHeader title="Approvals" description={`Quotations waiting for a decision in ${community?.name ?? 'this property'}.`} />
      {featuresLoading || q.isLoading ? <LoadingState />
        : !procurement ? <EmptyState icon={Inbox} title="Approvals are not available here" description="Quotation approvals are part of standalone properties." />
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : !q.data?.length ? <EmptyState icon={Inbox} title="Nothing waiting on you" description="When vendors quote on a job, it appears here for your decision." />
        : (
          <ul className="flex flex-col gap-2">
            {q.data.map((j) => (
              <li key={j.id}>
                <Link to={`/approvals/${j.id}` as string}
                  className="flex items-center justify-between gap-4 rounded-card living-card border p-4 transition-transform hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 focus-visible:shadow-ring focus-visible:outline-none">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-strong">{j.title}</p>
                    <p className="text-xs text-subtle">
                      <span className="font-mono">{j.workOrderNumber}</span> · {j.unitNumber ? `Unit ${j.unitNumber}` : 'Common area'} · waiting {timeAgo(j.waitingSince)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-right">
                    <div>
                      <p className="text-sm font-semibold tabular-nums text-strong">from {formatMoney(j.lowestTotal)}</p>
                      <p className="text-xs text-subtle">{j.quotationCount} quote{j.quotationCount === 1 ? '' : 's'} · expires {formatDate(j.earliestExpiry)}</p>
                    </div>
                    {!j.canDecide && <Badge tone="warning" size="sm">Owner decides</Badge>}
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

/** Side-by-side compare with accept / reject all / re-quote (P2-06, P2-11). */
export function ApprovalDetailPage() {
  const { workOrderId } = useParams({ strict: false }) as { workOrderId: string };
  const { communityId, community } = useCommunity();
  const confirm = useConfirm();
  const q = useProcurementJob(communityId, workOrderId);
  const actions = useProcurementActions(communityId ?? '', workOrderId);
  const [reason, setReason] = useState('');
  const job = q.data;

  if (q.isLoading) return <PageContainer><LoadingState /></PageContainer>;
  if (q.isError || !job) return <PageContainer><ErrorState error={q.error} onRetry={() => q.refetch()} /></PageContainer>;

  const approval = job.approval;
  const open = job.quotations.filter((x) => x.status === 'SUBMITTED');
  const canDecide = !!approval?.canDecide && open.length > 0;

  async function accept(x: Quotation) {
    const ok = await confirm({
      title: `Accept ${x.vendor?.name ?? 'this vendor'} at ${formatMoney(x.total)}?`,
      description: 'The work order is approved and assigned to this vendor. The other quotations are declined.',
      confirmLabel: 'Accept quotation',
    });
    if (ok) actions.accept.mutate({ id: x.id });
  }
  async function decline(kind: 'reject' | 'requote') {
    if (reason.trim().length < 3) return;
    const ok = await confirm({
      title: kind === 'reject' ? 'Reject every quotation?' : 'Ask vendors to re-quote?',
      description: kind === 'reject' ? 'The job stays open so Living can source new quotes.' : 'Vendors are told your reason and can revise their quotes.',
      confirmLabel: kind === 'reject' ? 'Reject all' : 'Request re-quote',
      tone: kind === 'reject' ? 'danger' : 'default',
    });
    if (!ok) return;
    await (kind === 'reject' ? actions.rejectAll : actions.requote).mutateAsync(reason.trim());
    setReason('');
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow={<Link to="/approvals" className="text-brand hover:underline">← Approvals</Link>}
        title={job.workOrder.title}
        description={<>
          <span className="font-mono">{job.workOrder.workOrderNumber}</span> · {job.workOrder.unit ? `Unit ${job.workOrder.unit.unitNumber}` : 'Common area'}
          {' · '}<Link to={`/work-orders/${workOrderId}` as string} className="text-brand hover:underline">Open the work order</Link>
        </>}
      />
      <div className="flex flex-col gap-6">
        {approval && (
          <p className={`rounded-control border px-3 py-2 text-sm ${approval.canDecide ? 'border-border bg-sunken text-body' : 'border-transparent bg-warning-bg text-warning-fg'}`}>
            {limitText(approval.approvalLimit)}
            {!approval.canDecide && approval.reason ? ` ${approval.reason}` : ''}
          </p>
        )}
        <QuotationCompare job={job} propertyName={community?.name ?? ''} onAccept={canDecide ? accept : undefined} accepting={actions.accept.isPending} />
        {canDecide && (
          <DetailSection title="None of these?">
            <div className="flex flex-col gap-2">
              <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Your reason (shared with Living and the vendors)"
                className="rounded-control border border-border bg-raised px-3 py-2 text-sm text-strong outline-none transition-shadow focus-visible:shadow-ring" />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={reason.trim().length < 3} loading={actions.requote.isPending} onClick={() => decline('requote')}>Ask for a re-quote</Button>
                <Button size="sm" variant="ghost" disabled={reason.trim().length < 3} loading={actions.rejectAll.isPending} onClick={() => decline('reject')}>Reject all</Button>
              </div>
            </div>
          </DetailSection>
        )}
        <div className="grid gap-6 lg:grid-cols-2">
          <DetailSection title="Inspection">
            <VisitList visits={job.visits} />
          </DetailSection>
          <DetailSection title="Inspection photos">
            {job.inspectionPhotos.length === 0 ? <p className="text-sm text-subtle">No photos yet.</p> : (
              <div className="grid grid-cols-3 gap-2">
                {job.inspectionPhotos.map((p) => (
                  <a key={p.id} href={p.downloadUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-control border border-border">
                    {p.contentType.startsWith('image/')
                      ? <img src={p.downloadUrl} alt={p.fileName} className="aspect-square w-full object-cover" loading="lazy" />
                      : <span className="block p-2 text-xs text-body">{p.fileName}</span>}
                  </a>
                ))}
              </div>
            )}
          </DetailSection>
        </div>
        {job.workOrder.escalatedAt && <p className="text-xs text-subtle">Escalated to Living {formatDateTime(job.workOrder.escalatedAt)}.</p>}
      </div>
    </PageContainer>
  );
}
