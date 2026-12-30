// Turns a document's HTML into page pictures and a PDF. Loaded only when a document is opened.
import cairoArabic from '@fontsource-variable/cairo/files/cairo-arabic-wght-normal.woff2?url';
import cairoLatin from '@fontsource-variable/cairo/files/cairo-latin-wght-normal.woff2?url';
import { imagesToPdf, paginate } from '../core/pdf.mjs';
import { rollPage } from '../core/printing.mjs';
import type { DocumentSource } from '../store/documentStore';
import { DOCUMENT_CSS } from './documentStyles';

export interface RenderedPage {
  url: string;
  width: number;
  height: number;
  /** Which document of the job it belongs to, and that document's copies and roll. */
  part: number;
  copies: number;
  rollMm?: number;
}
export interface RenderedDocument { pages: RenderedPage[]; pdf: Blob }

/** CSS pixels at 96 per inch. A receipt is one page, as long as it needs to be, on the roll it was made for. */
const PAPER = {
  a4: { width: 794, height: 1122, padding: 38, footer: 30 },
  thermal: { width: 302, height: Infinity, padding: 13, footer: 0 },
};
const paperOf = (source: DocumentSource) => (source.paper === 'thermal' && source.roll
  ? { ...PAPER.thermal, ...rollPage(source.roll) }
  : PAPER[source.paper]);
const fontCss = (arabic: string, latin: string) => `
@font-face { font-family: Cairo; font-weight: 200 1000; src: url(${arabic}) format('woff2'); unicode-range: U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC; }
@font-face { font-family: Cairo; font-weight: 200 1000; src: url(${latin}) format('woff2'); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }`;

/** Pictures and fonts have to travel inside the page: nothing is fetched while it is drawn. */
const embed = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const blob = await res.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};
let css: Promise<string> | null = null;
const loadCss = () => (css ??= Promise.all([embed(cairoArabic), embed(cairoLatin)])
  .then(([arabic, latin]) => fontCss(arabic, latin) + DOCUMENT_CSS)
  .catch(err => { css = null; throw err; }));
let logo: Promise<string> | null = null;
const loadLogo = () => (logo ??= embed('/terrea-logo.jpg').catch(() => { logo = null; return ''; }));

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
/** Nothing here should take long; an error, with its "try again" button, beats an endless spinner. */
const within = <T,>(work: Promise<T>, what: string) => Promise.race([
  work,
  wait(10_000).then((): never => { throw new Error(`${what} took too long`); }),
]);

/**
 * The browser draws the page itself: HTML inside an SVG picture, which can run no script and load nothing.
 * Such a picture reports itself ready before its fonts and images are, with their places left blank. So a strip
 * below the page holds a sample of each, and the page is drawn once all of them show.
 */
const PROBE = 24;
async function drawPage(page: HTMLElement, width: number, height: number, scale: number, css: string, logoUrl: string) {
  const markup = new XMLSerializer().serializeToString(page).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const samples = ['م', 'M', ...(logoUrl && page.querySelector('img') ? [`<img alt="" src="${logoUrl}" style="width:${PROBE}px;height:${PROBE}px" />`] : [])];
  const strip = samples.map((s, i) => `<div style="position:absolute;top:${height}px;left:${i * PROBE}px;width:${PROBE}px;height:${PROBE}px;overflow:hidden;font:900 16px/${PROBE}px Cairo;color:#000">${s}</div>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height + PROBE}"><foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative"><style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${markup}${strip}</div></foreignObject></svg>`;
  const img = new Image();
  // Not img.decode() or canvas.toBlob(): browsers put those off while the page is busy or in the background.
  const loaded = new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('page did not load')); });
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await within(loaded, 'page');

  const probe = document.createElement('canvas');
  probe.width = samples.length * PROBE;
  probe.height = PROBE;
  const look = probe.getContext('2d', { willReadFrequently: true })!;
  const allShow = () => {
    look.fillStyle = '#FFFFFF';
    look.fillRect(0, 0, probe.width, PROBE);
    look.drawImage(img, 0, height, probe.width, PROBE, 0, 0, probe.width, PROBE);
    return samples.every((_, i) => look.getImageData(i * PROBE, 0, PROBE, PROBE).data.some(v => v < 200));
  };
  for (const start = performance.now(); !allShow(); await wait(40)) {
    if (performance.now() - start > 8000) throw new Error('fonts did not load');
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, width, height, 0, 0, canvas.width, canvas.height);
  const jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1] ?? ''), c => c.charCodeAt(0));
  const size = { pxWidth: canvas.width, pxHeight: canvas.height };
  canvas.width = canvas.height = 0; // phones keep little memory for canvases
  if (!jpeg.length) throw new Error('drawing failed');
  return { jpeg, ...size };
}

type PdfPage = Parameters<typeof imagesToPdf>[0][number];

/** Draws the document and whatever is printed with it: one picture per page, one PDF of them all. */
export async function renderDocument(source: DocumentSource, onPage: (pages: RenderedPage[]) => void, signal: AbortSignal): Promise<RenderedDocument> {
  const pages: RenderedPage[] = [];
  const files: PdfPage[] = [];
  try {
    for (let next: DocumentSource | undefined = source, part = 0; next; next = next.then, part++) {
      await renderPart(next, part, pages, files, onPage, signal);
    }
    return { pages, pdf: new Blob([imagesToPdf(files, source.title)], { type: 'application/pdf' }) };
  } catch (err) {
    pages.forEach(p => URL.revokeObjectURL(p.url));
    throw err;
  }
}

