// Excel files with the cafe's look: title, coloured header that stays in view, filters, totals and right-to-left sheets.
import { cleanFileName, offerFile } from './files';
import { notify } from '../store/toastStore';
import type { Row } from 'write-excel-file/browser';

export interface ExcelColumn { header: string; width: number; kind?: 'text' | 'number' | 'money' }
export interface SummaryLine { label: string; value: string | number; money?: boolean; grand?: boolean }
export type ExcelValue = string | number | null | undefined;

interface ExcelSheet {
  fileName: string;
  sheet: string;
  columns: ExcelColumn[];
  rows: ExcelValue[][];
  /** Left out when the file has to be read back in: the headers are then the first row. */
  title?: string;
  subtitle?: string;
  summary?: SummaryLine[];
}

const GREEN = '#2F5D3A';
const LINE = '#E2D4B5';
const formatOf = (value: number, money?: boolean) => (money ? '#,##0.00' : Number.isInteger(value) ? '#,##0' : '#,##0.###');

export async function exportExcel({ fileName, sheet, columns, rows, title, subtitle, summary = [] }: ExcelSheet): Promise<void> {
  if (rows.length === 0) {
    notify.warning('مفيش بيانات في الفترة دي عشان تتصدّر');
    return;
  }
  try {
    const { default: writeExcelFile } = await import('write-excel-file/browser');
    const band = (value: string, style: object) => [{ value, columnSpan: columns.length, align: 'right' as const, alignVertical: 'center' as const, ...style }, ...columns.slice(1).map(() => null)];
    const top = title ? [
      band(title, { fontWeight: 'bold', fontSize: 16, textColor: GREEN, height: 32 }),
      band(subtitle || '', { fontSize: 11, textColor: '#6A6B4B', height: 20 }),
    ] : [];
    const header = columns.map(c => ({
      value: c.header, fontWeight: 'bold' as const, textColor: '#FFFFFF', backgroundColor: GREEN, height: 26,
      align: 'center' as const, alignVertical: 'center' as const,
    }));
    const body = rows.map((row, r) => row.map((value, i) => {
      const kind = columns[i].kind ?? 'text';
      const style = {
        borderColor: LINE, borderStyle: 'thin' as const, alignVertical: 'center' as const, height: 20,
        ...(r % 2 ? { backgroundColor: '#FBF8F0' } : {}),
      };
      if (kind !== 'text' && typeof value === 'number' && Number.isFinite(value)) {
        return { value, type: Number, format: formatOf(value, kind === 'money'), align: 'center' as const, ...style };
      }
      return { value: String(value ?? ''), type: String, align: 'right' as const, wrap: columns[i].width >= 40, ...style };
    }));
    const totals = summary.map(s => [
      { value: s.label, fontWeight: 'bold' as const, textColor: GREEN, align: 'right' as const },
      typeof s.value === 'number'
        ? { value: s.value, type: Number, format: formatOf(s.value, s.money), fontWeight: 'bold' as const, align: 'center' as const }
        : { value: s.value, fontWeight: 'bold' as const, align: 'center' as const },
    ]);
    const headerRow = top.length + 1;
    const blob = await writeExcelFile([...top, header, ...body, ...(totals.length ? [[], ...totals] : [])] as Row[], {
      sheet, columns: columns.map(c => ({ width: c.width })), rightToLeft: true,
      orientation: columns.reduce((sum, c) => sum + c.width, 0) > 75 ? 'landscape' : undefined, stickyRowsCount: headerRow, showGridLines: false,
      autoFilter: { from: { row: headerRow, column: 1 }, to: { row: headerRow + rows.length, column: columns.length } },
    }).toBlob();
    offerFile(blob, `${cleanFileName(fileName)}.xlsx`, `${rows.length} صف`);
  } catch (err) {
    console.error('Excel export failed:', err);
    notify.error('تعذر تجهيز ملف الإكسيل. جرّب تاني.');
  }
}
