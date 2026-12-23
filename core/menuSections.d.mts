export interface MenuSection { id: string; key: 'hot' | 'cold' | 'desserts'; nameAr: string; nameEn: string; icon: string }
export const MENU_SECTIONS: MenuSection[];
export function sectionOf(category: { id?: string; nameAr?: string; nameEn?: string } | null | undefined): MenuSection;
export function sortCategories<T extends { id: string }>(categories: T[]): T[];
