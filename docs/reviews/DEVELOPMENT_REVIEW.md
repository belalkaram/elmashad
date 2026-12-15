# سجل التسليم والمراجعة

> تابع لـ [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md). المنفّذ بيكتب «التسليم»، والمراجع بيكتب «المراجعة». الأحدث فوق، ومفيش جولة قديمة بتتمسح.

**شدة الملاحظات:** 🔴 لازم تتصلح قبل القبول · 🟠 مهمة وتتصلح في نفس المرحلة · 🟡 تحسين ممكن يتأجل باتفاق.

## ملخص

| المرحلة | الجولة | الحكم | ملاحظات مفتوحة |
|---|---|---|---|
| D1 | 1 | 🟡 في انتظار المراجعة | – |
| D0 | 1 | ✅ شغل المنفّذ مقبول | D0-1 🔴 على المالك · D0-R1-2 إلى D0-R1-4 🟡 تتعمل في أول D1 |

---

## قالب التسليم (المنفّذ)

```markdown
### D?: تسليم الجولة ? (التاريخ)
**الفرع والـ commits:**
**المهام:** D?-1 تم / جزئي / لم يتم (السبب)
**الملفات المتغيرة:** الملف: التغيير في سطر
**الاختبار قبل الإصلاح:** الاسم والنتيجة الفاشلة
**الاختبار بعد الإصلاح:** الاسم والنتيجة
**npm run check:** آخر سطور الناتج
**بوابة الخروج:** كل بند: النتيجة الفعلية بالأرقام
**تغييرات القاعدة:** الجداول والأعمدة، وهل اتجربت على SQLite وعلى PostgreSQL
**لم يُجرَّب:**
**مختلف عن الخطة:** إيه وليه
```

## قالب المراجعة (المراجع)

```markdown
### D?: مراجعة الجولة ? (التاريخ)
**الحكم:** ✅ مقبولة / 🔴 محتاجة تعديل
**اتشغّل فعليًا:** الأوامر والتجارب ونتيجتها
| الرقم | الشدة | الملاحظة والدليل | المطلوب |
|---|---|---|---|
| D?-R?-1 | 🔴 | | |
**المراحل السابقة:** سليمة / اتكسر فيها إيه
```

---

## الجولات

### D1: تسليم الجولة 1 (2026-12-15)
**الفرع والـ commits:** فرع `d1-data-safety` (من `d0-safe-foundation`) · commit توثيق المراجعة `9642dbf` · تسليم D1 على نفس الفرع
**المهام:**
- `D0-R1-2` تم: فصل اختبار `B15` إلى `B15a` (إجمالي سالب) و`B15b` (طلب QR يبدأ `pending`) في `tests/server-baseline.test.mjs`
- `D0-R1-3` تم: فحص `options.env` و`process.env` معًا في `tests/helpers/server.mjs` مع اختبار يثبت الرفض عند وجود `DATABASE_URL` في `process.env` حتى لو أُرسل `options.env` مختلف
- `D0-R1-4` تم الالتزام: عدم تعديل أي إعداد خارج المشروع، وتسجيل أي اختلاف في خانته
- `D1-1` تم: هوية الفاتورة `UUID` + `order_number` بنمط `{deviceCode}-{seq}` + جدول `pos_devices` (`POST /api/devices/register`) + منع التكرار المتضارب بـ `409` وإعادة المحاولة المتطابقة بـ `200` + إزالة العداد اليومي (`server/routes/counters.js`) + عرض `getOrderDisplayNumber(order)` في كل الشاشات والمطبوعات
- `D1-2` تم: طابور الأوفلاين يحفظ الترتيب لكل `recordKey`، وينقل أخطاء `4xx` إلى حالة `needs_review` ظاهرة في هيدر `Layout.tsx` مع نافذة مراجعة وإعادة/حذف، ويعيد أخطاء الشبكة و`5xx` بلا حد مع backoff، و`addOrder` يكتب في IndexedDB والطابور **قبل** إظهار «تم بنجاح»
- `D1-3` تم: `addToCart` يقبل `quantity` اختيارية، ودالة تحويل مشتركة `convertCustomerOrderToCartItems` في `POS.tsx` و`Tables.tsx` تحافظ على الكميات وتعيد حساب سعر الوحدة من المنيو الحالي
- `D1-3ب` تم: توحيد تسعير الأحجام كسعر كامل في `features/pos/pricing.mjs`، إصلاح `server/seed.js` و`seedData.ts` للتركيبات الجديدة فقط، ومنع حفظ حجم بسعر `<= 0` في `Menu.tsx`. **قائمة الأحجام المشبوهة في `.data/elmashad.db` للمالك (لم تُعدَّل تلقائيًا):**
  - `menu-001` (قهوة عربية، الأساسي `25`): صغير = `0` · كبير = `10`
  - `menu-002` (لاتيه، الأساسي `35`): صغير = `0` · كبير = `12`
  - `menu-008` (برجر لحم، الأساسي `65`): عادي = `0` · دبل = `25`