async function renderPart(source: DocumentSource, part: number, pages: RenderedPage[], files: PdfPage[], onPage: (pages: RenderedPage[]) => void, signal: AbortSignal) {
  const paper = paperOf(source);
  const inner = paper.width - paper.padding * 2;
  const [css, logoUrl] = await within(Promise.all([loadCss(), source.paper === 'a4' || source.html.includes('class="logo"') ? loadLogo() : '']), 'fonts');

  // Laid out in a frame of its own: the app's styles stay out, and without allow-scripts nothing in it can run.
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${paper.width}px;height:1200px;border:0;visibility:hidden`;
  const loaded = new Promise(resolve => { frame.onload = resolve; });
  frame.srcdoc = `<!DOCTYPE html><html><head><style>${css}</style></head><body style="margin:0"><div class="page ${source.paper}" style="width:${paper.width}px;padding:${paper.padding}px"><div class="doc" style="width:${inner}px">${source.html}</div></div></body></html>`;
  document.body.appendChild(frame);
  try {
    await within(loaded, 'layout');
    const doc = frame.contentDocument!;
    await within(Promise.all([400, 700, 900].map(w => doc.fonts.load(`${w} 12px Cairo`, 'أ1A'))), 'fonts');
    const flow = doc.querySelector<HTMLElement>('.doc')!;
    for (const img of flow.querySelectorAll<HTMLImageElement>('img.logo')) {
      if (logoUrl) img.src = logoUrl; else img.remove(); // its size comes from the styles
    }

    // What may not be cut in two: every block, and every row of the tables.
    const items: { el: HTMLElement; table?: HTMLTableElement; top: number; head?: number }[] = [];
    for (const el of Array.from(flow.children) as HTMLElement[]) {
      if (el.tagName === 'TABLE') {
        const table = el as HTMLTableElement;
        // Keep the columns the same width on every page.
        const cells = Array.from(table.tHead!.rows[0].cells);
        const widths = cells.map(c => c.getBoundingClientRect().width);
        cells.forEach((c, i) => { c.style.width = `${widths[i]}px`; });
        table.style.tableLayout = 'fixed';
        const head = table.tHead!.getBoundingClientRect().height;
        const rows = Array.from(table.tBodies[0].rows);
        rows.forEach((row, i) => {
          if (i % 2) row.classList.add('alt');
          items.push({ el: row, table, top: i ? row.getBoundingClientRect().top : table.getBoundingClientRect().top, head });
        });
      } else items.push({ el, top: el.getBoundingClientRect().top });
    }
    const bottom = flow.getBoundingClientRect().bottom;
    const measured = items.map((item, i) => ({
      height: (items[i + 1]?.top ?? bottom) - item.top,
      head: item.head,
      keepWithNext: item.el.classList.contains('keep'),
    }));
    const layout = paginate(measured, paper.height - paper.padding * 2 - paper.footer);

    const total = measured.reduce((sum, m) => sum + m.height, 0);
    // Phones refuse canvases taller than 16384 pixels.
    const scale = source.paper === 'thermal' ? Math.min(3, 16000 / (total + 30)) : layout.length > 8 ? 2 : 2.5;
    // PDF points per CSS pixel. A roll page is printed across the whole roll, whatever width it was laid out at.
    const points = source.paper === 'thermal' && source.roll ? (source.roll.widthMm * 72 / 25.4) / paper.width : 0.75;
    for (const [n, indexes] of layout.entries()) {
      if (signal.aborted) throw new DOMException('closed', 'AbortError');
      const page = doc.createElement('div');
      page.className = `page ${source.paper}`;
      const body = doc.createElement('div');
      body.className = 'doc';
      page.appendChild(body);
      let table: HTMLTableElement | undefined;
      let rows: HTMLElement | null = null;
      for (const i of indexes) {
        const item = items[i];
        if (!item.table) { body.appendChild(item.el.cloneNode(true)); table = undefined; continue; }
        if (item.table !== table) {
          table = item.table;
          const copy = table.cloneNode(false) as HTMLTableElement;
          copy.appendChild(table.tHead!.cloneNode(true));
          rows = copy.appendChild(doc.createElement('tbody'));
          body.appendChild(copy);
        }
        rows!.appendChild(item.el.cloneNode(true));
      }
      const height = Number.isFinite(paper.height)
        ? paper.height
        : Math.ceil(total) + paper.padding * 2;
      page.style.cssText = `width:${paper.width}px;height:${height}px;padding:${paper.padding}px`;
      if (paper.footer) {
        const footer = doc.createElement('div');
        footer.className = 'footer';
        footer.innerHTML = `<span>Terrèa POS</span><span>صفحة ${n + 1} من ${layout.length}</span>`;
        page.appendChild(footer);
      }
      const drawn = await drawPage(page, paper.width, height, scale, css, logoUrl);
      files.push({ ...drawn, width: paper.width * points, height: height * points });
      pages.push({
        url: URL.createObjectURL(new Blob([drawn.jpeg], { type: 'image/jpeg' })), width: paper.width, height,
        part, copies: source.copies ?? 1, rollMm: source.paper === 'thermal' ? source.roll?.widthMm ?? 80 : undefined,
      });
      onPage([...pages]);
    }

  } finally {
    frame.remove();
  }
}
