# تقدم الدفعة 1 (`batch-1-core`)

| الجزء | الحالة | الـ commit | نتيجة البوابة | ملاحظات |
|---|---|---|---|---|
| **1.0 تجهيز** | ✅ تم | `686c631` | `npm run check` ناجح (43 pass, 0 fail, 3 todo) · `tests/acceptance/batch-1.test.mjs` مكتوب ويفشل `404` قبل التنفيذ (SQLite + PGlite) | شمل حفظ الـ 60 ملف (`a0ffc8a`)، حذف 83 ملف غير موصول/قديم (`e85c940`)، إصلاح `D1-R3-1`، وتثبيت `@electric-sql/pglite` |
| **1.1 المعاملات** | ✅ تم | `3c87200` | `npm run check` ناجح (45 pass, 0 fail, 3 todo) · بوابة H2, H3, H4, H5 ناجحة على SQLite وPGlite | `withTransaction`, `money.js`, `validate.js`, `idempotency.js` |
| **1.2 الدخول والصلاحيات** | ✅ تم | `pending` | `npm run check` ناجح (57 pass, 0 fail, 1 todo) · فحص تلقائي لكل مسارات Express (401/403)، صفر `password` في GET، عزل QR العام، وترحيل نسخة `.data` | `authCore.js`, `userAuth.js`, `rbac.js`, `routes/auth.js`, `routes/public.js`, H10 |
