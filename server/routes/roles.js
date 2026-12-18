const router = require('express').Router();
const { query } = require('../db');
const { HttpError } = require('../lib/authCore');
const { ensureUserAuthSchema, writeAudit } = require('../lib/userAuth');
const { loadCore, readConfig } = require('../platform/store');
const {
  PERMISSION_CATALOG,
  RESOURCE_BY_ID,
  SYSTEM_ROLES,
  canGrantRole,
  filterCatalogForFeatures,
  slugify,
} = require('../../core/permissions.mjs');

/** The permission catalog limited to the sections this tenant has switched on. */
async function tenantCatalog() {
  const { effectiveFeatures } = await loadCore();
  const { config } = await readConfig();
  return filterCatalogForFeatures(PERMISSION_CATALOG, effectiveFeatures(config));
}

/** Rejects grants/field rules that point at a resource or action that does not exist at all. */
function validateGrants(grants, fieldRules) {
  for (const g of grants) {
    const res = RESOURCE_BY_ID.get(g?.resource);
    if (!res || !res.actions.includes(g?.action)) {
      throw new HttpError(422, 'VALIDATION', `صلاحية غير صالحة: ${g?.resource}:${g?.action}`);
    }
  }
  for (const r of fieldRules) {
    const res = RESOURCE_BY_ID.get(r?.resource);
    if (!res || !res.fields.some(f => f.name === r?.field) || !['hidden', 'read', 'write'].includes(r?.access)) {
      throw new HttpError(422, 'VALIDATION', `قاعدة حقل غير صالحة: ${r?.resource}.${r?.field}`);
    }
  }
}

function parseJson(val, fallback) {
  if (Array.isArray(val) || (val && typeof val === 'object')) return val;
  if (typeof val === 'string' && val.trim()) {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return fallback;
}

function formatRole(row, countsMap) {
  return {
    slug: row.slug,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    isSystem: Boolean(row.is_system),
    superuser: Boolean(row.superuser),
    homePath: row.home_path || '/',
    isCustomized: Boolean(row.is_customized),
    grants: parseJson(row.grants_json, []),
    fieldRules: parseJson(row.field_rules_json, []),
    usersCount: countsMap.get(row.slug) || 0,
  };
}

router.get('/', async (_req, res, next) => {
  try {
    await ensureUserAuthSchema();
    const { rows } = await query('SELECT * FROM app_roles ORDER BY is_system DESC, superuser DESC, name_ar ASC');
    const { rows: userRows } = await query('SELECT role, COUNT(*) AS cnt FROM app_users GROUP BY role');
    const countsMap = new Map(userRows.map(r => [r.role, Number(r.cnt || 0)]));
    res.json({
      roles: rows.map(r => formatRole(r, countsMap)),
      catalog: await tenantCatalog(),
    });
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    await ensureUserAuthSchema();
    const { nameAr, nameEn, slug: rawSlug, homePath, grants, fieldRules } = req.body || {};
    const cleanAr = String(nameAr || '').trim();
    const cleanEn = String(nameEn || cleanAr).trim();
    if (cleanAr.length < 2) throw new HttpError(422, 'VALIDATION', 'اسم الدور العربي مطلوب (حرفان على الأقل)');
    const slug = rawSlug ? slugify(rawSlug) : slugify(cleanEn);
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(slug)) {
      throw new HttpError(422, 'VALIDATION', 'معرّف الدور غير صالح');
    }
    const existing = await query('SELECT slug FROM app_roles WHERE slug=$1', [slug]);
    if (existing.rows.length) {
      throw new HttpError(409, 'DUPLICATE', 'يوجد دور بنفس المعرّف بالفعل');
    }

    const cleanGrants = Array.isArray(grants) ? grants : [];
    const cleanRules = Array.isArray(fieldRules) ? fieldRules : [];
    validateGrants(cleanGrants, cleanRules);
    const check = canGrantRole(req.user.permissions, { superuser: false, grants: cleanGrants });
    if (!check.ok) throw new HttpError(403, 'FORBIDDEN', check.reason || 'غير مصرح بمنح هذه الصلاحيات');

    await query(
      `INSERT INTO app_roles (slug, name_ar, name_en, is_system, superuser, grants_json, field_rules_json, home_path, is_customized)
       VALUES ($1,$2,$3,false,false,$4,$5,$6,false)`,
      [slug, cleanAr, cleanEn, JSON.stringify(cleanGrants), JSON.stringify(cleanRules), homePath || '/']
    );
    await writeAudit(null, req.user, 'role.create', 'role', slug, { nameAr: cleanAr, grantsCount: cleanGrants.length });
    res.json({
      slug,
      nameAr: cleanAr,
      nameEn: cleanEn,
      isSystem: false,
      superuser: false,
      homePath: homePath || '/',
      isCustomized: false,
      grants: cleanGrants,
      fieldRules: cleanRules,
      usersCount: 0,
    });
  } catch (e) { next(e); }
});

