import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LivingApiError, type QuotationInput } from '@living/living-sdk';
import { toast } from '@living/ui';

import { living } from '../../lib/living';

export const jobKey = (communityId: string, workOrderId: string) => ['procurement', communityId, workOrderId] as const;

export function useProcurementJob(communityId: string | null | undefined, workOrderId: string, enabled = true) {
  return useQuery({
    queryKey: jobKey(communityId ?? '', workOrderId),
    queryFn: () => living.procurement.job(communityId!, workOrderId),
    enabled: !!communityId && enabled,
  });
}

function useAction<A>(fn: (a: A) => Promise<unknown>, ok: string, workOrderId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      toast.success(ok);
      void qc.invalidateQueries({ queryKey: ['procurement'] });
      void qc.invalidateQueries({ queryKey: ['work-order', workOrderId] });
      void qc.invalidateQueries({ queryKey: ['work-orders'] });
    },
    onError: (err) => toast.error(err instanceof LivingApiError ? err.message : 'Something went wrong'),
  });
}

/** Every procurement write for one job; each refreshes the job, the WO and the queues. */
export function useProcurementActions(communityId: string, workOrderId: string) {
  const p = living.procurement;
  const c = communityId;
  const w = workOrderId;
  return {
    escalate: useAction((note?: string) => p.escalate(c, w, note), 'Escalated to Living', w),
    scheduleVisit: useAction((i: { vendorId: string; scheduledAt: string; notes?: string }) => p.scheduleVisit(c, w, i), 'Site visit scheduled', w),
    cancelVisit: useAction((id: string) => p.cancelVisit(c, id), 'Visit cancelled', w),
    rescheduleVisit: useAction((i: { id: string; scheduledAt: string }) => p.rescheduleVisit(c, i.id, i.scheduledAt), 'Visit rescheduled', w),
    submitQuotation: useAction((i: QuotationInput) => p.submitQuotation(c, w, i), 'Quotation submitted', w),
    accept: useAction((i: { id: string; remarks?: string }) => p.accept(c, i.id, i.remarks), 'Quotation accepted — vendor assigned', w),
    rejectAll: useAction((reason: string) => p.rejectAll(c, w, reason), 'Quotations rejected', w),
    requote: useAction((reason: string) => p.requestRequote(c, w, reason), 'Re-quote requested', w),
  };
}
