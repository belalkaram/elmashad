export interface DependencyDef {
  target: string;
  kind: 'hard' | 'soft';
  impactAr: string;
  impactEn: string;
}

export interface PageDef {
  id: string;
  path: string;
  group: string;
  labelAr: string;
  labelEn: string;
  icon: string;
  cashier?: boolean;
  adminOnly?: boolean;
  locked?: boolean;
  hidden?: boolean;
  public?: boolean;
  order?: number;
  dependsOn?: DependencyDef[];
}

export interface CapDef {
  id: string;
  pageId: string;
  labelAr: string;
  labelEn: string;
  /** Off until the super admin enables it. */
  optional?: boolean;
}

export interface ModuleDef {
  id: string;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  icon: string;
  core?: boolean;
  optional?: boolean;
  pages: PageDef[];
  caps?: CapDef[];
}

export interface GroupDef {
  id: string;
  labelAr: string;
  labelEn: string;
}

export type StoreStatus = 'active' | 'trial' | 'suspended';

export interface PageCustom {
  labelAr?: string;
  labelEn?: string;
  icon?: string;
  group?: string;
  order?: number;
  cashier?: boolean;
}

export interface GroupCustom {
  labelAr?: string;
  labelEn?: string;
  order?: number;
}

export interface StoreConfig {
  status: StoreStatus;
  statusMessage: string;
  trialEndsAt: string | null;
  overrides: Record<string, boolean>;
  groups: Record<string, GroupCustom>;
  pages: Record<string, PageCustom>;
}

export interface FeatureChange {
  key: string;
  enabled: boolean | null;
}

export interface ImpactItem {
  key: string;
  causeKey: string;
  impactAr: string;
  impactEn: string;
}

export interface ChangeAnalysis {
  ok: boolean;
  blocked: ImpactItem[];
  cascades: ImpactItem[];
  warnings: ImpactItem[];
  overrides: Record<string, boolean>;
  next: Set<string>;
}

export interface ResolvedPage extends PageDef {
  moduleId: string;
  order: number;
  cashier: boolean;
}

export interface ResolvedGroup extends GroupDef {
  order: number;
  builtIn: boolean;
}

export interface NavGroup extends ResolvedGroup {
  items: ResolvedPage[];
}

export interface StoreState {
  open: boolean;
  reason: null | 'suspended' | 'trial_expired';
  message: string;
}

export const GROUPS: GroupDef[];
export const MODULES: ModuleDef[];
export const PAGES: (PageDef & { moduleId: string })[];
export const CAPS: (CapDef & { moduleId: string })[];
export const PRESETS: { id: string; labelAr: string; labelEn: string; modules: string[] | null }[];
export const ICON_NAMES: string[];
export const STORE_STATUSES: StoreStatus[];
export const DEFAULT_CONFIG: Readonly<StoreConfig>;

export function labelOf(key: string, lang?: 'ar' | 'en'): string;
export function effectiveFeatures(config: Partial<StoreConfig> | null | undefined): Set<string>;
export function analyzeChanges(config: Partial<StoreConfig> | null | undefined, changes: FeatureChange[]): ChangeAnalysis;
export function presetChanges(config: Partial<StoreConfig> | null | undefined, presetId: string): FeatureChange[];
export function storeState(config: Partial<StoreConfig> | null | undefined, now?: number): StoreState;
export function resolvePage(config: Partial<StoreConfig> | null | undefined, pageId: string): ResolvedPage | null;
export function resolveGroups(config: Partial<StoreConfig> | null | undefined): ResolvedGroup[];
export function canOpenPage(config: Partial<StoreConfig> | null | undefined, features: Set<string>, pageId: string, role: 'admin' | 'cashier'): boolean;
export function buildNav(config: Partial<StoreConfig> | null | undefined, role: 'admin' | 'cashier'): NavGroup[];
export function sanitizeLayout(input: unknown): Pick<StoreConfig, 'groups' | 'pages'>;
export function isWriteAllowed(features: Set<string>, method: string, path: string, body?: any): boolean;
