import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Inbox } from 'lucide-react';
import { useAuth, useCommunityFeatures } from '@living/hooks';
import { LivingApiError, type Quotation } from '@living/living-sdk';
import { Badge, Button, EmptyState, ErrorState, LoadingState, toast, useConfirm } from '@living/ui';
import { formatDate, timeAgo } from '@living/utils';

import { useResidentCommunity } from '../community';
import { ListCard, Section } from '../components';
import { living } from '../lib/living';

const money = (v: string | number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(v));

/** Owners who can decide quotations, in a property that runs procurement (P2-12). */
export function useApprovals() {
  const { communityId } = useResidentCommunity();
  const { hasPermission } = useAuth();
  const { procurement } = useCommunityFeatures(communityId);
  const enabled = !!communityId && procurement && hasPermission('quotation:approve');
  const q = useQuery({
    queryKey: ['procurement', communityId, 'approvals'],
    queryFn: () => living.procurement.approvals(communityId!),
    enabled,
  });
  return { enabled, ...q };
}

/** Home card: how many jobs wait on the owner. Nothing when none. */
export function ApprovalsCard() {
  const { enabled, data } = useApprovals();
  const mine = (data ?? []).filter((j) => j.canDecide);
  if (!enabled || mine.length === 0) return null;
  return (
    <Link to={'/approvals' as string} className="mb-6 block rounded-card focus-visible:outline-none focus-visible:shadow-ring">
      <div className="flex items-center gap-3 living-card rounded-card border p-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-raised text-brand">
          <Inbox className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-2xs font-semibold uppercase tracking-wider text-[var(--text-on-tint)] opacity-70">Approvals</p>
          <p className="font-display text-h3 leading-none tracking-tight text-[var(--text-on-tint)]">
            {mine.length} job{mine.length === 1 ? '' : 's'} need your decision
          </p>
        </div>
        <span className="text-sm font-medium text-[var(--text-on-tint)]">Review</span>
      </div>
    </Link>
  );
}

export function ApprovalsScreen() {
  const { enabled, data, isLoading, isError, error, refetch } = useApprovals();
  return (
    <div className="min-h-dvh px-4">
      <Link to={'/' as string} className="inline-flex items-center gap-1.5 pt-6 text-sm text-muted">
        <ArrowLeft className="h-4 w-4" /> Home
      </Link>
      <h1 className="mb-4 mt-3 font-display text-h2 tracking-tight text-strong">Approvals</h1>
      {!enabled ? <EmptyState title="Nothing to approve" description="Quotation approvals are for property owners." />
        : isLoading ? <LoadingState />
        : isError ? <ErrorState error={error} onRetry={() => refetch()} />
        : !data?.length ? <EmptyState icon={Inbox} title="Nothing waiting on you" description="When vendors quote on a job, it appears here." />
        : (
          <div className="flex flex-col gap-2">
            {data.map((j) => (
              <ListCard
                key={j.id}
                to={`/approvals/${j.id}`}
                title={j.title}
                subtitle={`${j.unitNumber ? `Unit ${j.unitNumber}` : 'Common area'} · ${j.quotationCount} quote${j.quotationCount === 1 ? '' : 's'} · ${timeAgo(j.waitingSince)}`}
                trailing={<span className="text-sm font-semibold tabular-nums text-strong">{money(j.lowestTotal)}</span>}
              />
            ))}
          </div>
        )}
    </div>
  );
}

