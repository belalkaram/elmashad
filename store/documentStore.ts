import { create } from 'zustand';

export interface DocumentSource {
  title: string;
  /** Without the extension. */
  fileName: string;
  paper: 'a4' | 'thermal';
  /** Blocks from utils/printService.ts, one after another. */
  html: string;
}

export interface ReadyFile { name: string; blob: Blob; note?: string }

interface DocumentState {
  /** The PDF on screen (components/DocumentViewer.tsx). */
  document: DocumentSource | null;
  /** A finished download waiting for the user to save or share it (phones). */
  file: ReadyFile | null;
  close: () => void;
}

export const useDocumentStore = create<DocumentState>(set => ({
  document: null,
  file: null,
  close: () => set({ document: null, file: null }),
}));

export const openDocument = (document: DocumentSource) => useDocumentStore.setState({ document });
