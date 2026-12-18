import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ClipboardCheck, Plus, Siren, Trash2 } from 'lucide-react';
import { useAuth, useCommunityFeatures } from '@living/hooks';
import { LivingApiError, type QuotationLineKind, type SiteVisit } from '@living/living-sdk';
import { Badge, Button, EmptyState, Input, LoadingState, toast, useConfirm } from '@living/ui';
import { formatDate } from '@living/utils';

import { Section } from '../components';
import { PhotoPanel } from '../detail-panels';
import { living } from '../lib/living';
import { useWorker } from '../worker';

const when = (iso: string) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const money = (v: string | number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(v));
const fail = (err: unknown) => toast.error(err instanceof LivingApiError ? err.message : 'Something went wrong');

/** A vendor's open site visits in the current property (P2-13). Hidden for staff. */
export function useMyVisits() {
  const { communityId, vendorId } = useWorker();
  const { hasPermission } = useAuth();
  const enabled = !!communityId && !!vendorId && hasPermission('site-visit:read');
  return {
    enabled,
    ...useQuery({
      queryKey: ['site-visits', communityId],
      queryFn: () => living.procurement.visits(communityId!),
      enabled,
    }),
  };
}

/** "Site visits" on Today: the inspections a vendor is booked for. */
export function SiteVisitsSection() {
  const { enabled, data } = useMyVisits();
  const open = (data ?? []).filter((v) => v.status === 'SCHEDULED' || v.status === 'CONFIRMED');
  if (!enabled || open.length === 0) return null;
  return (
    <Section title="Site visits" action={<ClipboardCheck className="h-4 w-4 text-brand" />}>
      <div className="flex flex-col gap-2">
        {open.map((v) => (
          <Link key={v.id} to={`/visits/${v.id}` as string}
            className="block rounded-card border border-border-subtle bg-card p-4 shadow-sm focus-visible:outline-none focus-visible:shadow-ring">
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold text-strong">{v.workOrder?.title ?? 'Inspection'}</p>
              <Badge tone={v.status === 'CONFIRMED' ? 'success' : 'info'} size="sm">{v.status === 'CONFIRMED' ? 'Confirmed' : 'Scheduled'}</Badge>
            </div>
            <p className="text-sm text-subtle">{when(v.scheduledAt)} · {v.workOrder?.unit ? `Unit ${v.workOrder.unit.unitNumber}` : 'Common area'}</p>
          </Link>
        ))}
      </div>
    </Section>
  );
}

/** One visit: confirm, record findings + INSPECTION photos, then quote (P2-13). */
export function SiteVisitScreen() {
  const { visitId } = useParams({ strict: false }) as { visitId: string };
  const { communityId } = useWorker();
  const { data, isLoading } = useMyVisits();
  const visit = data?.find((v) => v.id === visitId);

  return (
    <div className="min-h-dvh px-4 pb-10">
      <Link to={'/' as string} className="inline-flex items-center gap-1.5 pt-6 text-sm text-muted"><ArrowLeft className="h-4 w-4" /> Today</Link>
      {isLoading ? <LoadingState />
        : !visit || !communityId ? <EmptyState title="Visit not found" description="It may have been cancelled or moved." />
        : <VisitBody visit={visit} communityId={communityId} />}
    </div>
  );
}

