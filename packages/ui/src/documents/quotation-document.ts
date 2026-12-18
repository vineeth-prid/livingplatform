import type { Quotation } from '@living/living-sdk';

import { printDocument, type PrintableDocument } from './print-document';

const day = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
const KIND = { LABOUR: 'Labour', MATERIAL: 'Material', OTHER: 'Other' } as const;

/** A vendor's quotation for a job, as the owner reviews it (P2-11). */
export function quotationDocument(
  q: Quotation,
  ctx: { propertyName: string; workOrderNumber: string; jobTitle: string; unitNumber?: string | null },
): PrintableDocument {
  return {
    title: 'Quotation',
    number: q.quotationNumber,
    status: q.status.charAt(0) + q.status.slice(1).toLowerCase(),
    issuer: { name: q.vendor?.name ?? 'Vendor' },
    party: { label: 'For', lines: [ctx.propertyName, ctx.unitNumber ? `Unit ${ctx.unitNumber}` : 'Common area'] },
    meta: [
      ['Job', `${ctx.workOrderNumber} · ${ctx.jobTitle}`],
      ['Quoted on', day(q.createdAt)],
      ['Valid until', day(q.validUntil)],
    ],
    lines: q.lines.map((l) => ({
      label: l.description,
      detail: `${KIND[l.kind]} · ${Number(l.qty)} × ${Number(l.unitPrice).toFixed(2)}${Number(l.taxRate) ? ` · GST ${Number(l.taxRate)}%` : ''}`,
      amount: Number(l.amount),
    })),
    totals: [
      { label: 'Subtotal', amount: Number(q.subtotal) },
      { label: 'Tax', amount: Number(q.tax) },
      { label: 'Total', amount: Number(q.total), emphasis: true },
    ],
    currency: 'INR',
    footer: q.notes,
  };
}

export function printQuotation(q: Quotation, ctx: Parameters<typeof quotationDocument>[1]): boolean {
  return printDocument(quotationDocument(q, ctx));
}
