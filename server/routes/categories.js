const router = require('express').Router();
const { query } = require('../db');
const { MENU_SECTIONS, sortCategories } = require('../../core/menuSections.mjs');

// The menu sections are fixed (core/menuSections.mjs), so categories can only be read.
router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM categories ORDER BY name_ar');
    res.json(sortCategories(rows.map(r => ({ id: r.id, nameAr: r.name_ar, nameEn: r.name_en, icon: r.icon }))));
  } catch (e) { next(e); }
});

const fixed = (_req, res) => res.status(422).json({
  ok: false, code: 'SECTIONS_FIXED',
  error: `أقسام المنيو ثابتة: ${MENU_SECTIONS.map(s => s.nameAr).join('، ')}`,
});
router.post('/', fixed);
router.put('/:id', fixed);
router.delete('/:id', fixed);

module.exports = router;
