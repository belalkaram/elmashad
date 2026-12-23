// A PDF whose pages are pictures, and the arithmetic that spreads a document over pages.

const encoder = new TextEncoder();
const hexText = text => `<FEFF${[...String(text)].flatMap(c => [...Array(c.length).keys()].map(i => c.charCodeAt(i).toString(16).padStart(4, '0'))).join('')}>`;

/**
 * Pages are JPEGs, which a PDF stores as they are. Arabic text is drawn by the browser before it gets here,
 * so its letters are joined and ordered exactly as on screen.
 * @param {{ jpeg: Uint8Array, pxWidth: number, pxHeight: number, width: number, height: number }[]} pages sizes in points
 */
export function imagesToPdf(pages, title = '') {
  const parts = [];
  const offsets = [];
  let size = 0;
  const push = data => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    parts.push(bytes);
    size += bytes.length;
  };
  const object = (id, ...body) => {
    offsets[id] = size;
    push(`${id} 0 obj\n`);
    body.forEach(push);
    push('\nendobj\n');
  };

  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // marks the file as binary
  const first = 4;
  object(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 3} 0 R`).join(' ')}] >>`);
  object(3, `<< /Title ${hexText(title)} /Producer (Terrea POS) >>`);
  pages.forEach((p, i) => {
    const id = first + i * 3;
    const w = p.width.toFixed(2);
    const h = p.height.toFixed(2);
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Page Do Q`;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Page ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    object(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    object(id + 2,
      `<< /Type /XObject /Subtype /Image /Width ${p.pxWidth} /Height ${p.pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      p.jpeg, '\nendstream');
  });

  const xref = size;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const file = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { file.set(p, at); at += p.length; }
  return file;
}

/**
 * Splits a document into pages without cutting any item in two.
 * @param {{ height: number, head?: number, keepWithNext?: boolean }[]} items top to bottom; `head` is the height of the
 *   table header that has to be repeated when a page starts with this item
 * @returns {number[][]} the item indexes on each page
 */
export function paginate(items, pageHeight) {
  const pages = [];
  let page = [];
  let used = 0;
  items.forEach((item, i) => {
    const next = item.keepWithNext && items[i + 1] ? items[i + 1].height : 0;
    if (page.length && used + item.height + next > pageHeight + 0.5) {
      pages.push(page);
      page = [];
      used = item.head ?? 0;
    }
    page.push(i);
    used += item.height;
  });
  if (page.length || !pages.length) pages.push(page);
  return pages;
}
