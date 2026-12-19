/**
 * 80mm thermal receipt for a POS invoice. The same layout prints from POS Billing (after a sale)
 * and from Reports (any past invoice). It prints from a hidden frame, so no pop-up is needed,
 * and the page is sized for 80mm roll paper (72mm printable width, height follows the content).
 */
export interface ReceiptSale {
  invoiceNo: string; branchName: string; branchAddress?: string | null; branchPhone?: string | null;
  cashierName: string; createdAt: string;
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
body { width: 80mm; padding: 3mm 4mm 6mm; font: 12px/1.35 'Courier New', ui-monospace, monospace; -webkit-print-color-adjust: exact }
.c { text-align: center } .r { text-align: right } .b { font-weight: 700 }
h1 { font-size: 16px; margin: 0 0 1mm; text-align: center; text-transform: uppercase; letter-spacing: .5px }
.sub { font-size: 11px; text-align: center }
.title { margin: 2mm 0 1mm; text-align: center; font-weight: 700; font-size: 13px; letter-spacing: 1px }
hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0 }
hr.d { border-top: 2px solid #000 }
table { width: 100%; border-collapse: collapse }
td, th { padding: .6mm 0; vertical-align: top }
th { font-size: 11px; text-align: left; border-bottom: 1px dashed #000 }
.q { width: 8mm; text-align: center } .a { width: 22mm; text-align: right; white-space: nowrap }
.meta td:first-child { width: 20mm }
.s { font-size: 10.5px }
.big td { font-size: 15px; font-weight: 700; padding: 1mm 0 }
.foot { margin-top: 3mm; text-align: center; font-size: 11px }
`;

export function receiptHtml(sale: ReceiptSale, company: string, currency: string): string {
  const d = new Date(sale.createdAt);
  const date = d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const tip = Number(sale.tipAmount);
  const disc = Number(sale.discountAmount);
  const change = Number(sale.changeDue ?? 0);
  const qtyTotal = sale.items.reduce((t, i) => t + Number(i.quantity), 0);
  const kv = (k: string, v: string, cls = '') => `<tr class="${cls}"><td>${k}</td><td class="r">${v}</td></tr>`;

  const items = sale.items.map((i) => {
    const q = Number(i.quantity);
    const unit = i.unitPrice != null ? Number(i.unitPrice) : Number(i.lineTotal) / (q || 1);
    return `<tr><td>${esc(i.name)}${q !== 1 ? `<div class="s">${q} x ${num(unit)}</div>` : ''}${i.staffName ? `<div class="s">Staff: ${esc(i.staffName)}</div>` : ''}</td>`
      + `<td class="q">${q}</td><td class="a">${num(i.lineTotal)}</td></tr>`;
  }).join('');

  const pays = sale.payments.map((p) => kv(`${esc(p.paymentTypeName)}${p.reference ? ` <span class="s">(${esc(p.reference)})</span>` : ''}`, num(p.amount))).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sale.invoiceNo)}</title><style>${CSS}</style></head><body>
<h1>${esc(company)}</h1>
<div class="sub">${esc(sale.branchName)}</div>
${sale.branchAddress ? `<div class="sub">${esc(sale.branchAddress)}</div>` : ''}
${sale.branchPhone ? `<div class="sub">Tel: ${esc(sale.branchPhone)}</div>` : ''}
<hr class="d"><div class="title">INVOICE</div><hr>
<table class="meta">
${kv('Invoice', `<b>${esc(sale.invoiceNo)}</b>`)}
${kv('Date', `${esc(date)} ${esc(time)}`)}
${kv('Cashier', esc(sale.cashierName))}
${sale.customerName ? kv('Customer', esc(sale.customerName)) : ''}
${sale.customerMobile ? kv('Mobile', esc(sale.customerMobile)) : ''}
</table>
<hr>
<table><thead><tr><th>Item</th><th class="q">Qty</th><th class="a">Amount</th></tr></thead><tbody>${items}</tbody></table>
<hr>
<table>
${kv(`Subtotal <span class="s">(${sale.items.length} item${sale.items.length === 1 ? '' : 's'}, qty ${qtyTotal})</span>`, num(sale.subtotal))}
${disc ? kv('Discount', `-${num(disc)}`) : ''}
${tip ? kv(`Tip${sale.tipStaffName ? ` <span class="s">(${esc(sale.tipStaffName)})</span>` : ''}`, num(tip)) : ''}
</table>
<hr class="d">
<table>${kv(`TOTAL ${esc(currency)}`, num(sale.total), 'big')}</table>
<hr class="d">
<table>${pays}${change ? kv('Change', num(change)) : ''}</table>
<hr>
<div class="foot b">Thank you for visiting!</div>
<div class="foot">Please come again</div>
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
