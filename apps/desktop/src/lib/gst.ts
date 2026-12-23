/** Client-side mirror of the server's authoritative GST calculations. */
export const round2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const round0 = (n: number): number => Math.round(Number(n));

export interface LineInput {
  qty: number;
  unitPrice: number;
  discount?: number;
  gstRate: number;
  inclusive?: boolean;
  interState?: boolean;
}

export interface LineResult {
  gross: number;
  discount: number;
  net: number;
  taxableValue: number;
  gstAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}

export function calcLine(input: LineInput): LineResult {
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
  return { gross, discount, net, taxableValue, gstAmount, cgst, sgst, igst, total: round2(taxableValue + gstAmount) };
}

export function sumLines(lines: LineResult[], orderDiscount = 0) {
  const subtotal = round2(lines.reduce((s, l) => s + l.gross, 0));
  const itemDiscount = round2(lines.reduce((s, l) => s + l.discount, 0));
  const preTotal = round2(lines.reduce((s, l) => s + l.total, 0));
  const exact = round2(preTotal - orderDiscount);
  const roundOff = round2(round0(exact) - exact);
  const ratio = preTotal > 0 ? exact / preTotal : 1;
  return {
    subtotal,
    discount: round2(itemDiscount + orderDiscount),
    taxableValue: round2(lines.reduce((s, l) => s + l.taxableValue, 0) * ratio),
    cgst: round2(lines.reduce((s, l) => s + l.cgst, 0) * ratio),
    sgst: round2(lines.reduce((s, l) => s + l.sgst, 0) * ratio),
    igst: round2(lines.reduce((s, l) => s + l.igst, 0) * ratio),
    roundOff,
    total: round0(exact),
    preTotal,
  };
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`);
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
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(two(rest));
  return parts.join(' ');
}
export function amountInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  let words = `${amount < 0 ? 'Minus ' : ''}${numberToIndianWords(rupees)} Rupees`;
  if (paise > 0) words += ` and ${two(paise)} Paise`;
  return `${words} Only`;
}
