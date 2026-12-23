// Everything that can be printed. Each function builds a document and opens it as a PDF
// (components/DocumentViewer.tsx), where it can be printed, saved or shared.
//
// A document is a list of blocks: a page can end between two blocks or between two rows of a
// `table.data`, never inside one. Styles are in utils/documentStyles.ts.
import { AppSettings, Order } from '../types';
import { openDocument } from '../store/documentStore';
import { orderTypeLabel, paymentMethodLabel } from './orderType';
import { getOrderDisplayNumber } from '../services/deviceIdentity';
import type { ExcelColumn, ExcelValue, SummaryLine } from './excel';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Names and notes are typed by people: they are text, never markup. */
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ESCAPES[c]);

function formatTaxPercent(rate: number): number {
  const n = Number(rate || 0);
  return n > 1 ? n : Math.round(n * 10000) / 100;
}

// Western digits everywhere, like the amounts.
const day = (value: string | Date) => new Date(value).toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' });
const time = (value: string | Date) => new Date(value).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
const plain = (n: number) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });
const money = (n: number) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Keeps the minus sign on the correct side inside Arabic text. */
const ltr = (text: string) => `<bdi dir="ltr">${esc(text)}</bdi>`;
/** Codes and dates read left to right, on their own or inside Arabic text. */
const text = (value: ExcelValue) => (/^[\x20-\x7e]+$/.test(String(value ?? ''))
  ? ltr(String(value))
  : esc(value || '-').replace(/\d{4}-\d{2}-\d{2}/g, date => `<bdi dir="ltr">${date}</bdi>`));
const amount = (n: number, currency: string) => `${ltr(money(n))} ${esc(currency)}`;

// ── Building blocks ──────────────────────────────────────

const letterhead = (settings: AppSettings, title: string, subtitle = '') => `
  <div class="letterhead">
    <div class="brand">
      <img class="logo" alt="">
      <div>
        <h1>${esc(settings.restaurantNameAr)}</h1>
        ${[settings.branchNameAr, settings.addressAr].filter(Boolean).map(line => `<p>${esc(line)}</p>`).join('')}
        <p>${[settings.phone && `هاتف: ${ltr(settings.phone)}`, settings.taxId && `الرقم الضريبي: ${ltr(settings.taxId)}`].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
    <div class="doc-title"><h2>${esc(title)}</h2>${subtitle ? `<p>${text(subtitle)}</p>` : ''}</div>
  </div>`;

/** Label and value pairs; values are HTML. */
const facts = (pairs: [string, string][]) =>
  `<div class="facts">${pairs.map(([label, value]) => `<div><span>${esc(label)}</span><strong>${value}</strong></div>`).join('')}</div>`;

const section = (title: string) => `<div class="section keep">${esc(title)}</div>`;

