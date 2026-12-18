import React, { useEffect, useMemo, useState } from 'react';
import {
  Edit3, KeyRound, LockOpen, Pencil, Plus, RotateCcw, Search, ShieldCheck, Trash2, UserCheck, UserX, Users,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useData } from '../../context/DataContext';
import { useFeatures } from '../../context/FeaturesContext';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../security/usePermissions';
import { api, type ManagedUserAccount } from '../../services/api';
import { confirmAsync } from '../../store/confirmStore';
import { notify } from '../../store/toastStore';
import { Modal } from '../../components/ui/Modal';
import {
  ACTION_LABELS,
  FIELD_ACCESS_LABELS,
  PERMISSION_CATALOG,
  SCOPE_LABELS,
  SYSTEM_ROLES,
  fieldRuleOf,
  filterCatalogForFeatures,
  getResourceScope,
  hasGrant,
  setAllActions,
  setFieldRule,
  setScope,
  slugify,
  toggleGrant,
  type CatalogResource,
  type FieldAccess,
  type PermissionAction,
  type PermissionScope,
  type RoleDefinition,
  type RoleFieldRule,
  type RoleGrant,
} from '../../core/permissions.mjs';
import { Employee } from '../../types';

type Tab = 'users' | 'roles';
const emptyForm = { name: '', username: '', phone: '', role: 'cashier', password: '' };

