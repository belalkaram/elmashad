import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileJson, FileSpreadsheet, FileText, Loader2, Minus, Plus, Printer, RotateCw, Share2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useDocumentStore, type DocumentSource, type ReadyFile } from '../store/documentStore';
import { notify } from '../store/toastStore';
import { canShareFile, cleanFileName, saveFile, shareFile } from '../utils/files';
import { clampCopies, MAX_COPIES } from '../core/printing.mjs';
import type { RenderedPage } from '../utils/documentRender';
import './documentViewer.css';

/** The phone's back button closes what is open instead of leaving the screen under it. */
const useBackToClose = (onClose: () => void) => {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const push = () => { if (!window.history.state?.overlay) window.history.pushState({ ...window.history.state, overlay: true }, ''); };
    push();
    // Another document may be waiting: then the screen stays covered and back closes that one next.
    const onBack = () => { close.current(); if (useDocumentStore.getState().document) push(); };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);
  return useCallback(() => {
    close.current();
    if (!useDocumentStore.getState().document && window.history.state?.overlay) window.history.back();
  }, []);
};

/** Screens under it must not react to keys pressed here (the sales screen has shortcuts for paying). */
const useDialog = (ref: React.RefObject<HTMLDivElement | null>, onClose: () => void) => {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const box = ref.current;
      if (!box) return;
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close.current(); }
      if (e.key !== 'Tab') return;
      const stops = [...box.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]')];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
      e.preventDefault();
      stops[next]?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); before?.focus?.(); };
  }, [ref]);
};