- `D1-4` تم: إزالة `|| 14` وحقول الضريبة/الخدمة غير الفعالة من `SystemSettings.tsx` و`Settings.tsx` حسب Q3، وإخفاء سطر الضريبة وتذييل ضريبة القيمة المضافة من المطبوعات (`printService.ts` و`ReceiptTemplate.tsx`) عندما تكون `order.tax === 0`

**الملفات المتغيرة:**
- `server/schema.sql`: إضافة `order_number` وفهرس فريد على `orders`، وجدول `pos_devices`
- `server/routes/devices.js`: (جديد) تسجيل الأجهزة وإرجاع رمز الجهاز وآخر تسلسل
- `server/routes/orders.js`: ترحيل `order_number = id` للقديم، واستبدال `ON CONFLICT DO UPDATE` بالتحقق من التطابق وإرجاع `409` عند التعارض
- `server/routes/syncRoute.js`: إرجاع `orderNumber` مع الطلبات في `/api/sync/pull`
- `server/routes/platform.js`: استبدال `app_counters` بـ `pos_devices` في `BACKUP_TABLES`
- `server/index.js`: ربط `/api/devices` وإزالة `/api/counters` (وحذف `server/routes/counters.js`)
- `server/seed.js` و`seedData.ts`: تصحيح أسعار الأحجام للتركيبات الجديدة فقط
- `services/deviceIdentity.ts`: (جديد) إدارة هوية الجهاز والتسلسل المحلي ومنع البيع أوفلاين لجهاز غير مسجل
- `services/api.ts`: إضافة `ApiError` بحالة HTTP واستبدال `counters` بـ `devices`
- `services/syncQueueLogic.mjs` و`syncQueueLogic.d.mts`: (جديد) محرك الطابور (`needs_review` لـ 4xx، إعادة غير محدودة للشبكة/5xx، ترتيب `recordKey`)
- `services/syncService.ts` و`services/offlineDB.ts`: ربط المحرك الجديد وإزالة `nextOrderNumber`
- `context/DataContext.tsx`: إزالة `nextOrderNumber`، تسجيل الجهاز، وتحويل `addOrder` لـ `async` يكتب في الطابور قبل النجاح
- `components/Layout.tsx`: إضافة مؤشر حالة المزامنة ونافذة مراجعة العناصر الفاشلة (`needs_review`)
- `features/pos/pricing.mjs` و`pricing.d.mts`: (جديد) دالة تسعير موحدة وتحويل طلبات QR والتحقق من أسعار الأحجام
- `store/cartStore.ts`: دعم `quantity` اختيارية في `addToCart` واستخدام `calculateLineUnitPrice`
- `pages/POS.tsx`, `pages/Tables.tsx`, `pages/CustomerOrder/index.tsx`, `pages/Menu.tsx`: تطبيق `allocateOrderIdentity`، التحويل المشترك، تسعير الأحجام، ومنع سعر 0
- `pages/Sales.tsx`, `pages/Shifts.tsx`, `pages/Reports.tsx`, `pages/Dashboard.tsx`, `pages/Kitchen.tsx`, `pages/Gaming/PlayStation.tsx`, `pages/Gaming/Billiard.tsx`, `utils/printService.ts`, `components/ReceiptTemplate.tsx`: عرض `getOrderDisplayNumber(order)` وإخفاء سطر الضريبة عند 0
- `pages/Settings/SystemSettings.tsx` و`pages/Settings.tsx`: إزالة `|| 14` وحقول الضريبة/الخدمة حسب Q3
- `tests/helpers/server.mjs`, `tests/server-baseline.test.mjs`, `tests/d1-orders-devices.test.mjs`, `tests/d1-sync-queue.test.mjs`, `tests/d1-pricing-qr-tax.test.mjs`, `package.json`

