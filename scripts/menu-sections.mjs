// Moves every item into one of the three menu sections (core/menuSections.mjs) and removes the other categories.
//   npm run menu-sections            shows what would change
//   npm run menu-sections -- --apply saves a backup file, then changes the database in one transaction
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { MENU_SECTIONS, sectionOf } from '../core/menuSections.mjs';

/** What has to change, worked out from the current rows. */
export async function plan(db) {
  const { rows: categories } = await db.query('SELECT * FROM categories ORDER BY id');
  const { rows: items } = await db.query('SELECT id, name_ar, category_id FROM menu_items ORDER BY name_ar');
  const target = new Map(categories.map(c => [c.id, sectionOf({ id: c.id, nameAr: c.name_ar, nameEn: c.name_en }).id]));
  const moves = items.map(i => ({ id: i.id, name: i.name_ar, from: i.category_id, to: target.get(i.category_id) ?? 'cat-003' }))
    .filter(m => m.from !== m.to);
  const removed = categories.filter(c => !MENU_SECTIONS.some(s => s.id === c.id));
  return { categories, items, target, moves, removed };
}

export async function apply(db, { moves, removed }) {
  for (const s of MENU_SECTIONS) {
    await db.query(
      'INSERT INTO categories (id, name_ar, name_en, icon) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET name_ar=$2, name_en=$3, icon=$4, updated_at=NOW()',
      [s.id, s.nameAr, s.nameEn, s.icon]);
  }
  for (const m of moves) await db.query('UPDATE menu_items SET category_id=$2, updated_at=NOW() WHERE id=$1', [m.id, m.to]);
  for (const c of removed) await db.query('DELETE FROM categories WHERE id=$1', [c.id]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const require = createRequire(import.meta.url);
  require('dotenv').config({ quiet: true });
  const { query, withTransaction } = require('../server/db');
  const current = await plan({ query });
  const nameOf = id => MENU_SECTIONS.find(s => s.id === id).nameAr;
  for (const s of MENU_SECTIONS) {
    console.log(`${s.nameAr} / ${s.nameEn}: ${current.items.filter(i => (current.target.get(i.category_id) ?? 'cat-003') === s.id).length} items`);
  }
  for (const m of current.moves) console.log(`  move  ${m.name} -> ${nameOf(m.to)}`);
  for (const c of current.removed) console.log(`  remove category ${c.name_ar} / ${c.name_en}`);
  if (process.argv.includes('--apply')) {
    const file = `backups/menu-sections-${Date.now()}.json`;
    fs.mkdirSync('backups', { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ categories: current.categories, items: current.items }, null, 2));
    await withTransaction(async tx => apply(tx, await plan(tx)));
    console.log(`Done. Backup: ${file}`);
  } else console.log('Nothing changed yet. Add --apply to do it.');
  process.exit(0);
}
