# تقدم التشغيلة الكاملة (`FULL_RUN.md`)

| الجزء | الفرع | الـ commit | نتيجة البوابة | اللي لسه |
|---|---|---|---|---|
| **0 (مؤجلات الدفعة 1: B1-R3-4,5,6 + B1-R4-1)** | `batch-2-experience` | `d6fc8f4` | `npm run check` ناجح (`115 pass, 0 fail`) · SQLite وPGlite: زيادة الكمية = `198`، نسخ `lineId` مرفوض السعر القديم، طاولة مستنية مزامنة مقفولة، `manager` يصرّف الطابور | 2.1 ← 2.2 ← 2.3 ← L.0..L.5 ← 3.1 ← 3.2 |
| **2.1 التقارير ولوحة التحكم (D5)** | `batch-2-experience` | `29aef22` | `npm run check` ناجح (`118 pass, 0 fail`) · SQLite وPGlite: `businessDate()` القاهرة 06:00 + DST، `/api/reports/*` كلها متطابقة `netSales=320`، `cogs=20`، `expenses=25`، `profit=275` (المشتريات مستبعدة)، الكاشير `403` | 2.2 (1-8) ← 2.2 (9) ← 2.3 ← L.0..L.5 ← 3.1 ← 3.2 |
| **2.2 (1–8) الخصائص الناقصة (D6)** | `batch-2-experience` | `6f2844f` | `npm run check` ناجح (`121 pass, 0 fail`) · SQLite وPGlite: إلغاء صنف طاولة بسبب (مدير فقط)، خصم كاشير 10% (Q7) وتوزيع التقسيم بالقرش، `kitchen_status`، بون المطبخ والشيك المبدئي، الباركود الفريد، طلبات الكافيه على جلسة اللعب (`160`)، رقم النداء اليومي (`1, 2`)، وأزرار السوبر أدمن | 2.2 (9) ← 2.3 ← L.0..L.5 ← 3.1 ← 3.2 |
| **2.2 (9) مخطط الصالة (Floor Plan)** | `batch-2-experience` | `c4d1ca2` | `npm run check` ناجح (`123 pass, 0 fail`) · SQLite وPGlite: `floors` CRUD، مناطق Indoor/Outdoor، `PUT /api/tables/layout/batch` لا يمس `tab`، حماية الحذف، وصلاحيات الكاشير والمدير، ومختار الخريطة في `POS.tsx` | 2.3 ← L.0..L.5 ← 3.1 ← 3.2 |
| **2.3 الشكل وتجربة الاستخدام (D7) + S13** | `batch-2-experience` | `1d547c1` | `npm run check` ناجح (`125 pass, 0 fail`) · صفر `alert/confirm`، حد أدنى للخط `12px`، أزرار لمس `>= 40px`، `paymentMethodLabel` موحّد، و`tests/adversarial/batch-2.test.mjs` ناجح على القاعدتين | L.0..L.5 ← 3.1 ← 3.2 |
