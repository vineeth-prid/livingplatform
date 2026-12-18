import { Prisma, type QuotationLineKind } from '@prisma/client';

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

export interface QuotationLineInput {
  kind: QuotationLineKind;
  description: string;
  qty: number | string;
  unitPrice: number | string;
  /** Percent, e.g. 18. */
  taxRate?: number | string;
}

export interface PricedLine {
  kind: QuotationLineKind;
  description: string;
  qty: Dec;
  unitPrice: Dec;
  taxRate: Dec;
  /** qty × unitPrice, before tax. */
  amount: Dec;
  /** This line's tax. */
  tax: Dec;
  sortOrder: number;
}

export interface PricedQuotation {
  lines: PricedLine[];
  subtotal: Dec;
  tax: Dec;
  total: Dec;
  /** Labour lines incl. their tax — becomes the work order's labour estimate. */
  labour: Dec;
  /** Material and other lines incl. tax — the material estimate. */
  material: Dec;
}

const paise = (d: Dec) => d.toDecimalPlaces(2, D.ROUND_HALF_UP);

/**
 * Price a quotation on the server (P2-05): exact decimals, each line and each
 * line's tax rounded to the paisa, totals summed from the rounded parts — so the
 * printed lines always add up to the printed total.
 */
export function priceQuotation(input: QuotationLineInput[]): PricedQuotation {
  const lines = input.map((l, i) => {
    const qty = new D(l.qty);
    const unitPrice = new D(l.unitPrice);
    const taxRate = new D(l.taxRate ?? 0);
    const amount = paise(qty.mul(unitPrice));
    return {
      kind: l.kind,
      description: l.description.trim(),
      qty,
      unitPrice,
      taxRate,
      amount,
      tax: paise(amount.mul(taxRate).div(100)),
      sortOrder: i,
    };
  });
  const sum = (xs: Dec[]) => xs.reduce((a, b) => a.add(b), new D(0));
  const subtotal = sum(lines.map((l) => l.amount));
  const tax = sum(lines.map((l) => l.tax));
  const gross = (kinds: QuotationLineKind[]) =>
    sum(lines.filter((l) => kinds.includes(l.kind)).map((l) => l.amount.add(l.tax)));
  return {
    lines,
    subtotal,
    tax,
    total: subtotal.add(tax),
    labour: gross(['LABOUR']),
    material: gross(['MATERIAL', 'OTHER']),
  };
}

/** QTN-000123, with "-R2" from the first revision on. */
export function formatQuotationNumber(n: number, version = 1): string {
  return `QTN-${String(n).padStart(6, '0')}${version > 1 ? `-R${version}` : ''}`;
}
