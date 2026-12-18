import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Printer, Trash2 } from 'lucide-react';
import type {
  ProcurementJob, Quotation, QuotationInput, QuotationLineKind, QuotationStatus, SiteVisit, SiteVisitStatus,
} from '@living/living-sdk';
import { Badge, Button, EmptyState, Input, Sheet, SheetContent, printQuotation } from '@living/ui';
import { formatDate, formatDateTime } from '@living/utils';

import { living } from '../../lib/living';
import { formatMoney } from '../amc/config';
import { OpsSelect } from '../operations/ops-select';

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const Q_TONE: Record<QuotationStatus, Tone> = {
  DRAFT: 'neutral', SUBMITTED: 'info', REVISED: 'neutral', ACCEPTED: 'success',
  REJECTED: 'danger', EXPIRED: 'warning', WITHDRAWN: 'neutral',
};
const V_TONE: Record<SiteVisitStatus, Tone> = { SCHEDULED: 'info', CONFIRMED: 'info', DONE: 'success', CANCELLED: 'neutral' };
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

export const QuotationBadge = ({ status }: { status: QuotationStatus }) => <Badge tone={Q_TONE[status]} size="sm">{label(status)}</Badge>;
export const VisitBadge = ({ status }: { status: SiteVisitStatus }) => <Badge tone={V_TONE[status]} size="sm">{label(status)}</Badge>;