function VisitBody({ visit, communityId }: { visit: SiteVisit; communityId: string }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [findings, setFindings] = useState(visit.findings ?? '');
  const refresh = () => void qc.invalidateQueries({ queryKey: ['site-visits'] });
  const wo = visit.workOrderId;

  const confirmVisit = useMutation({ mutationFn: () => living.procurement.confirmVisit(communityId, visit.id), onSuccess: () => { toast.success('Visit confirmed'); refresh(); }, onError: fail });
  const complete = useMutation({ mutationFn: () => living.procurement.completeVisit(communityId, visit.id, findings.trim()), onSuccess: () => { toast.success('Inspection recorded'); refresh(); }, onError: fail });
  const quotes = useQuery({ queryKey: ['quotations', communityId, wo], queryFn: () => living.procurement.quotations(communityId, { workOrderId: wo }) });
  const current = (quotes.data ?? []).filter((q) => q.status !== 'REVISED');
  const live = current.find((q) => q.status === 'SUBMITTED');

  return (
    <>
      <h1 className="mt-3 font-display text-h2 tracking-tight text-strong">{visit.workOrder?.title ?? 'Inspection'}</h1>
      <p className="mb-4 text-sm text-subtle">{when(visit.scheduledAt)} · {visit.workOrder?.unit ? `Unit ${visit.workOrder.unit.unitNumber}` : 'Common area'}</p>
      {visit.workOrder?.description && <p className="mb-4 whitespace-pre-wrap text-sm text-body">{visit.workOrder.description}</p>}
      {visit.notes && <p className="mb-4 rounded-card bg-sunken p-3 text-sm text-body">Note from Living: {visit.notes}</p>}

      {visit.status === 'SCHEDULED' && (
        <Button className="mb-6 w-full" size="lg" loading={confirmVisit.isPending} onClick={() => confirmVisit.mutate()}>Confirm I’ll be there</Button>
      )}

      <Section title="Inspection photos">
        <PhotoPanel
          queryKey={['job', 'work-order', wo, 'attachments']}
          canAdd={visit.status !== 'CANCELLED'}
          stage="INSPECTION"
          api={{
            list: () => living.workOrder.listAttachments(wo),
            uploadUrl: (input) => living.workOrder.attachmentUploadUrl(wo, input),
            add: (input) => living.workOrder.addAttachment(wo, input),
            remove: (attachmentId) => living.workOrder.removeAttachment(wo, attachmentId),
          }}
        />
      </Section>

      <Section title="Findings">
        {visit.status === 'DONE' ? <p className="whitespace-pre-wrap text-sm text-body">{visit.findings}</p> : (
          <>
            <textarea rows={4} value={findings} onChange={(e) => setFindings(e.target.value)} placeholder="What you found and what the job needs"
              className="mb-2 w-full rounded-control border border-border bg-raised px-3 py-2 text-base text-strong outline-none focus-visible:shadow-ring" />
            <Button className="w-full" disabled={findings.trim().length < 3} loading={complete.isPending}
              onClick={async () => { if (await confirm({ title: 'Mark the inspection done?', confirmLabel: 'Done' })) complete.mutate(); }}>
              Inspection done
            </Button>
          </>
        )}
      </Section>

      <Section title="Your quotation">
        {current.length > 0 && (
          <ul className="mb-3 flex flex-col gap-1">
            {current.map((q) => (
              <li key={q.id} className="flex items-center justify-between text-sm">
                <span className="font-mono text-xs text-subtle">{q.quotationNumber}</span>
                <span className="flex items-center gap-2"><span className="tabular-nums">{money(q.total)}</span><Badge size="sm" tone={q.status === 'ACCEPTED' ? 'success' : q.status === 'SUBMITTED' ? 'info' : 'neutral'}>{q.status.toLowerCase()}</Badge></span>
              </li>
            ))}
            {live?.decisionReason && <li className="text-xs text-muted">Owner: {live.decisionReason}</li>}
          </ul>
        )}
        {visit.status !== 'CANCELLED' && !current.some((q) => q.status === 'ACCEPTED') && (
          <QuotationForm communityId={communityId} workOrderId={wo} reviseId={live?.id} onDone={() => void qc.invalidateQueries({ queryKey: ['quotations'] })} />
        )}
      </Section>
    </>
  );
}

interface LineDraft { kind: QuotationLineKind; description: string; qty: string; unitPrice: string; taxRate: string }
const blank = (): LineDraft => ({ kind: 'LABOUR', description: '', qty: '1', unitPrice: '', taxRate: '18' });

/**
 * Line items, tax and validity. Offline, the submit waits and goes when the
 * phone reconnects (TanStack mutations pause offline, like every other form).
 */
