import { useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowUpRight, Siren } from 'lucide-react';
import { useAuth, useCommunityFeatures } from '@living/hooks';
import { LivingApiError } from '@living/living-sdk';
import { Badge, Button, toast, useConfirm } from '@living/ui';
import { formatDateTime } from '@living/utils';

import { living } from '../../lib/living';
import { formatMoney } from '../amc/config';
import { DetailSection } from '../master-data';
import { QuotationBadge, VisitList } from './components';
import { useProcurementActions, useProcurementJob } from './queries';

/** "Escalate to Living" for a work order awaiting approval (P2-14). Procurement on only. */
export function EscalateButton({ communityId, workOrderId, status, escalatedAt }: {
  communityId: string; workOrderId: string; status: string; escalatedAt?: string | null;
}) {
  const { hasPermission } = useAuth();
  const { procurement } = useCommunityFeatures(communityId);
  const confirm = useConfirm();
  const { escalate } = useProcurementActions(communityId, workOrderId);
  if (!procurement || status !== 'PENDING_APPROVAL' || escalatedAt || !hasPermission('procurement:escalate')) return null;
  return (
    <Button
      variant="secondary"
      loading={escalate.isPending}
      onClick={async () => {
        if (await confirm({ title: 'Escalate to Living?', description: 'Living’s operations desk will arrange inspections and quotations for this job.', confirmLabel: 'Escalate' })) {
          escalate.mutate(undefined);
        }
      }}
    >
      <Siren className="h-4 w-4" /> Escalate to Living
    </Button>
  );
}

/**
 * Visits, quotations and the decision, above the work-order timeline (P2-15).
 * Communities (procurement off) render nothing.
 */
export function ProcurementStrip({ communityId, workOrderId }: { communityId: string; workOrderId: string }) {
  const { procurement } = useCommunityFeatures(communityId);
  const q = useProcurementJob(communityId, workOrderId, procurement);
  const job = q.data;
  if (!procurement || !job) return null;
  const { visits, quotations, workOrder } = job;
  const current = quotations.filter((x) => x.status !== 'REVISED');
  if (!workOrder.escalatedAt && visits.length === 0 && current.length === 0) return null;
  const accepted = current.find((x) => x.status === 'ACCEPTED');
  const open = current.filter((x) => x.status === 'SUBMITTED');

  return (
    <DetailSection title="Procurement">
      <div className="flex flex-col gap-4">
        {workOrder.escalatedAt && (
          <p className="text-sm text-muted">
            <Badge tone="brand" size="sm">Escalated</Badge> to Living {formatDateTime(workOrder.escalatedAt)}
          </p>
        )}
        <div>
          <h4 className="mb-1 text-2xs font-semibold uppercase tracking-wider text-subtle">Site visits</h4>
          <VisitList visits={visits} />
        </div>
        <div>
          <h4 className="mb-1 text-2xs font-semibold uppercase tracking-wider text-subtle">Quotations</h4>
          {current.length === 0 ? (
            <p className="text-sm text-subtle">No quotations yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {current.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span className="text-strong">{x.vendor?.name ?? 'Vendor'} <span className="font-mono text-xs text-subtle">{x.quotationNumber}</span></span>
                  <span className="flex items-center gap-2"><span className="tabular-nums">{formatMoney(x.total)}</span><QuotationBadge status={x.status} /></span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {accepted ? (
          <p className="text-sm text-success-fg">Decided: {accepted.vendor?.name} at {formatMoney(accepted.total)}{accepted.decidedAt ? ` on ${formatDateTime(accepted.decidedAt)}` : ''}.</p>
        ) : open.length > 0 && job.approval ? (
          <Link to={`/approvals/${workOrderId}` as string} className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline">
            Compare and decide <ArrowUpRight className="h-4 w-4" />
          </Link>
        ) : null}
      </div>
    </DetailSection>
  );
}

/**
 * "Escalate to Living" from a complaint (P2-14): recommends a work order for
 * approval from the ticket first, then hands that job to the ops desk.
 */
export function EscalateTicketButton({ communityId, ticket }: {
  communityId: string;
  ticket: { id: string; title: string; description?: string | null; unitId?: string | null; priority?: string; status: string };
}) {
  const { hasPermission } = useAuth();
  const { procurement } = useCommunityFeatures(communityId);
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const closed = ['RESOLVED', 'CLOSED', 'CANCELLED'].includes(ticket.status);
  if (!procurement || closed || !hasPermission('procurement:escalate') || !hasPermission('workorder:recommend')) return null;
  return (
    <Button
      variant="secondary"
      loading={busy}
      onClick={async () => {
        if (!(await confirm({ title: 'Escalate to Living?', description: 'A work order is raised for approval from this complaint and Living’s operations desk arranges inspection and quotes.', confirmLabel: 'Escalate' }))) return;
        setBusy(true);
        try {
          const wo = await living.workOrder.recommend(communityId, {
            title: ticket.title.length >= 3 ? ticket.title : `Complaint: ${ticket.title}`,
            description: ticket.description?.trim() || ticket.title,
            unitId: ticket.unitId ?? undefined,
            priority: ticket.priority,
            originType: 'TICKET',
            originId: ticket.id,
          });
          await living.procurement.escalate(communityId, wo.id);
          toast.success('Escalated to Living');
          void navigate({ to: `/work-orders/${wo.id}` as string });
        } catch (err) {
          toast.error(err instanceof LivingApiError ? err.message : 'Could not escalate');
        } finally {
          setBusy(false);
        }
      }}
    >
      <Siren className="h-4 w-4" /> Escalate to Living
    </Button>
  );
}
