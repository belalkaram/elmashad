// Re-exported from shared core/tableTabs.mjs with strict TypeScript types.
import type { CartItem, Table, TableTabBatch } from '../../types';
import * as core from '../../core/tableTabs.mjs';

export type TabResult<T> = { ok: true; value: T } | { ok: false; error: string };

export const lineKey: (l: CartItem) => string = core.lineKey;
export const mergeLines: (lines: readonly CartItem[]) => CartItem[] = core.mergeLines;
export const linesTotal: (lines: readonly CartItem[]) => number = core.linesTotal;
export const hasTab: (t: Table | undefined | null) => boolean = core.hasTab;
export const tabLines: (t: Table | undefined | null) => CartItem[] = core.tabLines;
export const tabSignature: (t: Table | undefined | null) => string = core.tabSignature;
export const sendToTable = core.sendToTable as (t: Table, lines: readonly CartItem[], now: string, batchId: string) => TabResult<Table>;
export const setBatchStatus: (t: Table, batchId: string, status: TableTabBatch['status']) => Table = core.setBatchStatus;
export const freeTable: (t: Table) => Table = core.freeTable;
export const transferTab = core.transferTab as (from: Table, to: Table) => TabResult<[Table, Table]>;
export const mergeTabs = core.mergeTabs as (target: Table, source: Table) => TabResult<[Table, Table]>;
export const takeLines = core.takeLines as (lines: readonly CartItem[], picks: readonly number[]) => TabResult<CartItem[]>;
export const removeFromTab = core.removeFromTab as (t: Table, paid: readonly CartItem[]) => TabResult<Table>;
export const equalShares: (total: number, n: number) => number[] = core.equalShares;
export const findTableByNumber: (tables: readonly Table[], typed: string | undefined) => Table | undefined = core.findTableByNumber;
export const TAB_ERRORS: Record<string, { ar: string; en: string }> = core.TAB_ERRORS;