/** Cells are HTML. */
const table = (columns: { header: string; num?: boolean }[], rows: string[][], empty = 'لا توجد بيانات في هذه الفترة') => (rows.length === 0
  ? `<div class="empty">${esc(empty)}</div>`
  : `<table class="data"><thead><tr>${columns.map(c => `<th${c.num ? ' class="num"' : ''}>${esc(c.header)}</th>`).join('')}</tr></thead>
     <tbody>${rows.map(row => `<tr>${row.map((cell, i) => `<td${columns[i].num ? ' class="num"' : ''}>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`);

type Total = [label: string, value: string, className?: string];
const totals = (lines: Total[]) =>
  `<div class="totals">${lines.map(([label, value, cls]) => `<div${cls ? ` class="${cls}"` : ''}><span>${esc(label)}</span><strong>${value}</strong></div>`).join('')}</div>`;

const SIGNATURES = '<div class="signatures"><span>المدير</span><span>المحاسب</span><span>المستلم</span></div>';
const printedAt = () => `تاريخ الإصدار: ${day(new Date())} ${time(new Date())}`;

/** Name and size, and below them the extras that are part of the price. */
const itemName = (item: any, language: string) => {
  const name = (x: any) => esc(language === 'ar' ? x.nameAr : x.nameEn || x.nameAr);
  const extras = (item.selectedAddons || []).filter((a: any) => a?.nameAr || a?.nameEn).map(name).join('، ');
  return `${name(item)}${item.selectedVariant ? ` (${name(item.selectedVariant)})` : ''}${extras ? `<br><small>+ ${extras}</small>` : ''}`;
};

// ── Tables and reports ───────────────────────────────────

export interface TableDocument {
  title: string;
  subtitle?: string;
  settings: AppSettings;
  currency: string;
  /** The same definition utils/excel.ts takes, so a report's PDF and Excel file always agree. */
  columns: ExcelColumn[];
  rows: ExcelValue[][];
  summary?: SummaryLine[];
}

export function printTable({ title, subtitle, settings, currency, columns, rows, summary = [] }: TableDocument) {
  openDocument({
    title,
    fileName: [title, subtitle].filter(Boolean).join(' - '),
    paper: 'a4',
    html: `
      ${letterhead(settings, title, subtitle)}
      ${table(
        columns.map(c => ({ header: c.kind === 'money' ? `${c.header} (${currency})` : c.header, num: Boolean(c.kind && c.kind !== 'text') })),
        rows.map(row => row.map((value, i) => (typeof value === 'number'
          ? ltr(columns[i].kind === 'money' ? money(value) : plain(value))
          : text(value)))),
      )}
      ${summary.length ? totals(summary.map(s => [s.label, typeof s.value !== 'number' ? esc(s.value) : s.money ? amount(s.value, currency) : ltr(plain(s.value)), s.grand ? 'grand' : ''])) : ''}
      <div class="note">${printedAt()}</div>`,
  });
}

export function printPurchaseInvoice(options: {
  invoiceNumber: string;
  date: string;
  supplierName: string;
  items: { name: string; quantity: number; price: number; total: number }[];
  totalAmount: number;
  paymentMethod: string;
  currency: string;
  settings: AppSettings;
  notes?: string;
}) {
  const { invoiceNumber, date, supplierName, items, totalAmount, paymentMethod, currency, settings, notes } = options;
  openDocument({
    title: `فاتورة شراء #${invoiceNumber}`,
    fileName: `فاتورة شراء ${invoiceNumber}`,
    paper: 'a4',
    html: `
      ${letterhead(settings, 'فاتورة شراء', `#${invoiceNumber}`)}
      ${facts([
        ['المورد', esc(supplierName)],
        ['التاريخ', ltr(date)],
        ['طريقة الدفع', esc(paymentMethodLabel(paymentMethod))],
      ])}
      ${table(
        [{ header: '#' }, { header: 'الصنف' }, { header: 'الكمية', num: true }, { header: 'السعر', num: true }, { header: 'الإجمالي', num: true }],
        items.map((item, i) => [String(i + 1), esc(item.name), ltr(plain(item.quantity)), ltr(money(item.price)), ltr(money(item.total))]),
        'لا توجد أصناف',
      )}
      ${totals([['الإجمالي', amount(totalAmount, currency), 'grand']])}
      ${notes ? `<div class="note"><strong>ملاحظات:</strong> ${esc(notes)}</div>` : ''}
      ${SIGNATURES}`,
  });
}

export function printShiftReport({ shift, orders, currency, settings }: { shift: any; orders: Order[]; currency: string; settings: AppSettings }) {
  const at = (value?: string) => (value ? `${day(value)} ${time(value)}` : 'مفتوحة');
  const value = (n?: number | null) => (n === null || n === undefined ? '-' : amount(n, currency));
  const closed = shift.endBalance !== null && shift.endBalance !== undefined;
  const diff = Number(shift.endBalance || 0) - Number(shift.expectedBalance || 0);
  openDocument({
    title: 'تقرير الوردية',
    fileName: `تقرير وردية ${shift.userName || ''} ${new Date(shift.startTime).toLocaleDateString('en-CA')}`,
    paper: 'a4',
    html: `
      ${letterhead(settings, 'تقرير الوردية', shift.userName)}
      ${facts([
        ['الكاشير', esc(shift.userName)],
        ['بداية الوردية', at(shift.startTime)],
        ['نهاية الوردية', at(shift.endTime)],
        ['الرصيد الافتتاحي', value(shift.startBalance)],
        ['الرصيد المتوقع', value(shift.expectedBalance)],
        ['الرصيد الفعلي', value(shift.endBalance)],
      ])}
      ${section(`فواتير الوردية (${orders.length})`)}
      ${table(
        [{ header: 'الفاتورة' }, { header: 'الوقت' }, { header: 'نوع الطلب' }, { header: 'الدفع' }, { header: 'العميل' }, { header: `الإجمالي (${currency})`, num: true }],
        orders.map(o => [ltr(`#${getOrderDisplayNumber(o)}`), time(o.createdAt), esc(orderTypeLabel(o)), esc(paymentMethodLabel(o.paymentMethod)), esc(o.customerName || '-'), ltr(money(o.total))]),
        'لا توجد مبيعات في هذه الوردية',
      )}
      ${totals([
        ['إجمالي المبيعات', value(shift.totalSales), 'grand'],
        ...(closed ? [[
          'فرق النقدية',
          diff === 0 ? 'متطابق' : `${diff < 0 ? 'عجز' : 'زيادة'} ${amount(Math.abs(diff), currency)}`,
          diff < 0 ? 'bad' : 'good',
        ] as Total] : []),
      ])}
      ${SIGNATURES}`,
  });
}

// ── Sales invoices ───────────────────────────────────────

interface InvoiceOptions { order: Order; settings: AppSettings; currency: string; language: string }

const payment = (order: Order) => {
  const received = order.amountReceived ?? order.total;
  return { received, remaining: Math.max(0, order.total - received), method: paymentMethodLabel(order.paymentMethod) };
};

/** What was added to or taken off the subtotal; lines that are zero are left out. */
const adjustments = (order: Order, settings: AppSettings): [string, number][] => {
  const lines: [string, number][] = [];
  if (order.serviceCharge > 0) lines.push(['رسوم الخدمة', order.serviceCharge]);
  if (order.tax > 0) lines.push([`ضريبة القيمة المضافة (${formatTaxPercent(settings.taxRate)}%)`, order.tax]);
  if (order.discount > 0) lines.push(['الخصم', -order.discount]);
  if (Number(order.loyaltyDiscount || 0) > 0) {
    lines.push([`خصم الولاء${order.loyaltyApplied?.[0]?.name ? ` (${order.loyaltyApplied[0].name})` : ''}`, -Number(order.loyaltyDiscount)]);
  }
  if (Number(order.pointsRedeemed || 0) > 0) lines.push([`استبدال نقاط (${order.pointsRedeemed} نقطة)`, -Number(order.pointsRedeemValue || 0)]);
  return lines;
};

export function printTaxInvoiceA4({ order, settings, currency, language }: InvoiceOptions) {
  const number = getOrderDisplayNumber(order);
  const { received, remaining, method } = payment(order);
  const title = order.tax > 0 ? 'فاتورة ضريبية' : 'فاتورة';
  openDocument({
    title: `${title} #${number}`,
    fileName: `فاتورة ${number}`,
    paper: 'a4',
    html: `
      ${letterhead(settings, title, `#${number}`)}
      ${facts([
        ['التاريخ', day(order.createdAt)],
        ['الوقت', time(order.createdAt)],
        ['نوع الخدمة', esc(orderTypeLabel(order))],
        ['طريقة الدفع', esc(method)],
        ['الكاشير', esc(order.performedBy?.name || 'غير محدد')],
        ...(order.customerName ? [['العميل', esc(order.customerName)] as [string, string]] : []),
      ])}
      ${table(
        [{ header: '#' }, { header: 'الصنف' }, { header: 'الكمية', num: true }, { header: 'السعر', num: true }, { header: 'الإجمالي', num: true }],
        order.items.map((item: any, i: number) => [
          String(i + 1), itemName(item, language), ltr(plain(item.quantity)), ltr(money(item.totalItemPrice)), ltr(money(item.totalItemPrice * item.quantity)),
        ]),
        'لا توجد أصناف',
      )}
      ${totals([
        ['المجموع الفرعي', amount(order.subtotal, currency)],
        ...adjustments(order, settings).map(([label, n]): Total => [label, amount(n, currency)]),
        ['الإجمالي النهائي', amount(order.total, currency), 'grand'],
        ['المبلغ المستلم', amount(received, currency)],
        ['المبلغ المتبقي', amount(remaining, currency)],
        ...(Number(order.pointsEarned || 0) > 0 ? [['نقاط مكتسبة', ltr(`+${order.pointsEarned}`)] as Total] : []),
      ])}
      ${order.callNumber ? `<div class="call">رقم النداء: ${ltr(`#${order.callNumber}`)}</div>` : ''}
      ${order.tax > 0 ? '<div class="note">* جميع الأسعار تشمل ضريبة القيمة المضافة</div>' : ''}
      <div class="thanks">شكراً لزيارتكم</div>`,
  });
}

export function printThermalReceipt({ order, settings, currency, language }: InvoiceOptions) {
  const number = getOrderDisplayNumber(order);
  const { received, remaining, method } = payment(order);
  const row = (label: string, value: string, cls = '') => `<div${cls ? ` class="${cls}"` : ''}><span>${esc(label)}</span><span>${value}</span></div>`;
  openDocument({
    title: `إيصال #${number}`,
    fileName: `إيصال ${number}`,
    paper: 'thermal',
    html: `
      <div class="r-head">
        <h1>${esc(settings.restaurantNameAr)}</h1>
        ${[settings.branchNameAr, settings.addressAr].filter(Boolean).map(line => `<p>${esc(line)}</p>`).join('')}
        ${settings.phone ? `<p>هاتف: ${ltr(settings.phone)}</p>` : ''}
        ${settings.taxId ? `<p>الرقم الضريبي: ${ltr(settings.taxId)}</p>` : ''}
      </div>
      <div class="r-number"><small>${order.callNumber ? 'رقم النداء' : 'رقم الفاتورة'}</small>${ltr(`#${order.callNumber || number}`)}</div>
      <div class="r-rows">
        ${order.callNumber ? row('رقم الفاتورة', ltr(`#${number}`)) : ''}
        ${row('التاريخ', `${day(order.createdAt)} ${time(order.createdAt)}`)}
        ${row('نوع الطلب', esc(orderTypeLabel(order)), 'wrap')}
        ${row('الكاشير', esc(order.performedBy?.name || '-'), 'wrap')}
        ${order.customerName ? row('العميل', esc(order.customerName), 'wrap') : ''}
      </div>
      <div class="r-rows r-items">
        ${order.items.map((item: any) => `<div><span>${itemName(item, language).replace('<br>', '')}<small>${ltr(`${plain(item.quantity)} × ${money(item.totalItemPrice)}`)}</small></span><span>${ltr(money(item.totalItemPrice * item.quantity))}</span></div>`).join('')}
      </div>
      <div class="r-rows">
        ${row('المجموع', ltr(money(order.subtotal)))}
        ${adjustments(order, settings).map(([label, n]) => row(label, ltr(money(n)))).join('')}
      </div>
      <div class="r-total"><span>الإجمالي</span><span>${amount(order.total, currency)}</span></div>
      <div class="r-rows" style="border-top:0">
        ${row('طريقة الدفع', esc(method))}
        ${row('المستلم', ltr(money(received)))}
        ${row('المتبقي', ltr(money(remaining)))}
        ${Number(order.pointsEarned || 0) > 0 ? row('نقاط مكتسبة', ltr(`+${order.pointsEarned}`)) : ''}
      </div>
      <div class="r-foot">شكراً لزيارتكم</div>`,
  });
}
