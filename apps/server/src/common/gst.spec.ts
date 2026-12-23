import { describe, expect, it } from 'vitest';
import {
  amountInWords,
  calcLine,
  fiscalYear,
  formatCurrency,
  fyRange,
  numberToIndianWords,
  round0,
  round2,
  sumLines,
} from './gst';

describe('GST line calculations', () => {
  it('adds GST on exclusive prices', () => {
    const line = calcLine({ qty: 2, unitPrice: 500, gstRate: 18 });
    expect(line.gross).toBe(1000);
    expect(line.taxableValue).toBe(1000);
    expect(line.gstAmount).toBe(180);
    expect(line.cgst).toBe(90);
    expect(line.sgst).toBe(90);
    expect(line.igst).toBe(0);
    expect(line.total).toBe(1180);
  });

  it('backs GST out of inclusive prices so the shelf price is the bill total', () => {
    const line = calcLine({ qty: 1, unitPrice: 1180, gstRate: 18, inclusive: true });
    expect(line.total).toBe(1180);
    expect(line.taxableValue).toBe(1000);
    expect(line.gstAmount).toBe(180);
  });

  it('uses IGST for inter-state supply and does not split into CGST/SGST', () => {
    const line = calcLine({ qty: 1, unitPrice: 1000, gstRate: 12, interState: true });
    expect(line.cgst).toBe(0);
    expect(line.sgst).toBe(0);
    expect(line.igst).toBe(120);
    expect(line.total).toBe(1120);
  });

  it('caps a line discount at the gross amount', () => {
    const line = calcLine({ qty: 1, unitPrice: 200, discount: 500, gstRate: 5 });
    expect(line.gross).toBe(200);
    expect(line.discount).toBe(200);
    expect(line.net).toBe(0);
    expect(line.total).toBe(0);
  });

  it('rounds paise rather than floating point dust', () => {
    const line = calcLine({ qty: 3, unitPrice: 99.99, gstRate: 18 });
    expect(line.gross).toBe(299.97);
    expect(line.gstAmount).toBe(53.99);
    expect(line.total).toBe(353.96);
  });
});

describe('Invoice totals', () => {
  it('sums multiple lines and rounds the grand total', () => {
    const lines = [
      calcLine({ qty: 1, unitPrice: 499, gstRate: 18 }),
      calcLine({ qty: 2, unitPrice: 250.5, gstRate: 12 }),
    ];
    const totals = sumLines(lines);
    expect(totals.subtotal).toBe(1000);
    expect(totals.taxableValue).toBe(1000);
    expect(totals.cgst + totals.sgst).toBe(149.94);
    expect(totals.total).toBe(1150);
    expect(totals.roundOff).toBe(0.06);
  });

  it('applies an order discount to the tax-inclusive total and keeps tax proportional', () => {
    const lines = [calcLine({ qty: 1, unitPrice: 1180, gstRate: 18, inclusive: true })];
    const totals = sumLines(lines, 180);
    expect(totals.discount).toBe(180);
    expect(totals.total).toBe(1000);
    expect(totals.taxableValue).toBe(847.46);
    expect(totals.cgst).toBe(76.27);
    expect(totals.sgst).toBe(76.27);
  });

  it('can skip round-off for internal calculations', () => {
    const lines = [calcLine({ qty: 1, unitPrice: 99.5, gstRate: 18 })];
    const totals = sumLines(lines, 0, false);
    expect(totals.total).toBe(117.41);
    expect(totals.roundOff).toBe(0);
  });
});

describe('Money helpers', () => {
  it('rounds to paise and rupees', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(99.994)).toBe(99.99);
    expect(round0(117.5)).toBe(118);
    expect(round0(117.49)).toBe(117);
  });

  it('formats Indian currency', () => {
    expect(formatCurrency(1234567.5)).toBe('₹12,34,567.50');
  });
});

describe('Amount in words', () => {
  it('uses the Indian numbering system', () => {
    expect(numberToIndianWords(0)).toBe('Zero');
    expect(numberToIndianWords(15)).toBe('Fifteen');
    expect(numberToIndianWords(1234567)).toBe('Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven');
    expect(numberToIndianWords(10000000)).toBe('One Crore');
  });

  it('includes paise and negative values', () => {
    expect(amountInWords(1180)).toBe('One Thousand One Hundred Eighty Rupees Only');
    expect(amountInWords(1180.5)).toBe('One Thousand One Hundred Eighty Rupees and Fifty Paise Only');
    expect(amountInWords(-5)).toBe('Minus Five Rupees Only');
  });
});

describe('Fiscal year', () => {
  it('starts on 1 April', () => {
    expect(fiscalYear('2026-03-31')).toBe('2025-26');
    expect(fiscalYear('2026-04-01')).toBe('2026-27');
    expect(fiscalYear('2026-12-13')).toBe('2026-27');
    expect(fiscalYear('2027-01-01')).toBe('2026-27');
  });

  it('returns the inclusive FY range', () => {
    const range = fyRange('2026-27');
    expect(range.from.toISOString().slice(0, 10)).toBe('2026-04-01');
    expect(range.to.toISOString().slice(0, 10)).toBe('2027-03-31');
  });
});
