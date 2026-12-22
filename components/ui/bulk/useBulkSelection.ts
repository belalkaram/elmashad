
import { useCallback, useMemo, useState } from 'react';

/**
 * Row selection for list pages. Keeps only ids that still exist in `items`,
 * so deleted rows drop out of the selection automatically.
 */
export const useBulkSelection = <T extends { id: string }>(items: T[]) => {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());

  const visibleIds = useMemo(() => items.map((i) => i.id), [items]);

  const selectedIds = useMemo(
    () => visibleIds.filter((id) => picked.has(id)),
    [visibleIds, picked]
  );

  const allSelected = visibleIds.length > 0 && selectedIds.length === visibleIds.length;

  const isSelected = useCallback((id: string) => picked.has(id), [picked]);

  const toggle = useCallback((id: string) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setPicked(allSelected ? new Set() : new Set(visibleIds));
  }, [allSelected, visibleIds]);

  const clear = useCallback(() => setPicked(new Set()), []);

  return {
    selectedIds,
    selectedCount: selectedIds.length,
    allSelected,
    isSelected,
    toggle,
    toggleAll,
    clear,
  };
};