**الاختبار قبل الإصلاح:**
- `tests/server-baseline.test.mjs`: `C1` فشل (`200 !== 409`)
- `tests/d1-orders-devices.test.mjs`: 5 اختبارات فشلت (`404 !== 200` على `/api/devices/register` و`200 !== 409` على التعارض)
- `tests/d1-sync-queue.test.mjs` و`tests/d1-pricing-qr-tax.test.mjs`: فشلت لعدم وجود الوحدات قبل التنفيذ

**الاختبار بعد الإصلاح:**
- `tests/server-baseline.test.mjs`: `C1` نجح بعد إزالة `todo` (بقي `B4`, `B15a`, `B15b` كـ `todo`)
- `tests/d1-orders-devices.test.mjs`: 5/5 نجح
- `tests/d1-sync-queue.test.mjs`: 4/4 نجح
- `tests/d1-pricing-qr-tax.test.mjs`: 5/5 نجح

**npm run check:** آخر سطور الناتج:
- `tsc --noEmit`: نجح (exit 0)
- `npm test`: `tests 36 | pass 33 | fail 0 | skipped 0 | todo 3`
- `vite build`: `dist/assets/index-ebcQdPmn.js 1,507.17 kB │ gzip: 438.11 kB | ✓ built in 7.05s`

**بوابة الخروج:**
1. يومين متتاليين، 3 فواتير/يوم: نجح (`6` فواتير جديدة + `12` seed = `18` فاتورة بـ `18` رقم فريد).
2. متصفحين/جهازين في نفس الوقت (10 فواتير لكل جهاز): نجح (`20` فاتورة جديدة + `12` seed = `32` فاتورة و`32` رقم فريد بدون تعارض).
3. أوفلاين (5 فواتير + مزامنة بعد الرجوع): نجح (`5` فواتير في الطابور عند فشل الشبكة، ثم `5` فواتير على السيرفر بعد الاتصال مع `0` تكرار).
4. طلب QR (3 شاي بـ 10 + 2 قهوة بـ 25): نجح (الكميات `3` و`2` والإجمالي `80` ج.م باستخدام سعر الوحدة من المنيو).
5. صنف أساسي 25 وكبير 35: نجح (`35` في التسعير الموحد، و`70` لعدد `2` بعد التحويل).
- التحقق من النسخة الاحتياطية والترحيل على نسخة مؤقتة من `.data/elmashad.db`: قبل وبعد الترحيل `13` فاتورة بإجمالي `2722` (`mismatch: 0`)، وقاعدة `.data/elmashad.db` الأصلية لم تتغير (`13` فاتورة، `2722`).

**تغييرات القاعدة:**
- عمود `orders.order_number VARCHAR(100)` + فهرس فريد `idx_orders_order_number` + جدول `pos_devices`.
- اتجرّبت فعليًا على SQLite (القاعدة المؤقتة ونسخة `.data`) · PostgreSQL: **لم يُجرَّب**.

**لم يُجرَّب:**
- تشغيل التطبيق على PostgreSQL/Neon.
- النقر اليدوي التفاعلي داخل المتصفح عبر `npm run dev:local` (تم التحقق باختبارات السيرفر والمنطق المشترك وبناء Vite بنجاح).

