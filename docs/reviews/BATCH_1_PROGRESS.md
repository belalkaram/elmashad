# تقدم الدفعة 1 (`batch-1-core`)

| الجزء | الحالة | الـ commit | نتيجة البوابة | ملاحظات |
|---|---|---|---|---|
| **1.0 تجهيز** | ✅ تم | `686c631` | `npm run check` ناجح (43 pass, 0 fail, 3 todo) · `tests/acceptance/batch-1.test.mjs` مكتوب ويفشل `404` قبل التنفيذ (SQLite + PGlite) | شمل حفظ الـ 60 ملف (`a0ffc8a`)، حذف 83 ملف غير موصول/قديم (`e85c940`)، إصلاح `D1-R3-1`، وتثبيت `@electric-sql/pglite` |
| **1.1 المعاملات** | ✅ تم | `3c87200` | `npm run check` ناجح (45 pass, 0 fail, 3 todo) · بوابة H2, H3, H4, H5 ناجحة على SQLite وPGlite | `withTransaction`, `money.js`, `validate.js`, `idempotency.js` |
| **1.2 الدخول والصلاحيات** | ✅ تم | `33a8ae2` | `npm run check` ناجح (57 pass, 0 fail, 1 todo) · فحص تلقائي لكل مسارات Express (401/403)، صفر `password` في GET، عزل QR العام، وترحيل نسخة `.data` | `authCore.js`, `userAuth.js`, `rbac.js`, `routes/auth.js`, `routes/public.js`, H10 |
| **1.3 البيع والفلوس** | ✅ تم | `bf30216` | `npm run check` ناجح (63 pass, 0 fail, 0 todo) · سيناريو الفلوس (`210, +10, +50, 40, 120`)، `party_ledger`، `cash_movements`، قفل وردية أعمى، إلغاء وتغيير دفع، وحفظ نسخة `.data` | `d3Schema.js`, `routes/sales.js`, `routes/cash.js`, `shifts.js`, `customers.js`, `treasury.js`, `orders.js` (قراءة فقط) |
| **1.4 المخزون والمشتريات** | ✅ تم | `46e5202` | `npm run check` ناجح (70 pass, 0 fail, 0 todo) · اختبارات القبول (`tests/acceptance/batch-1.test.mjs`) كاملة على SQLite وPGlite (`820, 90, 856, 1356, 0.6106, 996`) + تحويل/جرد/سداد مورد | `d4Schema.js`, `lib/stock.js`, `routes/stock.js`, `purchases.js`, `suppliers.js`, `inventory.js`, `stockMovements.js`, خصم الوصفة والإرجاع في `sales.js` |
| **1.5 الواجهة على السيرفر الجديد** | ✅ تم | `pending` | `npm run check` ناجح (70 pass, 0 fail, 0 todo) · `tsc --noEmit` و`vite build` 6.92s بدون أخطاء | عزل `/qr`، دخول بالكوكي، `createSale` موحّد، ترحيل الطابور القديم، شاشات الإلغاء والجرد وكشف الحساب والوردية العمياء، وصلاحيات السوبر أدمن |
