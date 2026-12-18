
import { create } from 'zustand';

export interface ConfirmOptions {
  title?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface ConfirmRequest extends ConfirmOptions {
  id: string;
  message: string;
  resolve: (value: boolean) => void;
}

interface ConfirmState {
  request: ConfirmRequest | null;
  respond: (value: boolean) => void;
}

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  request: null,
  respond: (value) => {
    const current = get().request;
    if (!current) return;
    current.resolve(value);
    set({ request: null });
  },
}));

/**
 * Promise-based replacement for window.confirm. Resolves true when the user confirms.
 * If another confirm is already open, the previous one is resolved as cancelled.
 */
export const confirmAsync = (message: string, options: ConfirmOptions = {}): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    const previous = useConfirmStore.getState().request;
    if (previous) previous.resolve(false);
    useConfirmStore.setState({
      request: {
        ...options,
        id: Math.random().toString(36).substring(2, 9),
        message,
        resolve,
      },
    });
  });
