import { create } from 'zustand';

export interface DocumentSource {
  title: string;
  /** Without the extension. */
  fileName: string;
  paper: 'a4' | 'thermal';
  /** Blocks from utils/printService.ts, one after another. */
  html: string;
  /** Receipt rolls only: the roll the owner's printer takes (core/printing.mjs). 80mm when left out. */
  roll?: { widthMm: number; marginMm: number; textScale: number };
  copies?: number;
  /** Open the print window as soon as the pages are ready. */
  autoPrint?: boolean;
  /** Printed in the same job, on pages of its own: the kitchen ticket after the customer's receipt. */
  then?: DocumentSource;
}

export interface ReadyFile { name: string; blob: Blob; note?: string }

interface DocumentState {
  /** The PDF on screen (components/DocumentViewer.tsx). */
  document: DocumentSource | null;
  /** A finished download waiting for the user to save or share it (phones). */
  file: ReadyFile | null;
  /** Documents waiting behind the one on screen: a kitchen ticket after its receipt. */
  queue: DocumentSource[];
  close: () => void;
}

export const useDocumentStore = create<DocumentState>(set => ({
  document: null,
  file: null,
  queue: [],
  close: () => set(({ queue }) => ({ document: queue[0] ?? null, queue: queue.slice(1), file: null })),
}));

export const openDocument = (document: DocumentSource) => useDocumentStore.setState(state => (
  state.document ? { queue: [...state.queue, document] } : { document }
));