const UserManagement: React.FC = () => {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const perms = usePermissions();
  const { employees, addEmployee, updateEmployee, deleteEmployee } = useData();
  const [activeTab, setActiveTab] = useState<Tab>('users');

  const [roles, setRoles] = useState<RoleDefinition[]>(() => Object.values(SYSTEM_ROLES));
  const { isOn } = useFeatures();
  const [serverCatalog, setCatalog] = useState<CatalogResource[]>(() => PERMISSION_CATALOG);
  // Only the sections this tenant has switched on. Re-filtered here too, so a section the owner turns off
  // disappears from the roles screen at once, and the offline fallback never shows sections the store lacks.
  const catalog = useMemo(
    () => filterCatalogForFeatures(serverCatalog, { has: isOn }),
    [serverCatalog, isOn]
  );
  const [accounts, setAccounts] = useState<ManagedUserAccount[]>([]);
  const [loadingRoles, setLoadingRoles] = useState(false);

  const loadRolesAndUsers = async () => {
    setLoadingRoles(true);
    try {
      const [rolesRes, usersRes] = await Promise.all([
        api.roles.list(),
        api.roles.users().catch(() => [] as ManagedUserAccount[]),
      ]);
      if (rolesRes?.roles?.length) setRoles(rolesRes.roles);
      if (Array.isArray(rolesRes?.catalog)) setCatalog(rolesRes.catalog);
      setAccounts(usersRes || []);
    } catch {
      // Keep built-in defaults if offline
    } finally {
      setLoadingRoles(false);
    }
  };

  useEffect(() => {
    void loadRolesAndUsers();
  }, []);

  const roleMap = useMemo(() => new Map(roles.map(r => [r.slug, r])), [roles]);
  const accountByEmpId = useMemo(
    () => new Map(accounts.filter(a => a.employeeId).map(a => [String(a.employeeId), a])),
    [accounts]
  );

  // ── Users Tab State ──
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState<Employee | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [formData, setFormData] = useState(emptyForm);

  const filtered = employees.filter(user =>
    user.nameAr.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (user.username || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (user.phone || '').includes(searchQuery)
  );

  const stats = useMemo(() => ({
    total: employees.length,
    active: employees.filter(user => user.status === 'active').length,
    rolesCount: roles.length,
  }), [employees, roles.length]);

  const assignableRoles = useMemo(() => roles.filter(r => !r.superuser), [roles]);

  const openAddModal = () => {
    setEditingUser(null);
    setFormData(emptyForm);
    setShowModal(true);
  };

  const openEditModal = (user: Employee) => {
    setEditingUser(user);
    setFormData({
      name: user.nameAr || user.nameEn || '',
      username: user.username || '',
      phone: user.phone || '',
      role: user.role || 'cashier',
      password: '',
    });
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingUser(null);
    setFormData(emptyForm);
  };

  const handleSave = () => {
    if (!formData.name.trim() || !formData.username.trim()) {
      notify.error(ar ? 'أدخل الاسم واسم الدخول' : 'Name and username are required');
      return;
    }

    if (editingUser) {
      updateEmployee({
        ...editingUser,
        nameAr: formData.name.trim(),
        nameEn: formData.name.trim(),
        role: formData.role,
        phone: formData.phone.trim(),
        username: formData.username.trim().toLowerCase(),
        password: formData.password.trim() || editingUser.password,
      });
      notify.success(ar ? 'تم تحديث المستخدم' : 'User updated');
      closeModal();
      setTimeout(() => void loadRolesAndUsers(), 400);
      return;
    }

    if (!formData.password.trim() || formData.password.trim().length < 6) {
      notify.error(ar ? 'كلمة المرور يجب ألا تقل عن 6 أحرف' : 'Password must be at least 6 characters');
      return;
    }
    const employee: Employee = {
      id: `emp-${Date.now()}`,
      nameAr: formData.name.trim(),
      nameEn: formData.name.trim(),
      role: formData.role,
      baseSalary: 0,
      penaltyDays: 0,
      absenceDays: 0,
      bonuses: 0,
      insurance: 0,
      status: 'active',
      joinDate: new Date().toISOString().split('T')[0],
      shiftStart: '09:00',
      shiftEnd: '17:00',
      phone: formData.phone.trim(),
      username: formData.username.trim().toLowerCase(),
      password: formData.password,
    };
    addEmployee(employee);
    notify.success(ar ? 'تم إنشاء المستخدم' : 'User created');
    closeModal();
    setTimeout(() => void loadRolesAndUsers(), 400);
  };

  const toggleActive = (user: Employee) => {
    updateEmployee({ ...user, status: user.status === 'active' ? 'inactive' : 'active' });
    setTimeout(() => void loadRolesAndUsers(), 400);
  };

  const handleDelete = async (id: string) => {
    if (await confirmAsync(ar ? 'حذف المستخدم؟' : 'Delete user?')) {
      deleteEmployee(id);
      setTimeout(() => void loadRolesAndUsers(), 400);
    }
  };

  const handleUnlock = async (account: ManagedUserAccount) => {
    try {
      await api.roles.unlockUser(account.id);
      notify.success(ar ? `تم فك قفل ${account.name}` : `Unlocked ${account.name}`);
      void loadRolesAndUsers();
    } catch (e: any) {
      notify.error(e?.message || (ar ? 'تعذر فك القفل' : 'Failed to unlock'));
    }
  };

  return (
    <div className="space-y-6 pb-12 font-cairo">
      {/* Header + Tabs */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-3xl font-black text-textPrimary">{ar ? 'المستخدمون والصلاحيات' : 'Users & Permissions'}</h2>
          <p className="text-secondary text-xs font-bold mt-1">
            {ar
              ? 'أنشئ حسابات الموظفين، وحدد لكل دور ما يراه ويعدّله ويحذفه داخل النظام.'
              : 'Manage staff accounts and configure per-role access across modules.'}
          </p>
        </div>

        <div className="flex gap-2 bg-surface p-1.5 rounded-2xl border border-cardAccent">
          <button
            onClick={() => setActiveTab('users')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-black text-sm transition-all ${
              activeTab === 'users' ? 'bg-primary text-white shadow-md' : 'text-secondary hover:text-textPrimary'
            }`}
          >
            <Users size={17} />
            <span>{ar ? 'المستخدمون' : 'Users'}</span>
          </button>
          <button
            onClick={() => setActiveTab('roles')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-black text-sm transition-all ${
              activeTab === 'roles' ? 'bg-primary text-white shadow-md' : 'text-secondary hover:text-textPrimary'
            }`}
          >
            <ShieldCheck size={17} />
            <span>{ar ? 'الأدوار والصلاحيات' : 'Roles & Permissions'}</span>
          </button>
        </div>
      </div>

      {activeTab === 'users' && (
        <>
          <div className="flex justify-between items-center flex-wrap gap-3">
            <div className="grid grid-cols-3 gap-3 flex-1 min-w-[260px]">
              <div className="bg-surface p-4 rounded-2xl border border-cardAccent">
                <p className="text-secondary text-[11px] font-bold">{ar ? 'إجمالي الموظفين' : 'Total Staff'}</p>
                <p className="text-2xl font-black text-textPrimary">{stats.total}</p>
              </div>
              <div className="bg-surface p-4 rounded-2xl border border-cardAccent">
                <p className="text-secondary text-[11px] font-bold">{ar ? 'النشطون' : 'Active'}</p>
                <p className="text-2xl font-black text-accentGreen">{stats.active}</p>
              </div>
              <div className="bg-surface p-4 rounded-2xl border border-cardAccent">
                <p className="text-secondary text-[11px] font-bold">{ar ? 'الأدوار المتاحة' : 'Roles'}</p>
                <p className="text-2xl font-black text-primary">{stats.rolesCount}</p>
              </div>
            </div>

            <div className="flex gap-3">
              <div className="relative">
                <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-secondary" size={18} />
                <input
                  type="text"
                  placeholder={ar ? 'بحث...' : 'Search...'}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="bg-surface border border-cardAccent rounded-2xl py-3 px-12 text-sm font-bold text-textPrimary w-56"
                />
              </div>
              {perms.can('users', 'create') && (
                <button onClick={openAddModal} className="flex items-center gap-2 bg-primary text-white px-6 py-3 rounded-2xl glow-primary font-black text-sm">
                  <Plus size={20} />
                  <span>{ar ? 'مستخدم جديد' : 'New User'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="bg-surface rounded-[28px] border border-cardAccent overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-cardAccent bg-background/50">
                    <th className="text-right p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'الاسم' : 'Name'}</th>
                    <th className="text-right p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'اسم المستخدم' : 'Username'}</th>
                    <th className="text-right p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'الدور' : 'Role'}</th>
                    <th className="text-center p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'الحالة' : 'Status'}</th>
                    <th className="text-center p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-10 text-center text-secondary font-bold">
                        {ar ? 'لا يوجد مستخدمون مطابقون' : 'No matching users'}
                      </td>
                    </tr>
                  ) : filtered.map(user => {
                    const roleDef = roleMap.get(user.role);
                    const acc = accountByEmpId.get(user.id);
                    return (
                      <tr key={user.id} className="border-b border-cardAccent/50 hover:bg-background/30">
                        <td className="p-4 font-bold text-textPrimary">{ar ? user.nameAr : user.nameEn}</td>
                        <td className="p-4 text-secondary font-mono text-sm" dir="ltr">{user.username || '-'}</td>
                        <td className="p-4">
                          <span className="px-3 py-1 rounded-full text-xs font-black bg-primary/10 text-primary">
                            {roleDef ? (ar ? roleDef.nameAr : roleDef.nameEn) : user.role}
                          </span>
                        </td>
                        <td className="p-4 text-center">
                          <div className="inline-flex items-center gap-1.5 flex-wrap justify-center">
                            <button
                              onClick={() => toggleActive(user)}
                              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black ${
                                user.status === 'active' ? 'bg-accentGreen/10 text-accentGreen' : 'bg-red-500/10 text-red-500'
                              }`}
                            >
                              {user.status === 'active' ? <UserCheck size={12} /> : <UserX size={12} />}
                              {user.status === 'active' ? (ar ? 'نشط' : 'Active') : (ar ? 'موقوف' : 'Inactive')}
                            </button>
                            {acc?.locked && (
                              <span className="px-2.5 py-1 rounded-full text-xs font-black bg-amber-500/15 text-amber-600">
                                {ar ? 'مقفل مؤقتاً' : 'Locked'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-4">
                          <div className="flex justify-center gap-2">
                            {acc?.locked && (
                              <button
                                onClick={() => void handleUnlock(acc)}
                                className="p-2 bg-amber-500/10 text-amber-600 rounded-lg hover:bg-amber-500 hover:text-white transition-all"
                                title={ar ? 'فك القفل' : 'Unlock'}
                              >
                                <LockOpen size={16} />
                              </button>
                            )}
                            <button
                              onClick={() => openEditModal(user)}
                              className="p-2 bg-primary/10 text-primary rounded-lg hover:bg-primary hover:text-white transition-all"
                              title={ar ? 'تعديل' : 'Edit'}
                            >
                              <Edit3 size={16} />
                            </button>
                            <button
                              onClick={() => void handleDelete(user.id)}
                              className="p-2 bg-red-500/10 text-red-500 rounded-lg hover:bg-red-500 hover:text-white transition-all"
                              title={ar ? 'حذف' : 'Delete'}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === 'roles' && (
        <RolesTab
          roles={roles}
          catalog={catalog}
          loading={loadingRoles}
          onReload={() => void loadRolesAndUsers()}
        />
      )}

      <Modal isOpen={showModal} onClose={closeModal} size="md">
        <Modal.Header
          title={editingUser ? (ar ? 'تعديل بيانات المستخدم' : 'Edit User') : (ar ? 'إضافة مستخدم جديد' : 'Add New User')}
          subtitle={editingUser?.username ? `@${editingUser.username}` : undefined}
        />
        <Modal.Body>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-black text-secondary block mb-1.5">{ar ? 'الاسم *' : 'Name *'}</label>
              <input
                type="text"
                placeholder={ar ? 'الاسم الكامل' : 'Full Name'}
                value={formData.name}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
                className="w-full p-3.5 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold"
              />
            </div>
            <div>
              <label className="text-xs font-black text-secondary block mb-1.5">{ar ? 'اسم الدخول *' : 'Username *'}</label>
              <input
                type="text"
                dir="ltr"
                placeholder="cashier1"
                value={formData.username}
                onChange={e => setFormData({ ...formData, username: e.target.value })}
                className="w-full p-3.5 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold"
              />
            </div>
            <div>
              <label className="text-xs font-black text-secondary block mb-1.5">{ar ? 'رقم الهاتف' : 'Phone'}</label>
              <input
                type="text"
                placeholder="01XXXXXXXXX"
                value={formData.phone}
                onChange={e => setFormData({ ...formData, phone: e.target.value })}
                className="w-full p-3.5 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold"
              />
            </div>
            <div>
              <label className="text-xs font-black text-secondary block mb-1.5">{ar ? 'الدور والصلاحية *' : 'Role *'}</label>
              <select
                value={formData.role}
                onChange={e => setFormData({ ...formData, role: e.target.value })}
                className="w-full p-3.5 bg-background border border-cardAccent rounded-2xl font-bold text-textPrimary"
              >
                {assignableRoles.map(r => (
                  <option key={r.slug} value={r.slug}>
                    {ar ? r.nameAr : r.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-black text-secondary block mb-1.5">
                <span className="inline-flex items-center gap-1">
                  <KeyRound size={13} />
                  {editingUser ? (ar ? 'كلمة مرور جديدة (اتركها فارغة للإبقاء)' : 'New Password (optional)') : (ar ? 'كلمة المرور *' : 'Password *')}
                </span>
              </label>
              <input
                type="password"
                dir="ltr"
                placeholder="••••••••"
                value={formData.password}
                onChange={e => setFormData({ ...formData, password: e.target.value })}
                className="w-full p-3.5 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold"
              />
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer>
          <div className="flex gap-2">
            <button onClick={handleSave} className="flex-1 bg-primary text-white py-3.5 rounded-2xl font-black text-sm">
              {ar ? 'حفظ' : 'Save'}
            </button>
            <button onClick={closeModal} className="px-6 py-3.5 rounded-2xl border border-cardAccent font-black text-secondary text-sm">
              {ar ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

// ══════════════════════════════════════════════════════════════════════════════
// Roles & Permission Matrix Tab
// ══════════════════════════════════════════════════════════════════════════════
/** Grants that point at a section this tenant has switched off are kept in storage but not shown or counted. */
const visibleGrantCount = (grants: RoleGrant[], catalog: CatalogResource[]) => {
  const byId = new Map(catalog.map(c => [c.id, c]));
  return grants.filter(g => byId.get(g.resource)?.actions.includes(g.action)).length;
};

const RolesTab: React.FC<{
  roles: RoleDefinition[];
  catalog: CatalogResource[];
  loading: boolean;
  onReload: () => void;
}> = ({ roles, catalog, loading, onReload }) => {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const perms = usePermissions();
  const { userRole } = useAuth();
  const [editing, setEditing] = useState<RoleDefinition | 'new' | null>(null);

  if (editing) {
    return (
      <RoleEditor
        role={editing === 'new' ? null : editing}
        catalog={catalog}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          onReload();
        }}
      />
    );
  }

  const handleReset = async (r: RoleDefinition) => {
    if (!(await confirmAsync(ar ? `استعادة الصلاحيات الافتراضية لدور «${r.nameAr}»؟` : `Reset "${r.nameEn}" to defaults?`))) return;
    try {
      await api.roles.reset(r.slug);
      notify.success(ar ? 'تمت استعادة الصلاحيات الافتراضية' : 'Role reset to defaults');
      onReload();
    } catch (e: any) {
      notify.error(e?.message || (ar ? 'تعذر الاستعادة' : 'Failed to reset'));
    }
  };

  const handleDelete = async (r: RoleDefinition) => {
    if (!(await confirmAsync(ar ? `حذف الدور «${r.nameAr}»؟` : `Delete role "${r.nameEn}"?`))) return;
    try {
      await api.roles.remove(r.slug);
      notify.success(ar ? 'تم حذف الدور' : 'Role deleted');
      onReload();
    } catch (e: any) {
      notify.error(e?.message || (ar ? 'تعذر حذف الدور' : 'Failed to delete role'));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <p className="text-sm text-secondary font-bold">
          {ar
            ? 'عدّل صلاحيات أي دور أساسي أو أنشئ أدوارًا مخصصة. لا يمكن تعديل دورك الحالي إذا لم تكن مدير النظام.'
            : 'Customize built-in roles or create custom roles with granular permissions.'}
        </p>
        {perms.can('users', 'manage') && (
          <button
            onClick={() => setEditing('new')}
            className="inline-flex items-center gap-2 bg-primary text-white px-5 py-2.5 rounded-2xl font-black text-sm glow-primary"
          >
            <Plus size={18} />
            <span>{ar ? 'دور جديد' : 'New Role'}</span>
          </button>
        )}
      </div>

      <div className="bg-surface rounded-[28px] border border-cardAccent overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-cardAccent bg-background/50">
                <th className="text-right p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'الدور' : 'Role'}</th>
                <th className="text-right p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'النوع' : 'Type'}</th>
                <th className="text-right p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'الصلاحيات' : 'Permissions'}</th>
                <th className="text-center p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'المستخدمون' : 'Users'}</th>
                <th className="text-center p-4 text-[11px] font-black text-secondary uppercase">{ar ? 'إجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody>
              {loading && roles.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-secondary font-bold">...</td>
                </tr>
              ) : roles.map(r => (
                <tr key={r.slug} className="border-b border-cardAccent/50 hover:bg-background/30">
                  <td className="p-4">
                    <p className="font-black text-textPrimary">{ar ? r.nameAr : r.nameEn}</p>
                    <p className="text-xs text-secondary font-mono" dir="ltr">{r.slug}</p>
                  </td>
                  <td className="p-4">
                    <div className="inline-flex items-center gap-1.5 flex-wrap">
                      <span className={`px-2.5 py-1 rounded-xl text-xs font-black ${
                        r.superuser ? 'bg-primary/15 text-primary' : r.isSystem ? 'bg-background border border-cardAccent text-textPrimary' : 'bg-accentGreen/10 text-accentGreen'
                      }`}>
                        {r.superuser ? (ar ? 'صلاحيات كاملة' : 'Full Access') : r.isSystem ? (ar ? 'أساسي' : 'System') : (ar ? 'مخصص' : 'Custom')}
                      </span>
                      {r.isCustomized && (
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-amber-500/15 text-amber-600">
                          {ar ? 'معدّل' : 'Customized'}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-4 text-sm font-bold text-secondary">
                    {r.superuser
                      ? (ar ? 'كل الصلاحيات والحقول' : 'All permissions & fields')
                      : `${visibleGrantCount(r.grants, catalog)} ${ar ? 'صلاحية' : 'grants'}${r.fieldRules?.length ? ` + ${r.fieldRules.length} ${ar ? 'قاعدة حقل' : 'field rules'}` : ''}`}
                  </td>
                  <td className="p-4 text-center font-black text-textPrimary">{r.usersCount ?? 0}</td>
                  <td className="p-4">
                    <div className="flex justify-center gap-1.5 flex-wrap">
                      {perms.can('users', 'manage') && !r.superuser && (perms.isSuperuser || userRole !== r.slug) && (
                        <button
                          onClick={() => setEditing(r)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black border border-cardAccent bg-background text-textPrimary hover:border-primary hover:text-primary transition-colors"
                        >
                          <Pencil size={13} />
                          <span>{ar ? 'الصلاحيات' : 'Permissions'}</span>
                        </button>
                      )}
                      {perms.can('users', 'manage') && r.isSystem && r.isCustomized && (
                        <button
                          onClick={() => void handleReset(r)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black border border-cardAccent bg-background text-secondary hover:text-primary transition-colors"
                        >
                          <RotateCcw size={13} />
                          <span>{ar ? 'استعادة' : 'Reset'}</span>
                        </button>
                      )}
                      {perms.can('users', 'manage') && !r.isSystem && (
                        <button
                          onClick={() => void handleDelete(r)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black border border-cardAccent bg-background text-red-500 hover:bg-red-500 hover:text-white transition-colors"
                        >
                          <Trash2 size={13} />
                          <span>{ar ? 'حذف' : 'Delete'}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const HOME_PATHS = [
  { value: '/', page: 'dashboard', ar: 'لوحة التحكم (/)', en: 'Dashboard (/)' },
  { value: '/pos', page: 'pos', ar: 'شاشة البيع (/pos)', en: 'POS (/pos)' },
  { value: '/tables', page: 'tables', ar: 'الطاولات (/tables)', en: 'Tables (/tables)' },
  { value: '/kitchen', page: 'kitchen', ar: 'شاشة المطبخ (/kitchen)', en: 'Kitchen (/kitchen)' },
  { value: '/inventory', page: 'inventory', ar: 'أرصدة المخزن (/inventory)', en: 'Inventory (/inventory)' },
  { value: '/purchases', page: 'purchases', ar: 'المشتريات (/purchases)', en: 'Purchases (/purchases)' },
  { value: '/treasury', page: 'treasury', ar: 'الخزينة (/treasury)', en: 'Treasury (/treasury)' },
];

const RoleEditor: React.FC<{
  role: RoleDefinition | null;
  catalog: CatalogResource[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ role, catalog, onClose, onSaved }) => {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const [nameAr, setNameAr] = useState(role?.nameAr || '');
  const [nameEn, setNameEn] = useState(role?.nameEn || '');
  const [homePath, setHomePath] = useState(role?.homePath || '/');
  const [grants, setGrants] = useState<RoleGrant[]>(() => role?.grants || []);
  const [rules, setRules] = useState<RoleFieldRule[]>(() => role?.fieldRules || []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { isOn } = useFeatures();
  // A home screen that belongs to a switched-off section is not offered (the role's current one stays selectable).
  const homeChoices = HOME_PATHS.filter(hp => hp.value === homePath || isOn(`page:${hp.page}`));

  // Group catalog items by section
  const sections = useMemo(() => {
    const map = new Map<string, { labelAr: string; labelEn: string; items: CatalogResource[] }>();
    for (const res of catalog) {
      const key = res.groupEn;
      if (!map.has(key)) map.set(key, { labelAr: res.groupAr, labelEn: res.groupEn, items: [] });
      map.get(key)!.items.push(res);
    }
    return [...map.values()];
  }, [catalog]);

  const handleSave = async () => {
    setErr('');
    if (nameAr.trim().length < 2) {
      setErr(ar ? 'الاسم العربي للدور مطلوب (حرفان على الأقل)' : 'Arabic role name is required');
      return;
    }
    if (!grants.length) {
      setErr(ar ? 'اختر صلاحية واحدة على الأقل' : 'Select at least one permission');
      return;
    }
    setBusy(true);
    try {
      const cleanEn = nameEn.trim() || nameAr.trim();
      if (role) {
        await api.roles.update(role.slug, {
          nameAr: nameAr.trim(),
          nameEn: cleanEn,
          homePath,
          grants,
          fieldRules: rules,
        });
        notify.success(ar ? 'تم حفظ صلاحيات الدور' : 'Role permissions saved');
      } else {
        await api.roles.create({
          slug: slugify(cleanEn),
          nameAr: nameAr.trim(),
          nameEn: cleanEn,
          homePath,
          grants,
          fieldRules: rules,
        });
        notify.success(ar ? 'تم إنشاء الدور بنجاح' : 'Role created');
      }
      onSaved();
    } catch (e: any) {
      setErr(e?.message || (ar ? 'تعذر حفظ الدور' : 'Failed to save role'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-surface rounded-3xl border border-cardAccent p-5 grid md:grid-cols-3 gap-4">
        <div>
          <label className="text-xs font-black text-secondary block mb-1">{ar ? 'اسم الدور (عربي) *' : 'Role Name (AR) *'}</label>
          <input
            value={nameAr}
            onChange={e => setNameAr(e.target.value)}
            placeholder={ar ? 'مثال: مشرف صالة' : 'e.g. Floor Supervisor'}
            className="w-full p-3 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-black text-secondary block mb-1">{ar ? 'اسم الدور (إنجليزي)' : 'Role Name (EN)'}</label>
          <input
            dir="ltr"
            value={nameEn}
            onChange={e => setNameEn(e.target.value)}
            placeholder="Floor Supervisor"
            className="w-full p-3 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-black text-secondary block mb-1">{ar ? 'الشاشة الافتتاحية' : 'Home Screen'}</label>
          <select
            value={homePath}
            onChange={e => setHomePath(e.target.value)}
            className="w-full p-3 bg-background border border-cardAccent rounded-2xl text-textPrimary font-bold text-sm"
          >
            {homeChoices.map(hp => (
              <option key={hp.value} value={hp.value}>{ar ? hp.ar : hp.en}</option>
            ))}
          </select>
        </div>
      </div>

      {err && (
        <div role="alert" className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-500 text-sm font-bold">
          {err}
        </div>
      )}

      {sections.map(sec => (
        <section key={sec.labelEn} className="bg-surface rounded-3xl border border-cardAccent overflow-hidden">
          <h3 className="px-5 py-3 bg-background/50 border-b border-cardAccent font-black text-textPrimary text-sm">
            {ar ? sec.labelAr : sec.labelEn}
          </h3>
          <div className="divide-y divide-cardAccent/50">
            {sec.items.map(res => {
              const any = grants.some(g => g.resource === res.id);
              const all = res.actions.every(a => hasGrant(grants, res.id, a));
              return (
                <div key={res.id} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2.5 min-w-[180px] font-black text-sm text-textPrimary cursor-pointer">
                      <input
                        type="checkbox"
                        className="accent-primary w-4 h-4"
                        checked={all}
                        ref={el => { if (el) el.indeterminate = any && !all; }}
                        onChange={e => setGrants(setAllActions(grants, res.id, res.actions, e.target.checked))}
                      />
                      <span>{ar ? res.labelAr : res.labelEn}</span>
                    </label>

                    <div className="flex flex-wrap gap-2 flex-1">
                      {res.actions.map((a: PermissionAction) => {
                        const checked = hasGrant(grants, res.id, a);
                        return (
                          <label
                            key={a}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                              checked ? 'border-primary/60 text-primary bg-primary/10' : 'border-cardAccent text-secondary'
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="accent-primary"
                              checked={checked}
                              onChange={e => setGrants(toggleGrant(grants, res.id, a, e.target.checked, res.actions))}
                            />
                            <span>{ar ? ACTION_LABELS[a]?.ar || a : ACTION_LABELS[a]?.en || a}</span>
                          </label>
                        );
                      })}
                    </div>

                    {any && res.scoped && (
                      <select
                        value={getResourceScope(grants, res.id)}
                        onChange={e => setGrants(setScope(grants, res.id, e.target.value as PermissionScope))}
                        className="px-3 py-1.5 rounded-xl bg-background border border-cardAccent text-xs font-bold text-textPrimary"
                      >
                        {(['own', 'all'] as PermissionScope[]).map(s => (
                          <option key={s} value={s}>
                            {ar ? `النطاق: ${SCOPE_LABELS[s].ar}` : `Scope: ${SCOPE_LABELS[s].en}`}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {any && res.fields?.length > 0 && (
                    <div className="flex flex-wrap gap-2 pr-6">
                      {res.fields.map(fd => (
                        <label
                          key={fd.name}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-background/60 border border-cardAccent text-xs font-bold text-textPrimary"
                        >
                          <span>{ar ? fd.labelAr : fd.labelEn}:</span>
                          <select
                            value={fieldRuleOf(rules, res.id, fd.name)}
                            onChange={e => setRules(setFieldRule(rules, res.id, fd.name, e.target.value as FieldAccess))}
                            className="px-2 py-0.5 rounded-lg bg-surface border border-cardAccent text-xs font-bold text-textPrimary"
                          >
                            {(['write', 'read', 'hidden'] as FieldAccess[]).map(fa => (
                              <option key={fa} value={fa}>
                                {ar ? FIELD_ACCESS_LABELS[fa].ar : FIELD_ACCESS_LABELS[fa].en}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <div className="flex gap-3 sticky bottom-0 bg-background/95 backdrop-blur-sm py-3 border-t border-cardAccent">
        <button
          onClick={() => void handleSave()}
          disabled={busy}
          className="flex-1 bg-primary text-white py-3 rounded-2xl font-black text-sm disabled:opacity-60"
        >
          {busy ? '...' : role ? (ar ? 'حفظ الصلاحيات' : 'Save Permissions') : (ar ? 'إنشاء الدور' : 'Create Role')}
        </button>
        <button
          onClick={onClose}
          className="px-6 py-3 rounded-2xl border border-cardAccent bg-surface font-black text-secondary text-sm"
        >
          {ar ? 'رجوع' : 'Back'}
        </button>
      </div>
    </div>
  );
};

export default UserManagement;