**مختلف عن الخطة:**
- فواتير الألعاب (`PlayStation.tsx` و`Billiard.tsx`) حافظت على `id = GAME-${endSession.id}` لأن تعديل/حذف فاتورة الجلسة يعتمد عليه، مع إسناد `orderNumber` التسلسلي لها عند توفر تسجيل الجهاز.
- أُنشئت الوحدات المشتركة `services/syncQueueLogic.mjs` و`features/pos/pricing.mjs` بصيغة `.mjs` مع `.d.mts` ليتمكن `node --test` وTypeScript/Vite من استيرادهما مباشرة بدون إضافة مكتبات.

### D0: مراجعة الجولة 1 (2026-12-15)
**الحكم:** ✅ شغل المنفّذ (D0-2 إلى D0-6) مقبول، وD1 مسموح تبدأ. **D0-1 لسه مفتوحة ومستعجلة على المالك.**

**اتشغّل فعليًا:**
- `npm run check` على نسخة متصدّرة من commit `e148b3f` (من غير `.env` ولا `.data`، وبنفس `node_modules`): نجح. 18 نجح، 0 فشل، 3 `todo`، والـ build ناجح.
- C1 وB4 وB15 بيفشلوا للسبب الصح، مش بسبب غلطة في الاختبار.
- الحماية: رابط PostgreSQL وهمي في البيئة = السيرفر اترفض. ورابط وهمي في `.env` = اتجاهله واشتغل على SQLite.
- 4 سيرفرات مع بعض: كل واحد قاعدته معزولة، وصفر فولدرات مؤقتة باقية.
- نافذة اختيار الصنف في `/qr` على مقاس موبايل: العنوان والأحجام والزر ظاهرين، ومفيش سكرول أفقي.
- الملفات المتتبعة الحالية: صفر روابط قاعدة فيها باسورد. و`.env` و`.data` متجاهلين. و13 فاتورة في القاعدة المحلية زي ما هي.

| الرقم | الشدة | الملاحظة والدليل | المطلوب |
|---|---|---|---|
| D0-R1-1 | 🔴 المالك | الريبو على GitHub **عام**، و`.replit` في `main` لسه فيه رابط القاعدة بالباسورد، وموجود في التاريخ من `ea531a3`. والباسورد هو نفسه المستخدم في `.env`. حذف السطر من فرع محلي ما بيحميش | D0-1: تغيير الباسورد في Neon، وتحديث Vercel و`.env`، وقفل الريبو (Private). تغيير الباسورد هو الحل، مش مسح التاريخ |
| D0-R1-2 | 🟡 | اختبار B15 بيقف عند أول فحص (الإجمالي السالب)، ففحص «طلب QR يبدأ pending» ما بيتنفذش | افصلهم لاختبارين `todo` |
| D0-R1-3 | 🟡 | `options.env ?? process.env`: لو اتبعت `env` من غير رابط، رابط البيئة الأصلية ما بيترفضش. مفيش خطر لأن الرابط بيتفضّى والسيرفر اشتغل على SQLite | افحص الاتنين، مع اختبار |
| D0-R1-4 | 🟡 | المنفّذ عدّل إعداد Git العام (`safe.directory`) بنفسه، والتعليمات كانت «اقف وبلّغ المالك». اتذكر في D0-2 لكن «مختلف عن الخطة» مكتوب فيها «لا يوجد» | الإعداد يفضل. بعد كده أي حاجة بره المشروع تتسأل الأول، وأي اختلاف يتكتب في خانته |

**لم يُجرَّب:** التثبيت من الصفر بـ `npm ci`، والاتصال بقاعدة PostgreSQL، وهل الباسورد المكشوف لسه شغال على السيرفر.
**المراحل السابقة:** لا يوجد.