function QuotationForm({ communityId, workOrderId, reviseId, onDone }: {
  communityId: string; workOrderId: string; reviseId?: string; onDone: () => void;
}) {
  const [lines, setLines] = useState<LineDraft[]>([blank()]);
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const set = (i: number, p: Partial<LineDraft>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const valid = !!validUntil && lines.every((l) => l.description.trim() && Number(l.qty) > 0 && l.unitPrice !== '' && Number(l.unitPrice) >= 0);
  // Preview only; the server prices the quote.
  const total = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0) * (1 + (Number(l.taxRate) || 0) / 100), 0);

  const submit = useMutation({
    mutationFn: () => {
      const body = {
        validUntil: new Date(`${validUntil}T23:59:59`).toISOString(),
        notes: notes.trim() || undefined,
        lines: lines.map((l) => ({ kind: l.kind, description: l.description.trim(), qty: Number(l.qty), unitPrice: Number(l.unitPrice), taxRate: Number(l.taxRate) || 0 })),
      };
      return reviseId ? living.procurement.reviseQuotation(communityId, reviseId, body) : living.procurement.submitQuotation(communityId, workOrderId, body);
    },
    onSuccess: () => { toast.success(reviseId ? 'Revised quotation sent' : 'Quotation sent'); setLines([blank()]); setNotes(''); onDone(); },
    onError: fail,
  });

  return (
    <div className="flex flex-col gap-3">
      {lines.map((l, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-card border border-border p-3">
          <div className="flex gap-2">
            {(['LABOUR', 'MATERIAL', 'OTHER'] as const).map((k) => (
              <button key={k} type="button" onClick={() => set(i, { kind: k })}
                className={`flex-1 rounded-control border px-2 py-1.5 text-sm ${l.kind === k ? 'border-brand bg-tint text-strong' : 'border-border text-muted'}`}>
                {k.charAt(0) + k.slice(1).toLowerCase()}
              </button>
            ))}
            {lines.length > 1 && <Button size="sm" variant="ghost" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>}
          </div>
          <Input label="Description" value={l.description} onChange={(e) => set(i, { description: e.target.value })} />
          <div className="grid grid-cols-3 gap-2">
            <Input label="Qty" type="number" inputMode="decimal" min="0" step="0.001" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} />
            <Input label="Price ₹" type="number" inputMode="decimal" min="0" step="0.01" value={l.unitPrice} onChange={(e) => set(i, { unitPrice: e.target.value })} />
            <Input label="GST %" type="number" inputMode="decimal" min="0" max="50" step="0.01" value={l.taxRate} onChange={(e) => set(i, { taxRate: e.target.value })} />
          </div>
        </div>
      ))}
      <Button variant="secondary" onClick={() => setLines((ls) => [...ls, blank()])}><Plus className="h-4 w-4" /> Add line</Button>
      <Input label="Valid until" type="date" min={new Date().toISOString().slice(0, 10)} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
      <Input label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <p className="text-right text-sm text-subtle">About <span className="font-semibold tabular-nums text-strong">{money(Math.round(total * 100) / 100)}</span> incl. GST</p>
      <Button size="lg" disabled={!valid} loading={submit.isPending} onClick={() => submit.mutate()}>{reviseId ? 'Send revised quotation' : 'Send quotation'}</Button>
      {validUntil && <p className="text-center text-xs text-subtle">Valid to {formatDate(validUntil)}</p>}
    </div>
  );
}

/**
 * "Escalate to Living" for a caretaker or manager in the field (P2-14): on a
 * work order awaiting approval, or a complaint whose work order is waiting.
 * Shown only when the property runs procurement.
 */
export function EscalateToLiving({ communityId, workOrderId, escalatedAt }: {
  communityId: string; workOrderId: string | null | undefined; escalatedAt?: string | null;
}) {
  const { hasPermission } = useAuth();
  const { procurement } = useCommunityFeatures(communityId);
  const confirm = useConfirm();
  const qc = useQueryClient();
  const escalate = useMutation({
    mutationFn: () => living.procurement.escalate(communityId, workOrderId!),
    onSuccess: () => { toast.success('Escalated to Living'); void qc.invalidateQueries({ queryKey: ['job'] }); },
    onError: fail,
  });
  if (!workOrderId || !procurement || !hasPermission('procurement:escalate')) return null;
  if (escalatedAt || escalate.isSuccess) {
    return <p className="mx-4 mt-3 text-center text-sm text-subtle">Escalated to Living — their desk is arranging inspection and quotes.</p>;
  }
  return (
    <div className="mt-3 px-4">
      <Button variant="secondary" size="lg" block loading={escalate.isPending}
        onClick={async () => { if (await confirm({ title: 'Escalate to Living?', description: 'Living’s operations desk arranges inspection and quotations for the owner.', confirmLabel: 'Escalate' })) escalate.mutate(); }}>
        <Siren className="h-4 w-4" /> Escalate to Living
      </Button>
    </div>
  );
}
