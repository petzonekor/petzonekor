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

export function calcLine(input: LineInput) {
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

export function sumLines(lines: ReturnType<typeof calcLine>[], orderDiscount = 0) {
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
    gst: round2(lines.reduce((s, l) => s + l.gstAmount, 0) * ratio),
    cgst: round2(lines.reduce((s, l) => s + l.cgst, 0) * ratio),
    sgst: round2(lines.reduce((s, l) => s + l.sgst, 0) * ratio),
    igst: round2(lines.reduce((s, l) => s + l.igst, 0) * ratio),
    roundOff,
    total: round0(exact),
    preTotal,
  };
}
