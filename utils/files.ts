// Saving files on the device, the way each platform does it best.
import { isIOS, isMobile } from '../services/pwa';
import { useDocumentStore } from '../store/documentStore';
import { notify } from '../store/toastStore';

/** Names people can read in their downloads, without the characters file systems refuse. */
export const cleanFileName = (name: string) => name.replace(/[\\/:*?"<>|#\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[-. ]+|[-. ]+$/g, '') || 'file';

export const canShareFile = (file: File) => {
  try { return Boolean(navigator.canShare?.({ files: [file] })); } catch { return false; }
};

/** Resolves to false when sharing is not possible; closing the share sheet counts as done. */
export async function shareFile(file: File): Promise<boolean> {
  try {
    await navigator.share({ files: [file], title: file.name });
    return true;
  } catch (err) {
    return (err as Error)?.name === 'AbortError';
  }
}

/** Call from a tap: iPhones only open their save sheet in answer to one. */
export async function saveFile(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  // An installed iPhone app opens a downloaded file over itself; its share sheet has "Save to Files".
  if (isIOS() && canShareFile(file) && await shareFile(file)) return;
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Hands a finished file to the user: computers download it, phones show a card with save and share. */
export function offerFile(blob: Blob, name: string, note?: string) {
  if (isMobile()) {
    useDocumentStore.setState({ file: { name, blob, note } });
    return;
  }
  void saveFile(blob, name);
  notify.success(`تم تحميل: ${name}`);
}
