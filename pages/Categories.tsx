import React from 'react';
import { useData } from '../context/DataContext';
import { useLanguage } from '../context/LanguageContext';
import { sectionOf } from '../core/menuSections.mjs';

/** The menu sections are fixed (core/menuSections.mjs); this page shows them and how many items each one has. */
const Categories: React.FC = () => {
  const { categories, menuItems } = useData();
  const { t, language } = useLanguage();
  const ar = language === 'ar';

  return (
    <div className="space-y-8 pb-12 font-cairo">
      <div>
        <h2 className="text-3xl font-black text-textPrimary">{t('categories')}</h2>
        <p className="text-secondary text-xs mt-1 font-bold">
          {ar ? 'أقسام المنيو ثابتة، وبتظهر بنفس الترتيب عند الكاشير وفي منيو الـ QR' : 'The menu sections are fixed and appear in this order on the sales screen and the QR menu'}
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {categories.map(cat => {
          const items = menuItems.filter(i => i.categoryId === cat.id);
          const out = items.filter(i => !i.available).length;
          return (
            <div key={cat.id} className="bg-surface p-6 rounded-3xl border border-cardAccent text-center">
              <div className="text-4xl mb-3" aria-hidden>{sectionOf(cat).icon}</div>
              <h3 className="text-xl font-black text-textPrimary">{cat.nameAr}</h3>
              <p className="text-sm text-secondary font-bold" dir="ltr">{cat.nameEn}</p>
              <p className="mt-3 text-sm font-bold text-textPrimary">
                {ar ? `${items.length} صنف` : `${items.length} items`}
                {out > 0 && <span className="text-red-500"> · {out} {ar ? 'غير متاح' : 'out of stock'}</span>}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Categories;