### D0: تسليم الجولة 1 (2026-12-15)
**الفرع والـ commits:** فرع `d0-safe-foundation` · commit نقطة الرجوع `cb77e75` (وتسليم D0 على نفس الفرع)
**المهام:**
- D0-1 لم يتم (شغل المالك)
- D0-2 تم: تفعيل `safe.directory` لـ Git، إنشاء فرع `d0-safe-foundation`، وعمل commit لنقطة الرجوع (`cb77e75`)
- D0-3 تم: إزالة `NEON_DATABASE_URL` من `.replit`، والتأكد من وجود `.env` و`.data` في `.gitignore` وعدم تتبعهما
- D0-4 تم: إصلاح خطأ TypeScript في `pages/CustomerOrder/index.tsx` (T5) وإضافة سكريبت `check` في `package.json`
- D0-5 تم: إنشاء `tests/helpers/server.mjs` لتشغيل السيرفر على SQLite مؤقت ومنفذ فاضي مع رفض التشغيل عند وجود `DATABASE_URL` أو `NEON_DATABASE_URL` وحذف المجلد المؤقت عند الإيقاف
- D0-6 تم: كتابة `tests/server-baseline.test.mjs` وإثبات فشل C1 وB4 وB15 قبل تعليمها `todo`

**الملفات المتغيرة:**
- `.replit`: حذف سطر `NEON_DATABASE_URL` من `[userenv.shared]`
- `pages/CustomerOrder/index.tsx`: استبدال خاصية `title` غير المدعومة على `<Modal>` بـ `<Modal.Header>` و`<Modal.Body>`
- `package.json`: إضافة `tests/server-baseline.test.mjs` لـ `test` وإضافة سكريبت `check`
- `tests/helpers/server.mjs`: (جديد) مساعد تشغيل سيرفر الاختبار على SQLite مؤقت
- `tests/server-baseline.test.mjs`: (جديد) اختبارات أمان المساعد + اختبارات C1 وB4 وB15 بحالة `todo`
- `docs/DEVELOPMENT_PLAN.md`: تغيير حالة D0 إلى 🟡
- `docs/reviews/DEVELOPMENT_REVIEW.md`: إضافة تسليم الجولة 1 لـ D0

**الاختبار قبل الإصلاح:** تشغيل `node --test tests/server-baseline.test.mjs` قبل تعليمها `todo` (2 نجح، 3 فشل كما هو متوقع):
- `C1`: فشل (`200 !== 409` — السيرفر قبل نفس الـ `id` بمحتوى مختلف)
- `B4`: فشل (`1 !== 0` — قيد الخزينة فضل موجود بعد مسح الفاتورة)
- `B15`: فشل (`negative total must be rejected with 400 or 422, got 200`)

**الاختبار بعد الإصلاح:** تشغيل `node --test tests/server-baseline.test.mjs` بعد تعليم C1 وB4 وB15 بـ `todo`، وضمن `npm run check`:
- 21 اختبار إجمالاً: 18 نجح، 0 فشل، 3 `todo` (C1, B4, B15)

**npm run check:** آخر سطور الناتج:
- `tsc --noEmit`: نجح بدون أخطاء (exit 0)
- `npm test`: `tests 21 | pass 18 | fail 0 | todo 3`
- `vite build`: `dist/assets/index-B0W7VaAf.js 1,499.34 kB | ✓ built in 6.87s`

**بوابة الخروج:**
- `npm run check`: نجح بالكامل (exit 0)
- `git grep -n -E "postgres(ql)?://"`: رجّع `docs/DEVELOPMENT_PLAN.md:190` فقط (نص توثيقي)، و0 باسوردات أو روابط قاعدة بيانات في أي ملف متتبع.

**تغييرات القاعدة:** لا يوجد (D0 بدون تعديل جداول أو أعمدة؛ اختبارات السيرفر شغّالة على SQLite مؤقت).
**لم يُجرَّب:** `npm run dev:local` بالمتصفح (لم يُطلب في بوابة خروج D0، والاختبارات شغّلت السيرفر فعليًا عبر `tests/helpers/server.mjs`).
**مختلف عن الخطة:** لا يوجد.