/** Compare and decide on a phone — the screen an APPROVAL_REQUIRED push opens. */
export function ApprovalScreen() {
  const { workOrderId } = useParams({ strict: false }) as { workOrderId: string };
  const { communityId } = useResidentCommunity();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const q = useQuery({
    queryKey: ['procurement', communityId, workOrderId],
    queryFn: () => living.procurement.job(communityId!, workOrderId),
    enabled: !!communityId,
  });
  const done = (msg: string) => {
    toast.success(msg);
    void qc.invalidateQueries({ queryKey: ['procurement'] });
  };
  const fail = (err: unknown) => toast.error(err instanceof LivingApiError ? err.message : 'Something went wrong');
  const accept = useMutation({ mutationFn: (id: string) => living.procurement.accept(communityId!, id), onSuccess: () => done('Accepted — the vendor is assigned'), onError: fail });
  const requote = useMutation({ mutationFn: () => living.procurement.requestRequote(communityId!, workOrderId, reason.trim()), onSuccess: () => { setReason(''); done('Re-quote requested'); }, onError: fail });
  const rejectAll = useMutation({ mutationFn: () => living.procurement.rejectAll(communityId!, workOrderId, reason.trim()), onSuccess: () => { setReason(''); done('Quotations rejected'); }, onError: fail });

  const job = q.data;
  const open = (job?.quotations ?? []).filter((x) => x.status === 'SUBMITTED').sort((a, b) => Number(a.total) - Number(b.total));
  const accepted = job?.quotations.find((x) => x.status === 'ACCEPTED');
  const canDecide = !!job?.approval?.canDecide && open.length > 0;

  async function onAccept(x: Quotation) {
    if (await confirm({ title: `Accept ${x.vendor?.name ?? 'this quote'} at ${money(x.total)}?`, description: 'The job is approved and assigned to this vendor. The other quotes are declined.', confirmLabel: 'Accept' })) {
      accept.mutate(x.id);
    }
  }

  return (
    <div className="min-h-dvh px-4 pb-8">
      <Link to={'/approvals' as string} className="inline-flex items-center gap-1.5 pt-6 text-sm text-muted">
        <ArrowLeft className="h-4 w-4" /> Approvals
      </Link>
      {q.isLoading ? <LoadingState />
        : q.isError || !job ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : (
          <>
            <h1 className="mt-3 font-display text-h2 tracking-tight text-strong">{job.workOrder.title}</h1>
            <p className="mb-4 text-sm text-subtle">
              <span className="font-mono">{job.workOrder.workOrderNumber}</span> · {job.workOrder.unit ? `Unit ${job.workOrder.unit.unitNumber}` : 'Common area'}
            </p>
            {accepted && <p className="mb-4 rounded-card bg-[var(--success-bg)] p-3 text-sm text-success-fg">Accepted: {accepted.vendor?.name} at {money(accepted.total)}.</p>}
            {job.approval && !job.approval.canDecide && job.approval.reason && (
              <p className="mb-4 rounded-card bg-warning-bg p-3 text-sm text-warning-fg">{job.approval.reason}</p>
            )}
            {job.approval?.approvalLimit != null && (
              <p className="mb-4 text-xs text-subtle">Your property manager may approve up to {money(job.approval.approvalLimit)}.</p>
            )}

            <Section title={open.length ? 'Quotes' : 'No open quotes'}>
              <div className="flex flex-col gap-3">
                {open.map((x, i) => (
                  <div key={x.id} className="rounded-card border border-border-subtle bg-card p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-strong">{x.vendor?.name ?? 'Vendor'}</p>
                        <p className="text-xs text-subtle">Valid until {formatDate(x.validUntil)}</p>
                      </div>
                      {i === 0 && open.length > 1 && <Badge tone="success" size="sm">Lowest</Badge>}
                    </div>
                    <p className="my-2 font-display text-h3 tabular-nums text-strong">{money(x.total)}</p>
                    <ul className="mb-3 flex flex-col gap-1 text-sm">
                      {x.lines.map((l) => (
                        <li key={l.id} className="flex justify-between gap-2">
                          <span className="text-body">{l.description}</span>
                          <span className="tabular-nums">{money(l.amount)}</span>
                        </li>
                      ))}
                      <li className="flex justify-between gap-2 text-xs text-subtle"><span>Tax</span><span className="tabular-nums">{money(x.tax)}</span></li>
                    </ul>
                    {canDecide && <Button className="w-full" loading={accept.isPending} onClick={() => onAccept(x)}>Accept</Button>}
                  </div>
                ))}
              </div>
            </Section>

            {job.visits.some((v) => v.findings) && (
              <Section title="Inspection">
                {job.visits.filter((v) => v.findings).map((v) => (
                  <p key={v.id} className="mb-2 whitespace-pre-wrap text-sm text-body"><span className="font-medium text-strong">{v.vendor?.name}: </span>{v.findings}</p>
                ))}
                <div className="grid grid-cols-3 gap-2">
                  {job.inspectionPhotos.filter((p) => p.contentType.startsWith('image/')).map((p) => (
                    <a key={p.id} href={p.downloadUrl} target="_blank" rel="noreferrer"><img src={p.downloadUrl} alt={p.fileName} className="aspect-square w-full rounded-control object-cover" loading="lazy" /></a>
                  ))}
                </div>
              </Section>
            )}

            {canDecide && (
              <Section title="None of these?">
                <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Your reason"
                  className="mb-2 w-full rounded-control border border-border bg-raised px-3 py-2 text-base text-strong outline-none focus-visible:shadow-ring" />
                <div className="flex gap-2">
                  <Button variant="secondary" className="flex-1" disabled={reason.trim().length < 3} loading={requote.isPending}
                    onClick={async () => { if (await confirm({ title: 'Ask for a re-quote?', confirmLabel: 'Ask' })) requote.mutate(); }}>Re-quote</Button>
                  <Button variant="ghost" className="flex-1" disabled={reason.trim().length < 3} loading={rejectAll.isPending}
                    onClick={async () => { if (await confirm({ title: 'Reject every quote?', tone: 'danger', confirmLabel: 'Reject all' })) rejectAll.mutate(); }}>Reject all</Button>
                </div>
              </Section>
            )}
          </>
        )}
    </div>
  );
}