/** Site visits for a job, with optional desk actions. */
export function VisitList({
  visits, onCancel, onReschedule,
}: {
  visits: SiteVisit[];
  onCancel?: (id: string) => void;
  onReschedule?: (id: string, scheduledAt: string) => void;
}) {
  const [moving, setMoving] = useState<string | null>(null);
  const [when, setWhen] = useState('');
  if (visits.length === 0) return <p className="text-sm text-subtle">No site visits yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-border">
      {visits.map((v) => {
        const open = v.status === 'SCHEDULED' || v.status === 'CONFIRMED';
        return (
          <li key={v.id} className="flex flex-col gap-1 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-strong">{v.vendor?.name ?? 'Vendor'}</span>
              <VisitBadge status={v.status} />
            </div>
            <span className="text-xs text-subtle">
              {v.status === 'DONE' && v.completedAt ? `Inspected ${formatDateTime(v.completedAt)}` : formatDateTime(v.scheduledAt)}
            </span>
            {v.findings && <p className="whitespace-pre-wrap text-sm text-body">{v.findings}</p>}
            {open && (onCancel || onReschedule) && (
              moving === v.id ? (
                <div className="flex flex-wrap items-end gap-2">
                  <Input label="New time" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                  <Button size="sm" disabled={!when} onClick={() => { onReschedule?.(v.id, new Date(when).toISOString()); setMoving(null); }}>Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setMoving(null)}>Cancel</Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  {onReschedule && <Button size="sm" variant="secondary" onClick={() => { setMoving(v.id); setWhen(''); }}>Reschedule</Button>}
                  {onCancel && <Button size="sm" variant="ghost" onClick={() => onCancel(v.id)}>Cancel visit</Button>}
                </div>
              )
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Side-by-side quotes (up to 4), lowest first — the owner's compare screen (P2-06, P2-11).
 * `onAccept` renders the accept button on each open quote.
 */
export function QuotationCompare({
  job, propertyName, onAccept, accepting,
}: {
  job: ProcurementJob;
  propertyName: string;
  onAccept?: (q: Quotation) => void;
  accepting?: boolean;
}) {
  const latest = job.quotations.filter((q) => q.status !== 'REVISED');
  const open = latest.filter((q) => q.status === 'SUBMITTED').sort((a, b) => Number(a.total) - Number(b.total));
  const shown = (open.length ? open : latest).slice(0, 4);
  if (shown.length === 0) return <EmptyState title="No quotations yet" description="Quotes appear here once vendors submit them." />;
  const lowest = open[0]?.id;
  const ctx = {
    propertyName,
    workOrderNumber: job.workOrder.workOrderNumber,
    jobTitle: job.workOrder.title,
    unitNumber: job.workOrder.unit?.unitNumber,
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {shown.map((q) => (
        <div key={q.id} className={`flex flex-col gap-3 rounded-card border bg-card p-4 shadow-sm ${q.id === lowest && open.length > 1 ? 'border-brand' : 'border-border-subtle'}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-strong">{q.vendor?.name ?? 'Vendor'}</p>
              <p className="font-mono text-xs text-subtle">{q.quotationNumber}</p>
            </div>
            <QuotationBadge status={q.status} />
          </div>
          <p className="text-2xl font-semibold tabular-nums text-strong">{formatMoney(q.total)}</p>
          {q.id === lowest && open.length > 1 && <Badge tone="success" size="sm">Lowest</Badge>}
          <ul className="flex flex-col gap-1 text-sm">
            {q.lines.map((l) => (
              <li key={l.id} className="flex justify-between gap-2">
                <span className="text-body">{l.description} <span className="text-xs text-subtle">× {Number(l.qty)}</span></span>
                <span className="tabular-nums text-strong">{formatMoney(l.amount)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-auto grid grid-cols-2 gap-1 border-t border-border pt-2 text-xs">
            <dt className="text-subtle">Subtotal</dt><dd className="text-right tabular-nums">{formatMoney(q.subtotal)}</dd>
            <dt className="text-subtle">Tax</dt><dd className="text-right tabular-nums">{formatMoney(q.tax)}</dd>
            <dt className="text-subtle">Valid until</dt><dd className="text-right">{formatDate(q.validUntil)}</dd>
          </dl>
          {q.notes && <p className="text-xs text-muted">{q.notes}</p>}
          {q.decisionReason && <p className="text-xs text-muted">Note: {q.decisionReason}</p>}
          <div className="flex gap-2">
            {onAccept && q.status === 'SUBMITTED' && (
              <Button size="sm" className="flex-1" loading={accepting} onClick={() => onAccept(q)}>Accept</Button>
            )}
            <Button size="sm" variant="ghost" aria-label="Print quotation" onClick={() => printQuotation(q, ctx)}>
              <Printer className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Vendors who serve this property — for scheduling and quoting on their behalf. */
function useCommunityVendors(communityId: string) {
  return useQuery({
    queryKey: ['vendors', 'community', communityId],
    queryFn: () => living.people.listVendors({ communityId, status: 'ACTIVE', limit: 100 }),
  });
}

export function ScheduleVisitForm({
  communityId, onSubmit, pending,
}: {
  communityId: string;
  onSubmit: (i: { vendorId: string; scheduledAt: string; notes?: string }) => void;
  pending?: boolean;
}) {
  const vendors = useCommunityVendors(communityId);
  const [vendorId, setVendorId] = useState('');
  const [when, setWhen] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ vendorId, scheduledAt: new Date(when).toISOString(), notes: notes.trim() || undefined });
        setWhen(''); setNotes('');
      }}
    >
      <OpsSelect label="Vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)} placeholder="Choose a vendor"
        options={(vendors.data?.items ?? []).map((v) => ({ value: v.id, label: v.name }))} />
      <Input label="When" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      <Input label="Notes for the vendor (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <Button type="submit" size="sm" disabled={!vendorId || !when} loading={pending}>Schedule visit</Button>
    </form>
  );
}

interface LineDraft { kind: QuotationLineKind; description: string; qty: string; unitPrice: string; taxRate: string }
const blankLine = (): LineDraft => ({ kind: 'LABOUR', description: '', qty: '1', unitPrice: '', taxRate: '18' });
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Line-item quotation form. `vendorRequired` = the ops desk quoting on a vendor's behalf. */
export function QuotationFormSheet({
  open, onOpenChange, communityId, onSubmit, pending,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  communityId: string;
  onSubmit: (i: QuotationInput) => Promise<unknown>;
  pending?: boolean;
}) {
  const vendors = useCommunityVendors(communityId);
  const [vendorId, setVendorId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([blankLine()]);
  const set = (i: number, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  // Preview only — the server prices the quote and its figures are the record.
  const amounts = lines.map((l) => round2((Number(l.qty) || 0) * (Number(l.unitPrice) || 0)));
  const subtotal = round2(amounts.reduce((a, b) => a + b, 0));
  const tax = round2(lines.reduce((a, l, i) => a + (amounts[i]! * (Number(l.taxRate) || 0)) / 100, 0));
  const valid = !!vendorId && !!validUntil && lines.every((l) => l.description.trim() && Number(l.qty) > 0 && Number(l.unitPrice) >= 0 && l.unitPrice !== '');

  async function submit() {
    await onSubmit({
      vendorId,
      validUntil: new Date(`${validUntil}T23:59:59`).toISOString(),
      notes: notes.trim() || undefined,
      lines: lines.map((l) => ({ kind: l.kind, description: l.description.trim(), qty: Number(l.qty), unitPrice: Number(l.unitPrice), taxRate: Number(l.taxRate) || 0 })),
    });
    setLines([blankLine()]); setNotes(''); onOpenChange(false);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent open={open} title="Quote on a vendor's behalf" description="Totals are recomputed by the server.">
        <div className="flex flex-col gap-4">
          <OpsSelect label="Vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)} placeholder="Choose a vendor"
            options={(vendors.data?.items ?? []).map((v) => ({ value: v.id, label: v.name }))} />
          <Input label="Valid until" type="date" min={new Date().toISOString().slice(0, 10)} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          {lines.map((l, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-control border border-border p-3">
              <div className="flex items-end gap-2">
                <OpsSelect label="Type" value={l.kind} onChange={(e) => set(i, { kind: e.target.value as QuotationLineKind })}
                  options={[{ value: 'LABOUR', label: 'Labour' }, { value: 'MATERIAL', label: 'Material' }, { value: 'OTHER', label: 'Other' }]} />
                {lines.length > 1 && (
                  <Button size="sm" variant="ghost" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <Input label="Description" value={l.description} onChange={(e) => set(i, { description: e.target.value })} />
              <div className="grid grid-cols-3 gap-2">
                <Input label="Qty" type="number" inputMode="decimal" min="0" step="0.001" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} />
                <Input label="Unit price (₹)" type="number" inputMode="decimal" min="0" step="0.01" value={l.unitPrice} onChange={(e) => set(i, { unitPrice: e.target.value })} />
                <Input label="GST %" type="number" inputMode="decimal" min="0" max="50" step="0.01" value={l.taxRate} onChange={(e) => set(i, { taxRate: e.target.value })} />
              </div>
              <p className="text-right text-xs tabular-nums text-subtle">{formatMoney(amounts[i])}</p>
            </div>
          ))}
          <Button size="sm" variant="secondary" onClick={() => setLines((ls) => [...ls, blankLine()])}><Plus className="h-4 w-4" /> Add line</Button>
          <Input label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <dl className="grid grid-cols-2 gap-1 text-sm">
            <dt className="text-subtle">Subtotal</dt><dd className="text-right tabular-nums">{formatMoney(subtotal)}</dd>
            <dt className="text-subtle">Tax</dt><dd className="text-right tabular-nums">{formatMoney(tax)}</dd>
            <dt className="font-medium text-strong">Total</dt><dd className="text-right font-semibold tabular-nums">{formatMoney(round2(subtotal + tax))}</dd>
          </dl>
          <Button onClick={submit} disabled={!valid} loading={pending}>Submit quotation</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
