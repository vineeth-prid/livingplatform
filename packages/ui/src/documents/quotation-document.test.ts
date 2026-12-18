import { describe, expect, it } from 'vitest';
import type { Quotation } from '@living/living-sdk';

import { quotationDocument } from './quotation-document';

describe('printable quotation (P2-11)', () => {
  it('prints the vendor’s lines and the server’s totals, decimals as numbers', () => {
    const q = {
      quotationNumber: 'QTN-000007-R2', status: 'SUBMITTED', createdAt: '2026-12-18T10:00:00Z', validUntil: '2026-12-31T18:29:59Z',
      subtotal: '1450.00', tax: '261.00', total: '1711.00', notes: 'Parts warranted 6 months',
      vendor: { id: 'v', name: 'Kumar Plumbing' },
      lines: [
        { id: 'a', kind: 'LABOUR', description: 'Replace mixer', qty: '1', unitPrice: '450.00', taxRate: '18', amount: '450.00', sortOrder: 0 },
        { id: 'b', kind: 'MATERIAL', description: 'Mixer', qty: '1', unitPrice: '1000.00', taxRate: '0', amount: '1000.00', sortOrder: 1 },
      ],
    } as unknown as Quotation;
    const doc = quotationDocument(q, { propertyName: 'Skyline', workOrderNumber: 'WO-000042', jobTitle: 'Leaking tap', unitNumber: '101' });
    expect(doc.number).toBe('QTN-000007-R2');
    expect(doc.issuer.name).toBe('Kumar Plumbing');
    expect(doc.lines.map((l) => l.amount)).toEqual([450, 1000]);
    expect(doc.lines[0]!.detail).toContain('GST 18%');
    expect(doc.lines[1]!.detail).not.toContain('GST');
    expect(doc.totals.at(-1)).toEqual({ label: 'Total', amount: 1711, emphasis: true });
    expect(doc.party?.lines).toEqual(['Skyline', 'Unit 101']);
  });
});
