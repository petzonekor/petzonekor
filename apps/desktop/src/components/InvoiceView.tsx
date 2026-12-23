import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { inr } from '../lib/format';
import { cn, Badge, statusTone, prettyStatus } from './ui';

export type InvoiceFormat = '80mm' | 'a5' | 'a4';

export function useQr(link?: string | null) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    if (!link) {
      setSrc('');
      return;
    }
    QRCode.toDataURL(link, { margin: 1, width: 180, color: { dark: '#0f172a', light: '#ffffff' } })
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(''));
    return () => {
      live = false;
    };
  }, [link]);
  return src;
}

const fmtDate = (d?: string) =>
  d
    ? new Date(d).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '—';

export default function InvoiceView({
  invoice,
  format = 'a4',
  showQr = true,
}: {
  invoice: any;
  format?: InvoiceFormat;
  showQr?: boolean;
}) {
  const qr = useQr(invoice?.upiLink);
  const org = invoice?.organization || {};
  const branch = invoice?.branch || {};
  const customer = invoice?.customer;
  const items = invoice?.items || [];
  const isCredit = invoice?.docType === 'credit_note' || invoice?.docType === 'debit_note';
  const title =
    invoice?.docType === 'credit_note' ? 'CREDIT NOTE' : invoice?.docType === 'debit_note' ? 'DEBIT NOTE' : 'TAX INVOICE';
  const taxable = invoice?.taxableValue || 0;
  const totalTax = (invoice?.cgst || 0) + (invoice?.sgst || 0) + (invoice?.igst || 0);

  const addr = [branch.address, branch.city, branch.state, branch.pincode].filter(Boolean).join(', ');

  const taxRows = useMemo(() => {
    const map = new Map<number, { rate: number; taxable: number; cgst: number; sgst: number; igst: number }>();
    for (const item of items) {
      const rate = item.gstRate || 0;
      const row = map.get(rate) || { rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
      row.taxable += item.taxableValue || 0;
      row.cgst += item.cgst || 0;
      row.sgst += item.sgst || 0;
      row.igst += item.igst || 0;
      map.set(rate, row);
    }
    return [...map.values()].sort((a, b) => a.rate - b.rate);
  }, [items]);

  if (!invoice) return null;

  if (format === '80mm') {
    return (
      <div id="print-area" className="receipt-80 mx-auto bg-white px-2 py-3 text-ink">
        <div className="text-center">
          <div className="text-[15px] font-extrabold uppercase tracking-wide">{org.name}</div>
          {org.legalName && org.legalName !== org.name ? <div className="text-[9px]">{org.legalName}</div> : null}
          <div className="mt-0.5 text-[9px] leading-tight">{addr || branch.name}</div>
          {branch.phone || org.phone ? <div className="text-[9px]">Ph: {branch.phone || org.phone}</div> : null}
          {branch.gstin || org.gstin ? <div className="text-[9px]">GSTIN: {branch.gstin || org.gstin}</div> : null}
        </div>
        <div className="my-1.5 border-y border-dashed border-slate-400 py-1 text-center text-[10px] font-bold uppercase">
          {title}
        </div>
        <div className="flex justify-between text-[9px]">
          <span>{invoice.invoiceNo}</span>
          <span>{fmtDate(invoice.date)}</span>
        </div>
        {isCredit && invoice.originalInvoiceNo ? (
          <div className="text-[9px]">Against: {invoice.originalInvoiceNo}</div>
        ) : null}
        <div className="mt-1 text-[9px]">
          <div>
            <span className="font-semibold">Customer:</span> {customer?.name || 'Walk-in customer'}
          </div>
          {customer?.phone ? <div>Ph: {customer.phone}</div> : null}
          {invoice.placeOfSupply ? <div>Place of supply: {invoice.placeOfSupply}</div> : null}
        </div>

        <table className="mt-1.5 w-full text-[9px]">
          <thead>
            <tr className="border-y border-dashed border-slate-400">
              <th className="py-0.5 text-left font-bold">Item</th>
              <th className="py-0.5 text-right font-bold">Qty</th>
              <th className="py-0.5 text-right font-bold">Rate</th>
              <th className="py-0.5 text-right font-bold">Amt</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item: any) => (
              <tr key={item.id} className="align-top">
                <td className="py-0.5 pr-1">
                  {item.description}
                  {item.hsn ? <span className="block text-[8px] text-slate-500">HSN {item.hsn} · GST {item.gstRate}%</span> : null}
                </td>
                <td className="py-0.5 text-right">{item.qty}</td>
                <td className="py-0.5 text-right">{Number(item.unitPrice).toFixed(2)}</td>
                <td className="py-0.5 text-right">{Number(item.total).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-1 space-y-0.5 border-t border-dashed border-slate-400 pt-1 text-[9px]">
          <Row label="Subtotal" value={inr(invoice.subtotal, { decimals: false })} />
          {invoice.discount > 0 ? <Row label="Discount" value={`− ${inr(invoice.discount, { decimals: false })}`} /> : null}
          <Row label="Taxable" value={inr(taxable)} />
          {invoice.cgst > 0 ? <Row label="CGST" value={inr(invoice.cgst)} /> : null}
          {invoice.sgst > 0 ? <Row label="SGST" value={inr(invoice.sgst)} /> : null}
          {invoice.igst > 0 ? <Row label="IGST" value={inr(invoice.igst)} /> : null}
          {invoice.roundOff ? <Row label="Round off" value={inr(invoice.roundOff)} /> : null}
          <div className="mt-1 flex justify-between border-y border-slate-500 py-1 text-[11px] font-extrabold">
            <span>TOTAL</span>
            <span>{inr(invoice.total)}</span>
          </div>
          <Row label="Paid" value={inr(invoice.paid)} />
          {invoice.balance > 0 ? <Row label="Balance due" value={inr(invoice.balance)} bold /> : null}
        </div>

        <div className="mt-1 text-[8px] leading-snug">
          <div className="font-semibold">Amount in words</div>
          <div>{invoice.amountInWords}</div>
        </div>

        {(invoice.payments || []).length ? (
          <div className="mt-1 text-[8px]">
            <span className="font-semibold">Payments: </span>
            {(invoice.payments || []).map((p: any) => `${prettyStatus(p.method)} ${inr(p.amount, { decimals: false })}`).join(' · ')}
          </div>
        ) : null}

        {showQr && qr ? (
          <div className="mt-1.5 flex flex-col items-center">
            <img src={qr} alt="UPI QR" className="h-20 w-20" />
            <div className="text-[8px]">Scan to pay with any UPI app</div>
            {branch.upiId ? <div className="text-[8px] font-semibold">{branch.upiId}</div> : null}
          </div>
        ) : null}

        <div className="mt-1.5 border-t border-dashed border-slate-400 pt-1 text-center text-[8px] leading-snug">
          {invoice.notes ? <div className="mb-1 italic">“{invoice.notes}”</div> : null}
          <div>Thank you for choosing {org.name}.</div>
          <div>Goods once sold are only exchangeable per store policy.</div>
          <div className="mt-1 font-semibold">Powered by PetZone ERP</div>
        </div>
      </div>
    );
  }

  const compact = format === 'a5';
  return (
    <div
      id="print-area"
      className={cn('mx-auto bg-white text-ink', compact ? 'sheet-a5' : 'sheet-a4', compact ? 'p-5 text-[11px]' : 'p-8 text-[12px]')}
    >
      {/* Header */}
      <div className={cn('flex items-start justify-between gap-4 border-b-2 border-brand-600 pb-4', compact ? 'pb-3' : '')}>
        <div className="flex items-start gap-3">
          <span className={cn('grid place-items-center rounded-xl bg-brand-600 font-extrabold text-white', compact ? 'h-10 w-10 text-sm' : 'h-12 w-12 text-base')}>PZ</span>
          <div>
            <div className={cn('font-extrabold leading-tight tracking-tight', compact ? 'text-[15px]' : 'text-[19px]')}>{org.name}</div>
            {org.legalName && org.legalName !== org.name ? <div className="text-[10px] text-slate-500">{org.legalName}</div> : null}
            <div className="mt-1 max-w-[260px] text-[10px] leading-snug text-slate-500">{addr}</div>
            <div className="mt-1 text-[10px] text-slate-500">
              {branch.phone || org.phone ? `Ph: ${branch.phone || org.phone}` : ''}
              {org.email ? ` · ${org.email}` : ''}
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className="inline-block rounded-lg bg-brand-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-brand-700">
            {title}
          </div>
          <div className={cn('mt-2 font-mono font-bold', compact ? 'text-[11px]' : 'text-[13px]')}>{invoice.invoiceNo}</div>
          <div className="mt-0.5 text-[10px] text-slate-500">{fmtDate(invoice.date)}</div>
          {branch.gstin || org.gstin ? (
            <div className="mt-1 text-[10px] text-slate-500">
              GSTIN: <span className="font-mono">{branch.gstin || org.gstin}</span>
            </div>
          ) : null}
          {isCredit ? (
            <div className="mt-1">
              <Badge tone="violet">Against {invoice.originalInvoiceNo || 'original invoice'}</Badge>
            </div>
          ) : null}
        </div>
      </div>

      {/* Parties */}
      <div className={cn('mt-4 grid gap-4', compact ? 'grid-cols-2' : 'grid-cols-2')}>
        <div>
          <div className="mb-1 text-[9px] font-bold uppercase tracking-wide text-slate-400">Billed to</div>
          <div className="font-bold">{customer?.name || 'Walk-in customer'}</div>
          {customer?.phone ? <div className="text-[10px] text-slate-600">{customer.phone}</div> : null}
          {customer?.address ? <div className="text-[10px] leading-snug text-slate-500">{customer.address}</div> : null}
          {customer?.gstin ? <div className="mt-0.5 font-mono text-[10px] text-slate-500">GSTIN: {customer.gstin}</div> : null}
          {customer?.pets?.length ? (
            <div className="mt-1 text-[10px] text-slate-500">Pets: {customer.pets.map((p: any) => p.name).join(', ')}</div>
          ) : null}
        </div>
        <div className={cn(compact ? '' : 'text-right')}>
          <div className="mb-1 text-[9px] font-bold uppercase tracking-wide text-slate-400">Invoice details</div>
          <div className="space-y-0.5 text-[10px] text-slate-600">
            <div>
              Place of supply: <span className="font-semibold">{invoice.placeOfSupply || branch.state || '—'}</span>
            </div>
            <div>
              Payment status: <span className="font-semibold">{prettyStatus(invoice.status)}</span>
            </div>
            <div>
              Billed by: <span className="font-semibold">{invoice.user?.name || 'Staff'}</span>
            </div>
            <div>
              Branch: <span className="font-semibold">{branch.name}</span> ({branch.code})
            </div>
          </div>
        </div>
      </div>

      {/* Items */}
      <table className="mt-5 w-full border-collapse text-left">
        <thead>
          <tr className="bg-slate-50 text-[9px] font-bold uppercase tracking-wide text-slate-500">
            <th className="border-y border-slate-200 px-2 py-2">#</th>
            <th className="border-y border-slate-200 px-2 py-2">Description</th>
            <th className="border-y border-slate-200 px-2 py-2">HSN/SAC</th>
            <th className="border-y border-slate-200 px-2 py-2 text-right">Qty</th>
            <th className="border-y border-slate-200 px-2 py-2 text-right">Rate</th>
            <th className="border-y border-slate-200 px-2 py-2 text-right">Discount</th>
            <th className="border-y border-slate-200 px-2 py-2 text-right">GST</th>
            <th className="border-y border-slate-200 px-2 py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item: any, i: number) => (
            <tr key={item.id} className="align-top text-[10.5px]">
              <td className="border-b border-slate-100 px-2 py-2 text-slate-400">{i + 1}</td>
              <td className="border-b border-slate-100 px-2 py-2 font-semibold">
                {item.description}
                {item.refType ? <span className="ml-1 text-[9px] font-normal text-slate-400">({prettyStatus(item.refType)})</span> : null}
              </td>
              <td className="border-b border-slate-100 px-2 py-2 font-mono text-[9.5px] text-slate-500">{item.hsn || '—'}</td>
              <td className="border-b border-slate-100 px-2 py-2 text-right">{item.qty}</td>
              <td className="border-b border-slate-100 px-2 py-2 text-right">{inr(item.unitPrice)}</td>
              <td className="border-b border-slate-100 px-2 py-2 text-right">{item.discount ? inr(item.discount) : '—'}</td>
              <td className="border-b border-slate-100 px-2 py-2 text-right">
                {item.gstRate}%
                <div className="text-[9px] text-slate-400">{inr((item.cgst || 0) + (item.sgst || 0) + (item.igst || 0))}</div>
              </td>
              <td className="border-b border-slate-100 px-2 py-2 text-right font-semibold">{inr(item.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals + tax summary */}
      <div className="mt-4 grid gap-4 md:grid-cols-[1.3fr_1fr]">
        <div className="space-y-3">
          <div>
            <div className="mb-1 text-[9px] font-bold uppercase tracking-wide text-slate-400">GST summary</div>
            <table className="w-full text-[9.5px]">
              <thead>
                <tr className="text-slate-500">
                  <th className="border-b border-slate-200 py-1 text-left font-semibold">Rate</th>
                  <th className="border-b border-slate-200 py-1 text-right font-semibold">Taxable</th>
                  <th className="border-b border-slate-200 py-1 text-right font-semibold">CGST</th>
                  <th className="border-b border-slate-200 py-1 text-right font-semibold">SGST</th>
                  <th className="border-b border-slate-200 py-1 text-right font-semibold">IGST</th>
                </tr>
              </thead>
              <tbody>
                {taxRows.map((t) => (
                  <tr key={t.rate}>
                    <td className="border-b border-slate-100 py-1">{t.rate}%</td>
                    <td className="border-b border-slate-100 py-1 text-right">{inr(t.taxable)}</td>
                    <td className="border-b border-slate-100 py-1 text-right">{inr(t.cgst)}</td>
                    <td className="border-b border-slate-100 py-1 text-right">{inr(t.sgst)}</td>
                    <td className="border-b border-slate-100 py-1 text-right">{inr(t.igst)}</td>
                  </tr>
                ))}
                {!taxRows.length ? (
                  <tr>
                    <td colSpan={5} className="py-1 text-slate-400">
                      No taxable items
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
            <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Amount in words</div>
            <div className="mt-0.5 text-[10px] font-semibold leading-snug">{invoice.amountInWords}</div>
          </div>

          {invoice.notes ? (
            <div className="text-[10px] leading-snug text-slate-500">
              <span className="font-semibold text-slate-600">Notes: </span>
              {invoice.notes}
            </div>
          ) : null}
        </div>

        <div>
          <div className="space-y-1 rounded-xl border border-slate-200 p-3 text-[10.5px]">
            <Row label="Subtotal" value={inr(invoice.subtotal)} />
            {invoice.discount > 0 ? <Row label="Discount" value={`− ${inr(invoice.discount)}`} /> : null}
            <Row label="Taxable value" value={inr(taxable)} />
            {invoice.cgst > 0 ? <Row label="CGST" value={inr(invoice.cgst)} /> : null}
            {invoice.sgst > 0 ? <Row label="SGST" value={inr(invoice.sgst)} /> : null}
            {invoice.igst > 0 ? <Row label="IGST" value={inr(invoice.igst)} /> : null}
            {invoice.roundOff ? <Row label="Round off" value={inr(invoice.roundOff)} /> : null}
            <div className="mt-1 flex items-center justify-between border-t border-slate-200 pt-1.5 text-[14px] font-extrabold">
              <span>Total</span>
              <span>{inr(invoice.total)}</span>
            </div>
            <Row label="Paid" value={inr(invoice.paid)} />
            <Row label={invoice.balance > 0 ? 'Balance due' : 'Settled'} value={inr(invoice.balance)} bold={invoice.balance > 0} />
          </div>

          {(invoice.payments || []).length ? (
            <div className="mt-2 rounded-lg border border-slate-200 p-2.5">
              <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Payment details</div>
              {(invoice.payments || []).map((p: any) => (
                <div key={p.id} className="mt-1 flex justify-between text-[10px]">
                  <span>
                    {prettyStatus(p.method)} {p.ref ? <span className="text-slate-400">· {p.ref}</span> : null}
                  </span>
                  <span className="font-semibold">{inr(p.amount)}</span>
                </div>
              ))}
            </div>
          ) : null}

          {showQr && qr ? (
            <div className="mt-2 flex items-center gap-2.5 rounded-lg border border-slate-200 p-2.5">
              <img src={qr} alt="UPI QR" className="h-16 w-16" />
              <div className="text-[9.5px] leading-snug text-slate-500">
                <div className="font-semibold text-slate-700">Scan to pay</div>
                <div>{branch.upiId || org.name}</div>
                <div>UPI · GPay · PhonePe · Paytm</div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className={cn('mt-6 flex items-end justify-between gap-6 border-t border-slate-200 pt-3 text-[9.5px] text-slate-500', compact ? 'mt-4' : '')}>
        <div className="max-w-[55%] leading-relaxed">
          <div className="font-semibold text-slate-600">Terms &amp; conditions</div>
          <div>1. Goods once sold are only exchangeable within 7 days with this invoice.</div>
          <div>2. Medicines and opened food packs cannot be returned.</div>
          <div>3. Subject to {branch.city || org.city || 'local'} jurisdiction.</div>
          <div className="mt-1.5 text-[9px] text-slate-400">This is a computer-generated invoice. No signature is required.</div>
        </div>
        <div className="text-right">
          <div className="mb-7 text-[9px] text-slate-400">For {org.name}</div>
          <div className="border-t border-slate-300 pt-1 font-semibold text-slate-600">Authorised signatory</div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-dashed border-slate-200 pt-2 text-[8px] uppercase tracking-wide text-slate-300">
        <span>PetZone ERP · GST compliant billing</span>
        <span>{invoice.invoiceNo}</span>
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: React.ReactNode; bold?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-slate-500">{label}</span>
      <span className={cn('tabular-nums', bold ? 'font-bold text-red-600' : 'font-semibold text-slate-700')}>{value}</span>
    </div>
  );
}
