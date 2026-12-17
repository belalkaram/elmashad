export interface ExecuteShiftCloseOptions<TSummary = unknown> {
  rawBalance: string;
  isSubmitting: boolean;
  setIsSubmitting?: (v: boolean) => void;
  closeShift: (actualBalance: number) => Promise<TSummary | null>;
  onEmptyError?: (msg: string) => void;
  onError?: (msg: string) => void;
  onSuccess?: (summary: TSummary | null) => void;
  onLogout?: () => void;
  ar?: boolean;
}

export function executeShiftClose<TSummary = unknown>(
  options: ExecuteShiftCloseOptions<TSummary>
): Promise<boolean>;
