import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeaturesContext';
import { effectiveFeatures } from '../core/modules.mjs';
import {
  buildNavForPerms,
  can as canPerm,
  canOpenPageWithPerms,
  fieldAccess as getFieldAccess,
  firstAccessiblePath,
  SYSTEM_ROLES,
  type FieldAccess,
  type PermissionAction,
} from '../core/permissions.mjs';

export function usePermissions() {
  const { userRole, roleNameAr, roleNameEn, homePath: preferredHome, permissions, hideCosts, ownShiftOnly } = useAuth();
  const { config } = useFeatures();

  return useMemo(() => {
    const features = effectiveFeatures(config);
    const navGroups = buildNavForPerms(config, permissions, userRole);
    const resolvedHome = firstAccessiblePath(config, permissions, userRole, preferredHome || '/');
    const sysDef = userRole ? SYSTEM_ROLES[userRole] : null;
    return {
      can: (resource: string, action: PermissionAction = 'view') =>
        canPerm(permissions, resource, action),
      fieldAccess: (resource: string, field: string): FieldAccess =>
        getFieldAccess(permissions, resource, field),
      canOpen: (pageId: string) =>
        canOpenPageWithPerms(config, features, pageId, permissions, userRole),
      navGroups,
      homePath: resolvedHome,
      roleLabelAr: roleNameAr || sysDef?.nameAr || userRole || 'موظف',
      roleLabelEn: roleNameEn || sysDef?.nameEn || userRole || 'Employee',
      hideCosts,
      ownShiftOnly,
      isSuperuser: Boolean(permissions?.superuser || userRole === 'admin'),
    };
  }, [config, permissions, userRole, roleNameAr, roleNameEn, preferredHome, hideCosts, ownShiftOnly]);
}