router.put('/:slug', async (req, res, next) => {
  try {
    await ensureUserAuthSchema();
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const { rows } = await query('SELECT * FROM app_roles WHERE slug=$1', [slug]);
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'الدور غير موجود');
    if (existing.superuser) throw new HttpError(409, 'PROTECTED_ROLE', 'لا يمكن تعديل صلاحيات مدير النظام');
    if (!req.user.permissions?.superuser && req.user.role === slug) {
      throw new HttpError(403, 'FORBIDDEN', 'لا يمكنك تعديل صلاحيات دورك الحالي');
    }

    const { nameAr, nameEn, homePath, grants, fieldRules } = req.body || {};
    const cleanAr = String(nameAr || existing.name_ar).trim();
    const cleanEn = String(nameEn || existing.name_en).trim();
    const cleanGrants = Array.isArray(grants) ? grants : parseJson(existing.grants_json, []);
    const cleanRules = Array.isArray(fieldRules) ? fieldRules : parseJson(existing.field_rules_json, []);

    validateGrants(cleanGrants, cleanRules);
    const check = canGrantRole(req.user.permissions, { superuser: false, grants: cleanGrants });
    if (!check.ok) throw new HttpError(403, 'FORBIDDEN', check.reason || 'غير مصرح بمنح هذه الصلاحيات');

    await query(
      `UPDATE app_roles
       SET name_ar=$2, name_en=$3, grants_json=$4, field_rules_json=$5, home_path=$6, is_customized=true, updated_at=NOW()
       WHERE slug=$1`,
      [slug, cleanAr, cleanEn, JSON.stringify(cleanGrants), JSON.stringify(cleanRules), homePath || existing.home_path || '/']
    );
    await writeAudit(null, req.user, 'role.update', 'role', slug, { nameAr: cleanAr, grantsCount: cleanGrants.length });
    res.json({
      slug,
      nameAr: cleanAr,
      nameEn: cleanEn,
      isSystem: Boolean(existing.is_system),
      superuser: false,
      homePath: homePath || existing.home_path || '/',
      isCustomized: true,
      grants: cleanGrants,
      fieldRules: cleanRules,
    });
  } catch (e) { next(e); }
});

router.post('/:slug/reset', async (req, res, next) => {
  try {
    await ensureUserAuthSchema();
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const def = SYSTEM_ROLES[slug];
    if (!def) throw new HttpError(404, 'NOT_FOUND', 'هذا الدور ليس من الأدوار الأساسية');
    if (def.superuser) throw new HttpError(409, 'PROTECTED_ROLE', 'لا يمكن تعديل صلاحيات مدير النظام');

    await query(
      `UPDATE app_roles
       SET name_ar=$2, name_en=$3, grants_json=$4, field_rules_json=$5, home_path=$6, is_customized=false, updated_at=NOW()
       WHERE slug=$1`,
      [slug, def.nameAr, def.nameEn, JSON.stringify(def.grants || []), JSON.stringify(def.fieldRules || []), def.homePath || '/']
    );
    await writeAudit(null, req.user, 'role.reset', 'role', slug, {});
    res.json({ ...def, isCustomized: false });
  } catch (e) { next(e); }
});

router.delete('/:slug', async (req, res, next) => {
  try {
    await ensureUserAuthSchema();
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const { rows } = await query('SELECT is_system FROM app_roles WHERE slug=$1', [slug]);
    if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', 'الدور غير موجود');
    if (rows[0].is_system) throw new HttpError(409, 'PROTECTED_ROLE', 'لا يمكن حذف دور أساسي في النظام');

    const { rows: uRows } = await query('SELECT COUNT(*) AS cnt FROM app_users WHERE role=$1', [slug]);
    if (Number(uRows[0]?.cnt || 0) > 0) {
      throw new HttpError(409, 'IN_USE', 'لا يمكن حذف دور مرتبط بمستخدمين حاليين');
    }
    await query('DELETE FROM app_roles WHERE slug=$1', [slug]);
    await writeAudit(null, req.user, 'role.delete', 'role', slug, {});
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.get('/users', async (_req, res, next) => {
  try {
    await ensureUserAuthSchema();
    const { rows } = await query(
      `SELECT id, username, name, role, employee_id, is_active, locked_until, last_login_at
       FROM app_users
       ORDER BY CASE WHEN id='usr-owner' THEN 0 ELSE 1 END, name ASC`
    );
    const now = new Date();
    res.json(rows.map(r => ({
      id: r.id,
      username: r.username,
      name: r.name,
      role: r.role,
      employeeId: r.employee_id || null,
      isActive: Boolean(r.is_active),
      locked: Boolean(r.locked_until && new Date(r.locked_until) > now),
      lastLoginAt: r.last_login_at || null,
    })));
  } catch (e) { next(e); }
});

router.post('/users/:id/unlock', async (req, res, next) => {
  try {
    await ensureUserAuthSchema();
    await query('UPDATE app_users SET failed_attempts=0, locked_until=NULL, updated_at=NOW() WHERE id=$1', [req.params.id]);
    await writeAudit(null, req.user, 'user.unlock', 'user', req.params.id, {});
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
