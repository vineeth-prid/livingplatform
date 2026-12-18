import type { HttpClient } from '../http';

/** Standalone Property P2: inspect → quote → decide around a pending work order. */

export type SiteVisitStatus = 'SCHEDULED' | 'CONFIRMED' | 'DONE' | 'CANCELLED';
export type QuotationStatus = 'DRAFT' | 'SUBMITTED' | 'REVISED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'WITHDRAWN';
export type QuotationLineKind = 'LABOUR' | 'MATERIAL' | 'OTHER';
export type OpsQueueTab = 'escalated' | 'inspections' | 'awaiting-quotes' | 'awaiting-owner';

/** Money and quantities arrive as decimal strings; `Number()` them to display. */
type Decimal = string | number;

export interface SiteVisit {
  id: string;
  communityId: string;
  workOrderId: string;
  vendorId: string;
  status: SiteVisitStatus;
  scheduledAt: string;
  confirmedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  findings: string | null;
  notes: string | null;
  vendor?: { id: string; name: string; phone: string | null };
  workOrder?: { id: string; number: number; title: string; description: string; unit: { unitNumber: string } | null };
}

export interface QuotationLine {
  id: string;
  kind: QuotationLineKind;
  description: string;
  qty: Decimal;
  unitPrice: Decimal;
  taxRate: Decimal;
  amount: Decimal;
  sortOrder: number;
}

export interface Quotation {
  id: string;
  quotationNumber: string;
  number: number;
  version: number;
  communityId: string;
  workOrderId: string;
  vendorId: string;
  status: QuotationStatus;
  validUntil: string;
  subtotal: Decimal;
  tax: Decimal;
  total: Decimal;
  notes: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  createdAt: string;
  lines: QuotationLine[];
  vendor?: { id: string; name: string };
  workOrder?: { id: string; number: number; title: string };
}

export interface ProcurementJob {
  workOrder: {
    id: string;
    workOrderNumber: string;
    title: string;
    description: string;
    status: string;
    priority: string;
    escalatedAt: string | null;
    createdAt: string;
    unitId: string | null;
    unit: { unitNumber: string } | null;
    assignedVendorId: string | null;
  };
  visits: SiteVisit[];
  quotations: Quotation[];
  inspectionPhotos: { id: string; fileName: string; contentType: string; downloadUrl: string }[];
  /** Null for anyone who cannot decide at all (vendor, ops desk, caretaker). */
  approval: { approvalLimit: number | null; canDecide: boolean; reason: string | null } | null;
}

export interface ApprovalInboxItem {
  id: string;
  workOrderNumber: string;
  title: string;
  priority: string;
  unitNumber: string | null;
  quotationCount: number;
  lowestTotal: number;
  earliestExpiry: string;
  waitingSince: string;
  canDecide: boolean;
  approvalLimit: number | null;
}

export interface OpsQueueItem {
  id: string;
  workOrderNumber: string;
  title: string;
  priority: string;
  communityId: string;
  propertyName: string;
  unitNumber: string | null;
  escalatedAt: string;
  ageHours: number;
  quotationCount: number;
  nextVisitAt: string | null;
  stage: OpsQueueTab;
}

export interface OpsQueue {
  counts: Record<OpsQueueTab, number>;
  items: OpsQueueItem[];
}

export interface QuotationLineInput {
  kind: QuotationLineKind;
  description: string;
  qty: number;
  unitPrice: number;
  taxRate?: number;
}

export interface QuotationInput {
  /** Ops desk only: the vendor being quoted for. A vendor quotes as themselves. */
  vendorId?: string;
  validUntil: string;
  lines: QuotationLineInput[];
  notes?: string;
}

export class ProcurementResource {
  constructor(private readonly http: HttpClient) {}

  private base(communityId: string) {
    return `/communities/${communityId}`;
  }

  escalate(communityId: string, workOrderId: string, note?: string): Promise<ProcurementJob> {
    return this.http.post(`${this.base(communityId)}/work-orders/${workOrderId}/escalate`, note ? { note } : {});
  }
  job(communityId: string, workOrderId: string): Promise<ProcurementJob> {
    return this.http.get(`${this.base(communityId)}/procurement/jobs/${workOrderId}`);
  }
  approvals(communityId: string): Promise<ApprovalInboxItem[]> {
    return this.http.get(`${this.base(communityId)}/procurement/approvals`);
  }

  // Site visits
  scheduleVisit(communityId: string, workOrderId: string, input: { vendorId: string; scheduledAt: string; notes?: string }): Promise<SiteVisit> {
    return this.http.post(`${this.base(communityId)}/work-orders/${workOrderId}/site-visits`, input);
  }
  visits(communityId: string, params: { status?: SiteVisitStatus; workOrderId?: string } = {}): Promise<SiteVisit[]> {
    return this.http.get(`${this.base(communityId)}/site-visits`, params as Record<string, unknown>);
  }
  confirmVisit(communityId: string, id: string): Promise<SiteVisit> {
    return this.http.post(`${this.base(communityId)}/site-visits/${id}/confirm`, {});
  }
  completeVisit(communityId: string, id: string, findings: string): Promise<SiteVisit> {
    return this.http.post(`${this.base(communityId)}/site-visits/${id}/complete`, { findings });
  }
  cancelVisit(communityId: string, id: string): Promise<SiteVisit> {
    return this.http.post(`${this.base(communityId)}/site-visits/${id}/cancel`, {});
  }
  rescheduleVisit(communityId: string, id: string, scheduledAt: string): Promise<SiteVisit> {
    return this.http.patch(`${this.base(communityId)}/site-visits/${id}`, { scheduledAt });
  }

  // Quotations
  submitQuotation(communityId: string, workOrderId: string, input: QuotationInput): Promise<Quotation> {
    return this.http.post(`${this.base(communityId)}/work-orders/${workOrderId}/quotations`, input as unknown as Record<string, unknown>);
  }
  quotations(communityId: string, params: { status?: QuotationStatus; workOrderId?: string } = {}): Promise<Quotation[]> {
    return this.http.get(`${this.base(communityId)}/quotations`, params as Record<string, unknown>);
  }
  reviseQuotation(communityId: string, id: string, input: Omit<QuotationInput, 'vendorId'>): Promise<Quotation> {
    return this.http.post(`${this.base(communityId)}/quotations/${id}/revise`, input as unknown as Record<string, unknown>);
  }
  withdrawQuotation(communityId: string, id: string): Promise<{ id: string; status: QuotationStatus }> {
    return this.http.post(`${this.base(communityId)}/quotations/${id}/withdraw`, {});
  }

  // Decision
  accept(communityId: string, quotationId: string, remarks?: string): Promise<ProcurementJob> {
    return this.http.post(`${this.base(communityId)}/quotations/${quotationId}/accept`, remarks ? { remarks } : {});
  }
  rejectAll(communityId: string, workOrderId: string, reason: string): Promise<ProcurementJob> {
    return this.http.post(`${this.base(communityId)}/work-orders/${workOrderId}/quotations/reject-all`, { reason });
  }
  requestRequote(communityId: string, workOrderId: string, reason: string): Promise<ProcurementJob> {
    return this.http.post(`${this.base(communityId)}/work-orders/${workOrderId}/quotations/requote`, { reason });
  }

  /** Living's ops desk across every property. */
  opsQueue(tab?: OpsQueueTab): Promise<OpsQueue> {
    return this.http.get('/admin/operations/queue', tab ? { tab } : undefined);
  }
}
