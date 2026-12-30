/**
 * 80mm thermal receipt for a POS invoice, in the layout the salon approved (2026-12-19). The same layout prints from POS Billing (after a sale)
 * and from Reports (any past invoice). It prints from a hidden frame, so no pop-up is needed,
 * and the page is sized for 80mm roll paper (72mm printable width, height follows the content).
 */
export interface ReceiptSale {
  invoiceNo: string; branchName: string; branchAddress?: string | null; branchPhone?: string | null;
  cashierName: string; createdAt: string; status?: string;
  customerName?: string | null; customerMobile?: string | null;
  subtotal: string; discountAmount: string; tipAmount: string; tipStaffName: string | null; total: string; changeDue: string | null;
  items: { id: string; name: string; quantity: string; unitPrice?: string; lineTotal: string; staffName: string | null }[];
  payments: { id: string; paymentTypeName: string; amount: string; reference: string | null }[];
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const num = (n: number | string) => Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const CSS = `
@page { size: 80mm auto; margin: 0 }
* { box-sizing: border-box }
html, body { margin: 0; padding: 0; background: #fff; color: #000 }
body { width: 80mm; padding: 4mm 4mm 6mm; font: 13px/1.4 system-ui, 'Segoe UI', Roboto, Arial, sans-serif; -webkit-print-color-adjust: exact }
h1 { font-size: 17px; font-weight: 700; margin: 0 0 .5mm }
.dot { border: 0; border-top: 1px dotted #000; margin: 2.5mm 0 }
.sol { border: 0; border-top: 1px solid #000; margin: 2mm 0 }
table { width: 100%; border-collapse: collapse }
td { padding: .8mm 0; vertical-align: top }
.q { width: 8mm; text-align: center } .r { text-align: right; white-space: nowrap }
.s { font-size: 11.5px }
.b td { font-weight: 700; font-size: 14px }
.cx { margin: 1mm 0 2mm; padding: 1mm; border: 2px solid #000; text-align: center; font-size: 16px; font-weight: 700 }
.ty { margin-top: 4mm; text-align: center; font-style: italic; font-size: 14px }
`;

export function receiptHtml(sale: ReceiptSale, company: string, currency: string): string {
  const m = (n: number | string) => `${esc(currency)} ${num(n)}`;
  const tip = Number(sale.tipAmount);
  const disc = Number(sale.discountAmount);
  const change = Number(sale.changeDue ?? 0);
  const kv = (k: string, v: string, cls = '') => `<tr class="${cls}"><td>${k}</td><td class="r">${v}</td></tr>`;

  const items = sale.items.map((i) => {
    const q = Number(i.quantity);
    return `<tr><td>${esc(i.name)}${i.staffName ? `<div class="s">Staff: ${esc(i.staffName)}</div>` : ''}</td>`
      + `<td class="q">${q}</td><td class="r">${m(i.lineTotal)}</td></tr>`;
  }).join('');

  const pays = sale.payments.map((p) => kv(`Paid by ${esc(p.paymentTypeName)}${p.reference ? ` (${esc(p.reference)})` : ''}`, m(p.amount))).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sale.invoiceNo)}</title><style>${CSS}</style></head><body>
${sale.status === 'canceled' ? '<div class="cx">CANCELED</div>' : ''}
<h1>${esc(company)}</h1>
<div>${esc(sale.branchName)}</div>
<div>${esc(sale.invoiceNo)} · ${esc(new Date(sale.createdAt).toLocaleString())}</div>
<div>Cashier: ${esc(sale.cashierName)}</div>
${sale.customerName ? `<div>Customer: ${esc(sale.customerName)}${sale.customerMobile ? ` · ${esc(sale.customerMobile)}` : ''}</div>` : ''}
<hr class="dot">
<table>${items}</table>
<hr class="sol">
<table>
${kv('Subtotal', m(sale.subtotal))}
${disc ? kv('Discount', `− ${m(disc)}`) : ''}
${tip ? kv(`Tip${sale.tipStaffName ? ` (${esc(sale.tipStaffName)})` : ''}`, m(tip)) : ''}
${kv('Total', m(sale.total), 'b')}
${pays}
${change ? kv('Change', m(change)) : ''}
</table>
<div class="ty">Thank you!</div>
</body></html>`;
}

/** Prints the receipt through a hidden iframe (no pop-up blocker), then removes the frame. */
export function printReceipt(sale: ReceiptSale, company: string, currency: string) {
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const doc = f.contentDocument!;
  doc.open();
  doc.write(receiptHtml(sale, company, currency));
  doc.close();
  const go = () => {
    const w = f.contentWindow!;
    w.focus();
    w.print();
    setTimeout(() => f.remove(), 1000);
  };
  // Give the frame a moment to lay out before the print dialog opens.
  setTimeout(go, 100);
}
