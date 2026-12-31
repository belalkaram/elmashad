/** Everything that goes on paper: A4 documents, receipts and kitchen tickets (see utils/printService.ts for the content). */
export const DOCUMENT_CSS = `
.page, .page * { box-sizing: border-box; margin: 0; padding: 0; }
.page { display: flex; flex-direction: column; direction: rtl; text-align: right; background: #FFFFFF; color: #1D2A1F; font-family: Cairo, Tahoma, sans-serif; font-size: 12px; line-height: 1.5; overflow: hidden; }
.page.a4 { padding: 38px; }
.page.a4 > .footer { margin-top: auto; padding-top: 8px; border-top: 1px solid #E2D4B5; display: flex; justify-content: space-between; font-size: 10px; color: #6A6B4B; }
.doc::after { content: ''; display: table; }
.page .doc > :first-child { margin-top: 0; }

.letterhead { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding-bottom: 14px; border-bottom: 3px solid #2F5D3A; }
.brand { display: flex; align-items: center; gap: 14px; }
.logo { width: 64px; height: 64px; border-radius: 14px; object-fit: cover; }
.brand h1 { font-size: 22px; font-weight: 900; line-height: 1.3; color: #2F5D3A; }
.brand p { font-size: 11px; color: #6A6B4B; }
.doc-title { text-align: left; }
.doc-title h2 { font-size: 19px; font-weight: 900; line-height: 1.3; }
.doc-title p { font-size: 12px; font-weight: 700; color: #6A6B4B; }

.facts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px 20px; margin-top: 16px; padding: 14px 16px; border-radius: 12px; background: #F8F2E4; }
.facts span { display: block; font-size: 10px; color: #6A6B4B; }
.facts strong { display: block; font-size: 13px; font-weight: 800; }

.section { margin-top: 18px; font-size: 14px; font-weight: 900; color: #2F5D3A; }
table.data { width: 100%; margin-top: 14px; border-collapse: collapse; }
table.data th { padding: 8px 10px; background: #2F5D3A; color: #FFFFFF; font-size: 11px; font-weight: 800; text-align: right; }
table.data td { padding: 7px 10px; border-bottom: 1px solid #E9E0CA; font-size: 12px; vertical-align: top; overflow-wrap: anywhere; }
table.data tr.alt td { background: #FBF8F0; }
table.data .num { text-align: left; font-variant-numeric: tabular-nums; white-space: nowrap; }
table.data td.num { font-weight: 700; }
table.data small { color: #6A6B4B; font-size: 11px; }
.empty { margin-top: 14px; padding: 24px; border: 1px dashed #D6C69F; border-radius: 12px; text-align: center; color: #6A6B4B; }

.totals { width: 330px; margin: 16px auto 0 0; padding: 12px 16px; border-radius: 12px; background: #F8F2E4; }
.totals div { display: flex; justify-content: space-between; gap: 16px; padding: 3px 0; }
.totals div strong { font-variant-numeric: tabular-nums; }
.totals .grand { margin: 6px 0; padding: 8px 0; border-top: 2px solid #2F5D3A; border-bottom: 1px solid #E2D4B5; font-size: 17px; font-weight: 900; color: #2F5D3A; }
.good { color: #1C7A43; } .bad { color: #B3261E; }

.call { margin-top: 18px; text-align: center; font-size: 17px; font-weight: 900; }
.note { margin-top: 12px; font-size: 11px; color: #6A6B4B; }
.thanks { margin-top: 18px; text-align: center; font-size: 14px; font-weight: 800; }
.signatures { display: flex; justify-content: space-between; gap: 40px; margin-top: 12px; padding-top: 44px; }
.signatures span { flex: 1; padding-top: 6px; border-top: 1px solid #1D2A1F; text-align: center; font-size: 11px; font-weight: 700; }

/* Rolls (58 to 80mm): thermal printers only print black, so weight and lines do the work of colour */
.page.thermal { padding: 13px; color: #000000; font-size: 13px; font-weight: 700; line-height: 1.45; }
.thermal .r-head { padding-bottom: 8px; text-align: center; border-bottom: 2px dashed #000000; }
.thermal .r-head h1 { font-size: 21px; font-weight: 900; line-height: 1.3; }
.thermal .r-head p { font-size: 11px; }
.thermal .r-number { padding: 6px 0; text-align: center; font-size: 19px; font-weight: 900; line-height: 1.4; }
.thermal .r-number small { display: block; font-size: 11px; font-weight: 700; }
.thermal .r-rows { padding: 6px 0; border-top: 1px dashed #000000; }
.thermal .r-rows div { display: flex; justify-content: space-between; gap: 10px; padding: 1px 0; }
.thermal .r-rows div > :first-child { min-width: 0; overflow-wrap: anywhere; }
.thermal .r-rows div > :last-child { flex: none; font-variant-numeric: tabular-nums; }
.thermal .r-rows .wrap > :first-child { flex: none; }
.thermal .r-rows .wrap > :last-child { flex: 0 1 auto; min-width: 0; text-align: left; overflow-wrap: anywhere; }
.thermal .r-items div { padding: 3px 0; font-weight: 800; }
.thermal .r-items small { display: block; font-size: 11px; font-weight: 600; }
.thermal .r-total { display: flex; justify-content: space-between; align-items: baseline; padding: 7px 0; border-top: 2px solid #000000; border-bottom: 2px solid #000000; font-size: 20px; font-weight: 900; }
.thermal .r-foot { padding-top: 9px; text-align: center; font-size: 13px; font-weight: 900; white-space: pre-line; }
.thermal .r-logo { text-align: center; }
.thermal .r-logo .logo { display: inline-block; margin-bottom: 4px; filter: grayscale(1); }
.thermal .r-note { white-space: pre-line; }
.thermal .r-head h1, .thermal .r-head p, .thermal .r-foot, .thermal .r-number { overflow-wrap: anywhere; }

/* Menu QR card */
.qr-card { text-align: center; }
.qr-card h1 { font-size: 24px; font-weight: 900; overflow-wrap: anywhere; }
.qr-card .qr-code { width: 100%; max-width: 440px; margin: 12px auto; }
.qr-card .qr-code svg { display: block; width: 100%; height: auto; }
.qr-card .qr-call { font-size: 18px; font-weight: 900; }
.qr-card .qr-link { font-size: 11px; overflow-wrap: anywhere; }
.a4 .qr-card { padding-top: 80px; }
.a4 .qr-card h1 { font-size: 40px; }
.a4 .qr-card .qr-call { font-size: 28px; }
.a4 .qr-card .qr-link { font-size: 15px; }

/* Kitchen ticket: read from a step away */
.thermal .k-title { text-align: center; font-size: 17px; font-weight: 900; border-bottom: 2px solid #000000; padding-bottom: 4px; }
.thermal .k-number { padding: 6px 0; text-align: center; font-size: 34px; font-weight: 900; line-height: 1.25; overflow-wrap: anywhere; }
.thermal .k-item { display: flex; gap: 10px; padding: 6px 0; border-top: 1px dashed #000000; font-size: 18px; font-weight: 900; line-height: 1.35; }
.thermal .k-item > b { flex: none; min-width: 34px; font-size: 20px; font-weight: 900; }
.thermal .k-item > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.thermal .k-item small { display: block; font-size: 14px; font-weight: 700; }
.thermal .k-item .k-note { margin-top: 2px; padding: 1px 5px; border: 2px solid #000000; }
.thermal .k-count { padding-top: 6px; border-top: 2px solid #000000; text-align: center; font-size: 14px; font-weight: 900; }
`;