const PdfViewer: React.FC<{ source: DocumentSource; onClose: () => void }> = ({ source, onClose }) => {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const box = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<RenderedPage[]>([]);
  const [pdf, setPdf] = useState<File | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [copies, setCopies] = useState(() => clampCopies(source.copies));
  const printed = useRef<DocumentSource | null>(null);
  useDialog(box, onClose);

  useEffect(() => {
    const abort = new AbortController();
    let shown: RenderedPage[] = [];
    setPages([]); setPdf(null); setFailed(false);
    (async () => {
      try {
        const { renderDocument } = await import('../utils/documentRender');
        const result = await renderDocument(source, next => {
          if (abort.signal.aborted) return;
          shown = next;
          setPages(next);
        }, abort.signal);
        if (abort.signal.aborted) { result.pages.forEach(p => URL.revokeObjectURL(p.url)); return; }
        setPdf(new File([result.pdf], `${cleanFileName(source.fileName)}.pdf`, { type: 'application/pdf' }));
      } catch (err) {
        if (abort.signal.aborted) return;
        console.error('PDF failed:', err);
        setPages([]);
        setFailed(true);
      }
    })();
    return () => { abort.abort(); shown.forEach(p => URL.revokeObjectURL(p.url)); };
  }, [source, attempt]);

  // While a document is open, printing the window prints the document alone.
  useEffect(() => {
    document.body.classList.add('has-document');
    return () => document.body.classList.remove('has-document');
  }, []);

  const shareable = useMemo(() => Boolean(pdf && canShareFile(pdf)), [pdf]);
  const print = useCallback(() => {
    try { window.print(); } catch { notify.error(ar ? 'الجهاز ده مش بيدعم الطباعة من هنا. استخدم «مشاركة».' : 'Printing is not supported here. Use Share.'); }
  }, [ar]);

  // Once per document, after the pictures that will reach the paper have loaded.
  useEffect(() => {
    if (!source.autoPrint || !pdf || printed.current === source) return;
    const timer = window.setInterval(() => {
      const images = [...document.querySelectorAll<HTMLImageElement>('#print-pages img')];
      if (!images.length || !images.every(img => img.complete)) return;
      window.clearInterval(timer);
      printed.current = source;
      print();
    }, 100);
    return () => window.clearInterval(timer);
  }, [source, pdf, print]);
  const share = async () => {
    if (pdf && !await shareFile(pdf)) notify.error(ar ? 'تعذرت المشاركة. استخدم «تحميل».' : 'Could not share. Use Download.');
  };

  const thermal = source.paper === 'thermal';
  const joined = Boolean(source.then);
  // What reaches the printer, in order. A job of one document repeats it as chosen here; a joined job
  // repeats each of its documents as the owner set it: receipt copies, then kitchen copies.
  const sheets = useMemo(() => {
    const parts = [...new Set(pages.map(p => p.part))].map(part => pages.filter(p => p.part === part));
    return parts.flatMap(part => Array.from({ length: joined ? part[0].copies : copies }, () => part).flat());
  }, [pages, joined, copies]);
  const total = pages.length;
  return (
    <>
      <div ref={box} className="dv" role="dialog" aria-modal="true" aria-label={source.title} tabIndex={-1} dir={ar ? 'rtl' : 'ltr'}>
        <header className="dv-bar">
          <button type="button" className="dv-icon" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'}><X size={22} /></button>
          <div className="dv-title">
            <h2 dir="auto">{source.title}</h2>
            <p>{pdf ? `PDF · ${ar ? (total === 1 ? 'صفحة واحدة' : `${total} صفحات`) : `${total} page${total === 1 ? '' : 's'}`}` : failed ? '' : (ar ? 'جاري التجهيز…' : 'Preparing…')}</p>
          </div>
          <button type="button" className="dv-icon" disabled={!total} onClick={() => setZoomed(z => !z)} aria-pressed={zoomed} aria-label={ar ? 'تكبير' : 'Zoom'}>
            {zoomed ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
          </button>
        </header>

        <div className={`dv-pages ${thermal ? 'is-thermal' : ''} ${zoomed ? 'is-zoomed' : ''}`} tabIndex={0} aria-busy={!pdf && !failed}>
          {failed ? (
            <div className="dv-state">
              <p>{ar ? 'تعذر تجهيز ملف الـ PDF' : 'Could not prepare the PDF'}</p>
              <button type="button" className="dv-retry" onClick={() => setAttempt(a => a + 1)}><RotateCw size={18} /> {ar ? 'جرّب تاني' : 'Try again'}</button>
            </div>
          ) : total === 0 ? (
            <div className="dv-state"><Loader2 size={32} className="animate-spin" /></div>
          ) : pages.map((p, i) => (
            <img key={p.url} src={p.url} width={p.width} height={p.height} alt={ar ? `صفحة ${i + 1}` : `Page ${i + 1}`} />
          ))}
        </div>

        {joined ? (
          <div className="dv-copies">{ar ? `هيطلع ${sheets.length} ورقة: العميل وبعده المطبخ` : `${sheets.length} sheets: customer, then kitchen`}</div>
        ) : (
          <div className="dv-copies">
            <span>{ar ? 'عدد النسخ' : 'Copies'}</span>
            <button type="button" className="dv-icon" disabled={copies <= 1} onClick={() => setCopies(c => c - 1)} aria-label={ar ? 'نسخة أقل' : 'Fewer copies'}><Minus size={18} /></button>
            <output aria-live="polite">{copies}</output>
            <button type="button" className="dv-icon" disabled={copies >= MAX_COPIES} onClick={() => setCopies(c => c + 1)} aria-label={ar ? 'نسخة زيادة' : 'More copies'}><Plus size={18} /></button>
          </div>
        )}

        <footer className="dv-actions">
          <button type="button" className="is-main" disabled={!pdf} onClick={print}><Printer size={20} /> {ar ? 'طباعة' : 'Print'}</button>
          <button type="button" disabled={!pdf} onClick={() => pdf && void saveFile(pdf, pdf.name)}><Download size={20} /> {ar ? 'تحميل' : 'Download'}</button>
          {shareable && <button type="button" onClick={() => void share()}><Share2 size={20} /> {ar ? 'مشاركة' : 'Share'}</button>}
        </footer>
      </div>

      {createPortal(
        <div id="print-pages" aria-hidden="true">
          {/* Each roll page is as long as what is on it, so each gets a named page size of its own. */}
          <style>{`@media print { @page { size: ${sheets[0]?.rollMm ? `${sheets[0].rollMm}mm ${lengthMm(sheets[0])}mm` : 'A4'}; margin: 0; }
            ${sheets.map((p, i) => (p.rollMm ? `@page sheet${i} { size: ${p.rollMm}mm ${lengthMm(p)}mm; margin: 0; } #print-pages img[data-sheet="${i}"] { page: sheet${i}; }` : '')).join(' ')} }`}</style>
          {sheets.map((p, i) => <img key={i} data-sheet={i} src={p.url} alt="" />)}
        </div>, document.body)}
    </>
  );
};

/** The page is the roll's width; its length follows the picture. */
const lengthMm = (p: RenderedPage) => Math.ceil(p.height / p.width * p.rollMm!) + 1;

const fileIcon = (name: string) => (/\.xlsx$/.test(name) ? FileSpreadsheet : /\.json$/.test(name) ? FileJson : FileText);
const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** A finished file on a phone: saving and sharing both need a tap of their own. */
const FileCard: React.FC<{ file: ReadyFile; onClose: () => void }> = ({ file, onClose }) => {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const box = useRef<HTMLDivElement>(null);
  const asFile = useMemo(() => new File([file.blob], file.name, { type: file.blob.type }), [file]);
  const Icon = fileIcon(file.name);
  useDialog(box, onClose);
  return (
    <div className="dv-shade" onClick={onClose}>
      <div ref={box} className="dv-card" role="dialog" aria-modal="true" aria-label={ar ? 'الملف جاهز' : 'Your file is ready'} tabIndex={-1} dir={ar ? 'rtl' : 'ltr'} onClick={e => e.stopPropagation()}>
        <div className="dv-file">
          <span className="dv-file-icon"><Icon size={28} /></span>
          <div>
            <h2>{ar ? 'الملف جاهز' : 'Your file is ready'}</h2>
            <p className="dv-file-name" dir="auto">{file.name.replace(/\.\w+$/, '')}</p>
            <p>{[/\.xlsx$/.test(file.name) ? 'Excel' : 'JSON', fileSize(file.blob.size), file.note].filter(Boolean).map((part, i) => <React.Fragment key={part}>{i > 0 && ' · '}<bdi>{part}</bdi></React.Fragment>)}</p>
          </div>
        </div>
        <div className="dv-actions">
          <button type="button" className="is-main" onClick={() => { void saveFile(file.blob, file.name).then(onClose); }}><Download size={20} /> {ar ? 'حفظ على الجهاز' : 'Save'}</button>
          {canShareFile(asFile) && <button type="button" onClick={() => { void shareFile(asFile).then(ok => { if (ok) onClose(); }); }}><Share2 size={20} /> {ar ? 'مشاركة' : 'Share'}</button>}
          <button type="button" onClick={onClose}>{ar ? 'إغلاق' : 'Close'}</button>
        </div>
      </div>
    </div>
  );
};

/** A key of its own for each document: copies, zoom and auto printing start again for the next in line. */
const keys = new WeakMap<DocumentSource, number>();
let lastKey = 0;
const keyOf = (source: DocumentSource) => keys.get(source) ?? (keys.set(source, ++lastKey), lastKey);

const Overlay: React.FC = () => {
  const { document: source, file, close } = useDocumentStore();
  const onClose = useBackToClose(close);
  if (source) return <PdfViewer key={keyOf(source)} source={source} onClose={onClose} />;
  return file && <FileCard file={file} onClose={onClose} />;
};

/** Mounted once in App.tsx. */
export const DocumentViewer: React.FC = () => {
  const open = useDocumentStore(s => Boolean(s.document || s.file));
  return open ? <Overlay /> : null;
};
