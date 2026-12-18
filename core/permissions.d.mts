import type { NavGroup, StoreConfig } from './modules.mjs';

export type PermissionAction =
  | 'view' | 'create' | 'update' | 'delete' | 'void' | 'discount' | 'approve' | 'manage' | 'export' | 'print';

export type PermissionScope = 'own' | 'all';
export type FieldAccess = 'hidden' | 'read' | 'write';

export interface RoleGrant {
  resource: string;
  action: PermissionAction;
  scope?: PermissionScope;
}

export interface RoleFieldRule {
  resource: string;
  field: string;
  access: FieldAccess;
}

export interface RoleDefinition {
  slug: string;
  nameAr: string;
  nameEn: string;
  isSystem?: boolean;
  superuser?: boolean;
  isCustomized?: boolean;
  usersCount?: number;
  homePath?: string;
  grants: RoleGrant[];
  fieldRules: RoleFieldRule[];
}

export interface PermissionSet {
  superuser: boolean;
  grants: Record<string, PermissionScope>;
  fields: Record<string, FieldAccess>;
}

export interface CatalogField {
  name: string;
  labelAr: string;
  labelEn: string;
}

export interface CatalogResource {
  id: string;
  labelAr: string;
  labelEn: string;
  groupAr: string;
  groupEn: string;
  actions: PermissionAction[];
  pages: string[];
  scoped: boolean;
  fields: CatalogField[];
}

export declare const ACTIONS: PermissionAction[];
export declare const ACTION_LABELS: Record<string, { ar: string; en: string }>;
export declare const SCOPE_LABELS: Record<PermissionScope, { ar: string; en: string }>;
export declare const FIELD_ACCESS_LABELS: Record<FieldAccess, { ar: string; en: string }>;
export declare const PERMISSION_CATALOG: CatalogResource[];
export declare const SYSTEM_ROLES: Record<string, RoleDefinition>;
export declare const EMPTY_PERMISSIONS: PermissionSet;
export declare const ACTION_CAPS: Record<string, string[]>;
export declare function filterCatalogForFeatures(catalog: readonly CatalogResource[], features: { has(key: string): boolean }): CatalogResource[];

export declare function normalizeRoleSlug(raw: string, allowedCustomSlugs?: Set<string> | null): string;
export declare function compilePermissions(roles: readonly RoleDefinition[]): PermissionSet;
export declare function compileRole(roleOrSlug: string | RoleDefinition | null | undefined): PermissionSet;
export declare function scopeOf(set: PermissionSet | null | undefined, resource: string, action: PermissionAction): PermissionScope | null;
export declare function can(set: PermissionSet | null | undefined, resource: string, action?: PermissionAction): boolean;
export declare function fieldAccess(set: PermissionSet | null | undefined, resource: string, field: string): FieldAccess;
export declare function shouldHideCosts(set: PermissionSet | null | undefined): boolean;
export declare function isOwnShiftOnly(set: PermissionSet | null | undefined): boolean;
export declare function canOpenPageWithPerms(config: StoreConfig, features: Set<string>, pageId: string, permissions: PermissionSet | null | undefined, legacyRole?: string | null): boolean;
export declare function buildNavForPerms(config: StoreConfig, permissions: PermissionSet | null | undefined, legacyRole?: string | null): NavGroup[];
export declare function firstAccessiblePath(config: StoreConfig, permissions: PermissionSet | null | undefined, legacyRole?: string | null, preferredHome?: string): string;

export declare function hasGrant(grants: readonly RoleGrant[], resource: string, action: PermissionAction): boolean;
export declare function getResourceScope(grants: readonly RoleGrant[], resource: string): PermissionScope;
export declare function toggleGrant(grants: readonly RoleGrant[], resource: string, action: PermissionAction, on: boolean, availableActions: readonly PermissionAction[]): RoleGrant[];
export declare function setAllActions(grants: readonly RoleGrant[], resource: string, availableActions: readonly PermissionAction[], on: boolean): RoleGrant[];
export declare function setScope(grants: readonly RoleGrant[], resource: string, scope: PermissionScope): RoleGrant[];
export declare function setFieldRule(rules: readonly RoleFieldRule[], resource: string, field: string, access: FieldAccess): RoleFieldRule[];
export declare function fieldRuleOf(rules: readonly RoleFieldRule[], resource: string, field: string): FieldAccess;
export declare function slugify(name: string): string;
export declare function canGrantRole(actorPerms: PermissionSet, roleDef: Pick<RoleDefinition, 'grants' | 'superuser'>): { ok: boolean; reason?: string };
