/**
 * Shared shift-close submission flow for Layout.tsx (B1-R3-3).
 * Prevents submitting empty/invalid balances, guards against double-submit,
 * and catches server errors without closing the modal or logging out.
 */
export async function executeShiftClose({
  rawBalance,
  isSubmitting,
  setIsSubmitting,
  closeShift,
  onEmptyError,
  onError,
  onSuccess,
  onLogout,
  ar = true,
}) {
  if (isSubmitting) return false;
  const trimmed = String(rawBalance ?? '').trim();
  if (trimmed === '') {
    onEmptyError?.(ar ? 'أدخل الرصيد الفعلي في الدرج أولاً' : 'Enter the actual drawer balance first');
    return false;
  }
  const numericBalance = Number(trimmed);
  if (!Number.isFinite(numericBalance) || numericBalance < 0) {
    onEmptyError?.(ar ? 'أدخل قيمة صالحة للعهدة الفعلية' : 'Enter a valid actual drawer balance');
    return false;
  }

  setIsSubmitting?.(true);
  try {
    const summary = await closeShift(numericBalance);
    onSuccess?.(summary);
    if (!summary) {
      onLogout?.();
    }
    return true;
  } catch (err) {
    const msg = err?.message || (ar ? 'تعذر إغلاق الوردية' : 'Failed to close shift');
    onError?.(msg);
    return false;
  } finally {
    setIsSubmitting?.(false);
  }
}
