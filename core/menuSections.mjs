// The menu has exactly three sections. They are stored as rows of `categories` (items point to them by id),
// but which sections exist, their names and their order are decided here.

export const MENU_SECTIONS = [
  { id: 'cat-001', key: 'hot', nameAr: 'مشروبات ساخنة', nameEn: 'Hot Drinks', icon: '☕' },
  { id: 'cat-002', key: 'cold', nameAr: 'مشروبات باردة', nameEn: 'Cold Drinks', icon: '🥤' },
  { id: 'cat-003', key: 'desserts', nameAr: 'حلويات', nameEn: 'Desserts', icon: '🍰' },
];

const HOT = /ساخن|سخن|hot/i;
const COLD = /بارد|عصير|عصائر|شيك|ايس|آيس|مياه|غازي|cold|juice|shake|ice|smoothie|soda|water/i;
const DESSERT = /حلو|حلا|كيك|dessert|sweet|cake/i;

/** The section any category belongs to, judged by its name: older stores and imported files have their own names. */
export function sectionOf(category) {
  const name = `${category?.nameAr ?? ''} ${category?.nameEn ?? ''}`;
  const key = DESSERT.test(name) ? 'desserts' : HOT.test(name) ? 'hot' : COLD.test(name) ? 'cold' : null;
  return MENU_SECTIONS.find(s => (key ? s.key === key : s.id === category?.id)) ?? MENU_SECTIONS[2];
}

/** Hot, cold, desserts, then anything else. */
export function sortCategories(categories) {
  const rank = c => { const i = MENU_SECTIONS.findIndex(s => s.id === c.id); return i < 0 ? MENU_SECTIONS.length : i; };
  return [...categories].sort((a, b) => rank(a) - rank(b));
}
