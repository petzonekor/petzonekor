export const round2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const round0 = (n: number): number => Math.round(Number(n));

export interface GstLineInput {
  qty: number;
  unitPrice: number;
  discount?: number; // absolute amount for the line
  gstRate: number;
  inclusive?: boolean;
  interState?: boolean;
}

export interface GstLineResult {
  gross: number;
  discount: number;
  net: number;
  taxableValue: number;
  gstAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  rate: number;
}

/**
 * Authoritative line-level GST calculation.
 * GST-inclusive prices are back-calculated so that the printed line total
 * equals the shelf price. All values are rounded to paise.
 */
export function calcLine(input: GstLineInput): GstLineResult {
  const qty = Number(input.qty) || 0;
  const rate = Number(input.gstRate) || 0;
  const gross = round2(qty * (Number(input.unitPrice) || 0));
  const discount = round2(Math.min(Math.max(Number(input.discount) || 0, 0), gross));
  const net = round2(gross - discount);

  let taxableValue: number;
  let gstAmount: number;
  if (input.inclusive) {
    taxableValue = round2(net / (1 + rate / 100));
    gstAmount = round2(net - taxableValue);
  } else {
    taxableValue = net;
    gstAmount = round2((taxableValue * rate) / 100);
  }
  const cgst = input.interState ? 0 : round2(gstAmount / 2);
  const sgst = input.interState ? 0 : round2(gstAmount - cgst);
  const igst = input.interState ? gstAmount : 0;

  return {
    gross,
    discount,
    net,
    taxableValue,
    gstAmount,
    cgst,
    sgst,
    igst,
    total: round2(taxableValue + gstAmount),
    rate,
  };
}

export interface InvoiceTotals {
  subtotal: number;
  discount: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
}

export function sumLines(lines: GstLineResult[], orderDiscount = 0, roundTotal = true): InvoiceTotals {
  const subtotal = round2(lines.reduce((s, l) => s + l.gross, 0));
  const itemDiscount = round2(lines.reduce((s, l) => s + l.discount, 0));
  const preTotal = round2(lines.reduce((s, l) => s + l.total, 0));
  const discount = round2(itemDiscount + orderDiscount);
  // Order-level discount is applied to the grand total (tax-inclusive view).
  const exact = round2(preTotal - orderDiscount);
  const roundOff = roundTotal ? round2(round0(exact) - exact) : 0;
  const ratio = preTotal > 0 ? exact / preTotal : 1;
  return {
    subtotal,
    discount,
    taxableValue: round2(lines.reduce((s, l) => s + l.taxableValue, 0) * ratio),
    cgst: round2(lines.reduce((s, l) => s + l.cgst, 0) * ratio),
    sgst: round2(lines.reduce((s, l) => s + l.sgst, 0) * ratio),
    igst: round2(lines.reduce((s, l) => s + l.igst, 0) * ratio),
    roundOff,
    total: roundTotal ? round0(exact) : exact,
  };
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`;
}

/** Indian numbering system: crore, lakh, thousand, hundred. */
export function numberToIndianWords(num: number): string {
  const n = Math.floor(Math.abs(num));
  if (n === 0) return 'Zero';
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundred = Math.floor((n % 1000) / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (crore) parts.push(`${numberToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(twoDigits(rest));
  return parts.join(' ');
}

export function amountInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  const sign = amount < 0 ? 'Minus ' : '';
  let words = `${sign}${numberToIndianWords(rupees)} Rupees`;
  if (paise > 0) words += ` and ${twoDigits(paise)} Paise`;
  return `${words} Only`;
}

/** Indian fiscal year label for a date. Apr 2026 -> "2026-27". */
export function fiscalYear(date: Date | string = new Date()): string {
  const d = new Date(date);
  const y = d.getFullYear();
  const startYear = d.getMonth() >= 3 ? y : y - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

export function fyRange(fy: string): { from: Date; to: Date } {
  const startYear = Number(fy.slice(0, 4));
  return { from: new Date(Date.UTC(startYear, 3, 1)), to: new Date(Date.UTC(startYear + 1, 2, 31, 23, 59, 59)) };
}

export function formatCurrency(n: number): string {
  return `₹${round2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function ageFromDob(dob?: Date | string | null): string {
  if (!dob) return '';
  const d = new Date(dob);
  const now = new Date();
  let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
  if (now.getDate() < d.getDate()) months -= 1;
  if (months < 0) return '';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m} mo`;
  return m ? `${y}y ${m}m` : `${y}y`;
}
