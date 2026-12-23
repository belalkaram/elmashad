export interface PdfPage { jpeg: Uint8Array; pxWidth: number; pxHeight: number; width: number; height: number }
export function imagesToPdf(pages: PdfPage[], title?: string): Uint8Array<ArrayBuffer>;
export function paginate(items: { height: number; head?: number; keepWithNext?: boolean }[], pageHeight: number): number[][];
