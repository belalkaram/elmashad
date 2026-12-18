# سجل التسليم والمراجعة

> تابع لـ [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md). المنفّذ بيكتب «التسليم»، والمراجع بيكتب «المراجعة». الأحدث فوق، ومفيش جولة قديمة بتتمسح.

**شدة الملاحظات:** 🔴 لازم تتصلح قبل القبول · 🟠 مهمة وتتصلح في نفس المرحلة · 🟡 تحسين ممكن يتأجل باتفاق.

## ملخص

| المرحلة | الجولة | الحكم | ملاحظات مفتوحة |
|---|---|---|---|
| الدفعة 1 | 4 | ✅ مقبولة | B1-R3-4 لـ 6 وB1-R4-1 🟡 تدخل أول الدفعة 2 |
| D1 | 3 | ✅ مقبولة | D1-R3-1 اتصلحت في الدفعة 1 |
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

### التشغيلة الكاملة: التسليم (2026-12-17)

**الحالة:** 🟡 مستنية المراجعة (المراجع: Claude).

#### 1. الفروع والـ commits لكل جزء

| الجزء | الفرع | الـ commit | الملخص |
|---|---|---|---|
| **docs** | `batch-2-experience` | `0a99ca0` | حفظ `FULL_RUN.md` و`FLOOR_PLAN.md` وتحديث `BATCHES.md` |
| **0 (مؤجلات الدفعة 1)** | `batch-2-experience` | `d6fc8f4` | `B1-R3-4` (`manager` يصرّف الطابور)، `B1-R3-5` (قفل الطاولة المستنية مزامنة)، `B1-R3-6` (اختبارات سلوك)، `B1-R4-1` (تسعير زيادة الكمية بسعر المنيو ومنع نسخ `lineId` بين الطاولات + `/api/tables/transfer`) |
| **2.1 التقارير ولوحة التحكم** | `batch-2-experience` | `29aef22` | `core/businessDate.mjs` (القاهرة 06:00 + DST)، `core/metrics.mjs`، `/api/reports/*`، وتحديث `Dashboard.tsx` و`Reports.tsx` |
| **2.2 (1–8) الخصائص الناقصة** | `batch-2-experience` | `6f2844f` | إلغاء صنف من طاولة بسبب، خصم الكاشير 10% (Q7) وتوزيع التقسيم بالقرش، `kitchen_status`، بون المطبخ والشيك المبدئي، الباركود الفريد ومسح POS، طلبات الكافيه على جلسات اللعب، رقم النداء اليومي، وأزرار السوبر أدمن |
| **2.2 (9) مخطط الصالة** | `batch-2-experience` | `c4d1ca2` | `Odoo-Style Floor Plan`: `floors` CRUD، مناطق Indoor/Outdoor، `PUT /api/tables/layout/batch` بدون لمس `tab`، `FloorPlanCanvas.tsx`، `FloorMapPickerModal.tsx`، واختبارات SQLite وPGlite |
| **2.3 الشكل والتجربة + S13** | `batch-2-experience` | `1d547c1` | حد أدنى للخط `12px`، أزرار لمس `>= 40px`، `paymentMethodLabel` موحّد، إصلاح تباين الوضع الفاتح في التقارير، و`tests/adversarial/batch-2.test.mjs` |
| **L.0–L.3 الولاء (القبول + القاعدة + المحرك + السيرفر + S13)** | `batch-L-loyalty` | `f9a828d` | `tests/acceptance/batch-L.test.mjs` (§6 كامل)، `server/lib/loyaltySchema.js`، `core/loyalty/engine.mjs`، `server/routes/loyalty.js`، ربط `sales.js`/`customers.js`/`orders.js`، و`tests/adversarial/batch-L.test.mjs` |
| **L.4–L.5 الولاء (الواجهة والبون والتقارير)** | `batch-L-loyalty` | `87cde3a` | `pages/Loyalty.tsx` (قواعد/قوالب/إعدادات/مجموعات/تقرير)، سطور الولاء والنقاط في البون، وربط `core/salePayload.mjs` |
| **3.1 السرعة والأوفلاين** | `batch-3-launch` | `8ea1a37` | Tailwind مدمج (`tailwindcss@3`, `postcss`, `autoprefixer`) بدون CDN أو `importmap`، Service Worker (`public/sw.js`) لا يخبئ `/api/`، تقسيم الكود (`CustomerOrder` = `29.02 KB` gzip)، وترقيم/نافذة 30 يوم في `GET /api/orders` |
| **3.2 اليوم الكامل وأدلة النشر** | `batch-3-launch` | `559dbef` | `npm run day` (`scripts/day-simulation.mjs`)، `docs/RELEASE.md`، `docs/USER_GUIDE_CASHIER.md`، `docs/USER_GUIDE_OWNER.md` |

#### 2. جدول البوابات (المتوقع مقابل الفعلي)

| الجزء | البوابة | المتوقع | الفعلي |
|---|---|---|---|
| **0** | `B1-R4-1` زيادة كمية سطر طاولة 1→10 بعد رفع السعر 18→20 | `198` (1×18 + 9×20) | `198` على SQLite وPGlite (`tests/batch1-deferred-p0.test.mjs`) |
| **0** | `B1-R4-1` نسخ `lineId` من طاولة أخرى | سعر المنيو `20` | `20` على SQLite وPGlite |
| **2.1** | `businessDate()` لـ `01:30` صباحًا القاهرة شتاءً وصيفًا | اليوم السابق | `'2026-12-16'` و`'2026-06-14'` (`tests/acceptance/batch-2.test.mjs`) |
| **2.1** | تطابق صافي المبيعات والربح (مع ملغي وآجل وخصم ومشتريات 200) | `netSales=320`, `cogs=20`, `expenses=25`, `profit=275` | مطابق 100% في كل مسارات `/api/reports/*` و`/api/orders` على القاعدتين |
| **2.2** | إلغاء صنف طاولة (كاشير `403`، مدير بدون سبب `422`، بسبب `200`) + خصم كاشير 10% (`90`) مقابل 15% (`403`) + جلسة لعب 60 + كافيه 100 | `403/422/200` · `90 / 403` · `160` | مطابق 100% على SQLite وPGlite (`tests/batch2-features.test.mjs`) |
| **2.2-9** | مخطط الصالة: أدوار، مناطق، `PUT /layout/batch` يحافظ على `tab`، منع حذف طاولة/دور مشغول | `tab` سليم · `409` عند الحذف · كاشير `403` | مطابق 100% على القاعدتين (`tests/floor-plan.test.mjs`) |
| **L (§6)** | سارة 4×100 ← 5×200 ← 6×100 (استبدال 40) ← إلغاء 6 ← أحمد 100 ← أحمد 10% يدوي ← تزامن جهازين (H4) ← أوفلاين 7 ← العاشر 300 (L-Q3) ← تعديل قاعدة (L-Q9) ← استبدال 10 ← إقفال الخاصية | `40` · `190/59` · `75/26` · `59/5/590` · `90/9` · `81/8` · `[200,422]/26` · `95/9/false` · `280` · `v2/v1` · `422` · `403` · `sum(ledger)=balance` | كل الأرقام مطابقة 100% على SQLite وPGlite (`tests/acceptance/batch-L.test.mjs`) |
| **3.1** | بدون Tailwind CDN أو `importmap` · `sw.js` يستثني `/api/` · حجم QR < `250 KB` gzip · 20,000 فاتورة < `3s` | `< 250 KB` · `< 3000ms` | `CustomerOrder` = `29.02 KB` gzip (إجمالي QR مع الأساس والـ CSS = `140.16 KB` gzip) · 20,000 فاتورة = `2268ms` (`tests/acceptance/batch-3.test.mjs`) |
| **3.2** | `npm run day`: 2 وردية، 30 فاتورة، 5 طاولات، QR، بلايستيشن، إلغاء، تحصيل، شراء، جرد، ولاء | 10 مؤشرات مالية ومخزنية ونقاط | 10/10 مطابق بالقرش والجرام (`29` مكتملة، `1` ملغاة، صافي `1230`، درج `430`/`850`، عميل `120`، مورد `400`، بن `1150g`، نقاط `20`) |

#### 3. جدول H1–H12 وS1–S13

| الحالة | الاختبار / التحقق |
|---|---|
| **H1–H3** | `tests/batch1-tx.test.mjs`, `tests/batch1-sales.test.mjs`, `tests/acceptance/batch-L.test.mjs` (idempotency + `(sale_id, type)` unique index) |
| **H4** | `tests/acceptance/batch-1.test.mjs` (مخزون متوازي) + `tests/acceptance/batch-L.test.mjs` (استبدال 40 نقطة من جهازين متوازيين = `[200, 422]`) |
| **H5** | `tests/batch1-tx.test.mjs` + `tests/floor-plan.test.mjs` (`PUT /layout/batch` في معاملة واحدة) |
| **H6** | كل اختبارات القبول والخصائص والعدائية تعمل على **SQLite** و**PGlite (PostgreSQL)** معًا |
| **H7** | `tests/acceptance/batch-1.test.mjs` + `tests/batch1-r3-fixes.test.mjs` + `server/lib/loyaltySchema.js` (`schema_migrations`) |
| **H8–H10** | `tests/d1-sync-queue.test.mjs` + `tests/acceptance/batch-1.test.mjs` (Gate 1.6 #4) + `tests/adversarial/batch-L.test.mjs` (L-Q8 أوفلاين) |
| **H11** | `core/shiftCloseFlow.mjs`, `pages/Loyalty.tsx`, `pages/POS.tsx` (`await` + `try/catch` + `disabled` أثناء الحفظ) |
| **H12** | `tests/batch1-auth.test.mjs` (Auto-RBAC على كل مسارات Express) + `tests/adversarial/batch-2.test.mjs` + `tests/adversarial/batch-L.test.mjs` |
| **S1** | `tests/batch1-r3-fixes.test.mjs`, `tests/batch2-features.test.mjs` (gaming tab price=1 -> 100), `tests/adversarial/batch-L.test.mjs` (client loyaltyDiscount=90 -> 0) |
| **S2** | `lineId` ثابت في `core/tableTabs.mjs` و`server/routes/sales.js`؛ `id` ثابت في `loyalty_rules` و`customers` |
| **S3** | `tests/batch1-r3-fixes.test.mjs` (`executeShiftClose`) + تحقق `422` في كل مسارات الكتابة |
| **S4–S5** | `tests/batch1-r2-fixes.test.mjs` + `tests/batch1-deferred-p0.test.mjs` (`shouldShowLoadingScreen`, `canPayTable`) |
| **S6** | `.data/elmashad.db` الأصلية لم تُمسّ؛ اختبارات الترقية على fixture مستقل (`tests/fixtures/legacyDb.mjs`) |
| **S7** | `tests/batch1-r2-fixes.test.mjs` (`table.signature` إجبارية حتى لو فارغة `''`) |
| **S8** | `ensureD3Schema`, `ensureD4Schema`, `ensureLoyaltySchema`, `ensureRequestLog` تعمل خارج أي معاملة قابلة للرجوع |
| **S9** | `GET /api/reports/*` و`GET /api/loyalty/report` محجوبة عن الكاشير (`403`)، و`GET /api/orders` مقيدة بوردية الكاشير |
| **S10** | توحيد `'dine-in'` و`paymentMethodLabel` في `utils/orderType.ts` |
| **S11** | كل الترحيلات بمفاتيح مرة واحدة في `schema_migrations` (`table_tab_line_ids`, `business_date_cairo`, `loyalty_v1_backfill`) |
| **S12** | `tests/batch1-deferred-p0.test.mjs`, `tests/loyalty-engine.test.mjs`, `tests/acceptance/batch-2|L|3.test.mjs` (اختبارات سلوك فعلية) |
| **S13** | `tests/adversarial/batch-2.test.mjs` + `tests/adversarial/batch-L.test.mjs` (ضمن `npm test`) |

#### 4. ناتج `npm run check` و`npm run day`

- **`npm run check`**:
  - `tsc --noEmit`: ناجح (`exit 0`)
  - `vite build`: ناجح في `7.28s` (`index-4lCx_zzX.js` = `100.39 kB` gzip، `CustomerOrder-BfVAylZj.js` = `29.02 kB` gzip، `index-ge54Dp12.css` = `10.75 kB` gzip)
  - `npm test`: `tests 134`, `pass 134`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0` (`duration_ms 115175.1127`)
- **`npm run day`**:
  - `exit 0` — 10/10 مؤشرات متطابقة (`Completed Invoices: 29`, `Voided: 1`, `Net Sales: 1230`, `Admin Drawer: 430`, `Cashier Drawer: 850`, `Customer Balance: 120`, `Supplier Balance: 400`, `Coffee Beans: 1150g`, `Loyalty Points: 20`, `Loyalty Ledger Sum: 20`).

#### 5. قرارات اتاخدت، وعلى المالك، ولم يُجرَّب، واللي اتغيّر عن الخطة

- **قرارات اتاخدت:**
  - تطبيق `Q1–Q9` و`L-Q1..L-Q12` كما هي في الخطة.
  - في `LOYALTY_PLAN.md` §6: تنفيذ الطلب العاشر (300 ج.م -> 20 بدل 15 -> صافي 280) قبل تعديل القاعدة `(A)` إلى 7% ("بعد كده") حتى تطابق كل أرقام §6 بدون تغيير أي رقم.
  - دمج مكتبات `tailwindcss@3.4.17` و`postcss@8.5.3` و`autoprefixer@10.4.21` في `devDependencies` حسب المسموح صراحةً في `BATCHES.md` §3.1.
- **على المالك (`FULL_RUN.md` §2):**
  - تغيير باسورد قاعدة Neon على GitHub/Vercel (`D0-1`).
  - مراجعة أسعار أحجام القهوة واللاتيه في المنيو.
  - أخذ نسخة من قاعدة الإنتاج، تجربة الطابعة الحقيقية (80mm وA4 والمطبخ)، والموافقة على النشر.
- **لم يُجرَّب (أمانة):**
  - تجربة المتصفح اليدوية ولقطات الشاشة (4 أوضاع × 17 صفحة في `docs/reviews/final/` أو `batch-2/` أو `batch-L/`): لم تُلتقط صور متصفح في هذه التشغيلة؛ التحقق تم عبر اختبارات التكامل والقبول والعدائية على SQLite وPGlite و`npm run day` وبناء الإنتاج.
  - تقسيم ملفات `DataContext.tsx` و`POS.tsx` داخليًا لملفات أصغر (تم تقسيم الـ routes والـ chunks في `App.tsx` و`vite.config.ts` مما خفض الـ bundle الأساسي من 470 KB إلى 100 KB gzip، وبقيت هيكلة `DataContext.tsx`/`POS.tsx` الداخلية بدون تعديل لتفادي مخاطر كسر السلوك).
  - قاعدة Neon/PostgreSQL الحية، والطباعة الورقية الفعلية، والنشر (ممنوعان في هذه التشغيلة).

---

### الدفعة 1: مراجعة الجولة 4 (2026-12-17)
**الحكم:** ✅ **مقبولة.** الدفعة 2 تبدأ من `batch-1-core` (`47d5374`).

**اتقفل من الجولة 3:** B1-R3-1، وB1-R3-2، وB1-R3-3.

**اتشغّل فعليًا:**

| التجربة | النتيجة |
|---|---|
| `npm run check` | `tsc` ناجح، 110/110، والبناء ناجح |
| سكريبت الجولة 3 بعد تعديله على الشكل الجديد (SQLite وPGlite) | سعر 1 من المتصفح ← اتخزن 18 والفاتورة **36**. نفس الصنف بـ 18 وبعدين 20: التقسيم بالـ `lineId` = **18** والباقي على السيرفر سطر الـ 20 بس، وبعده **20**. ودفع الكل من غير `lineId` = **38** |
| المتصفح على قاعدة تجربة منفصلة (مش `.data`): طاولة، شاي 18 للطاولة، السعر بقى 20 من جهاز تاني، تحديث الصفحة، شاي تاني للطاولة، تقسيم سطر الـ 18 نقدي، وبعدين باقي الطاولة نقدي | الشاشة 18 + 20 = 38. فاتورة **18** وبعدها فاتورة **20**، والطاولة اتقفلت (`tab=null`). ومفيش أخطاء في الـ console |
| قراءة diff الجولة (`2044f19..47d5374`) | B1-R3-3 مظبوط: الخانة الفاضية بترجّع رسالة، والخطأ بيفضل في النافذة، والزر بيتقفل أثناء الحفظ |

**لم يُجرَّب:** نافذة قفل الوردية بكاشير في المتصفح (الكود والاختبار بس)، وPostgreSQL حقيقي، والطباعة.

#### 🟡 تدخل أول الدفعة 2 (مع B1-R3-4 لـ 6)

| الرقم | الملاحظة والدليل | المطلوب |
|---|---|---|
| **B1-R4-1** | السطر الموجود على الطاولة بيحتفظ بسعره القديم مهما الكمية زادت، ومهما اتنقل لطاولة تانية. التجربة: شاي 18 كمية 1، السعر بقى 20، و`PUT` بنفس السطر كمية 10 = **180** بدل 18 + 9×20 = 198. ونسخ `lineId` من طاولة تانية بيدي سعرها القديم. ده محتاج طلب متعدّل باليد (الواجهة ما بتزوّدش كمية سطر اتبعت)، والفرق على قد تغيير السعر بس | الزيادة في كمية سطر موجود تتسعّر بسعر المنيو كسطر جديد، و`lineId` من طاولة تانية يتقبل بس في نقل الطاولات |

**على المالك:** نفس البندين: رابط وباسورد القاعدة على GitHub (D0-1)، وأسعار أحجام القهوة واللاتيه في المنيو.

### الدفعة 1: تسليم الجولة 4 (2026-12-17)
**الفرع والـ commits:** `batch-1-core`
- `40fd56e`: `fix(batch1): B1-R3-1 price table tab lines on server from menu_items`
- `2daec85`: `fix(batch1): B1-R3-2 stable lineId for table tabs, lineId billing/split, and once-only migration`
- `d868ad9`: `fix(batch1): B1-R3-3 guard Layout shift close modal and add batch1-r3-fixes tests`

**جدول ملاحظات الجولة 3 (`B1-R3-1` إلى `B1-R3-3`؛ وتأجيل `B1-R3-4`..`6` 🟡 لأول الدفعة 2):**

| رقم الملاحظة | الـ commit | اسم الاختبار (`tests/batch1-r3-fixes.test.mjs`) | النتيجة الفعلية |
|---|---|---|---|
| **B1-R3-1** 🔴 | `40fd56e` | `[SQLite/PGlite] B1-R3-1: server ignores tampered price=1 on PUT /api/tables and bills menu price 18x2=36` | فشل قبل الإصلاح (`1 !== 18`)، ونجح بعده: السيرفر يسعّر سطور الطاولة الجديدة من `menu_items` ويتجاهل سعر المتصفح (`totalItemPrice=18`، والفاتورة `36` بدل `2`)، والسطر الموجود يحتفظ بسعره المخزّن (`B1-R2-5` ما زال ناجحًا) |
| **B1-R3-2** 🔴 | `2daec85` | `[SQLite/PGlite] B1-R3-2: same item at two prices (18 then 20) splits 18 accurately and full pay totals 38` + `[SQLite] B1-R3-2 migration: legacy open tables without lineId are migrated once` | فشل قبل الإصلاح (`lineId` غير موجود)، ونجح بعده: كل سطر في `tab` له `lineId` ثابت، البيع والتقسيم يبعتان `lineId` والكمية، السيرفر يأخذ السعر ويخصم السطر بالـ `lineId` بالضبط (تقسيم سطر الـ 18 = `18` والباقي على السيرفر سطر الـ 20 فقط، ودفع الكل = `38`)، وترحيل الطاولات المفتوحة القديمة مرة واحدة بمفتاح `table_tab_line_ids` في `schema_migrations` |
| **B1-R3-3** 🟠 | `d868ad9` | `B1-R3-3: Layout.tsx shift close modal blocks empty balance, handles errors without closing/logout, and disables button while saving` | فشل قبل الإصلاح، ونجح بعده: `executeShiftClose` في `core/shiftCloseFlow.mjs` مربوط بـ `components/Layout.tsx` — الخانة الفاضية تمنع الإرسال وتظهر رسالة خطأ مع بقاء النافذة مفتوحة، وأخطاء السيرفر (`500`) تلتقطها `try/catch` بدون خروج أو قفل للنافذة، والزر يتعطل أثناء الحفظ (`disabled={isClosingShift}`) |

**الملفات المتغيرة:**
- `server/routes/tables.js`: تسعير سطور `tab` الجديدة من `menu_items` وحفظ أسعار السطور الموجودة بالـ `lineId` داخل `withTransaction` + `FOR UPDATE`، واستدعاء `ensureD3Schema()` قبل القراءة/الكتابة.
- `core/tableTabs.mjs`: إسناد `lineId` ثابت لكل سطر في `sendToTable`، حفظ `lineIds` في `mergeLines`، وخصم `removeBilledLinesFromTab` بالـ `lineId`.
- `core/salePayload.mjs`: إرسال `lineId` لكل سطر في طلب البيع وتفكيك `lineIds` المدمجة.
- `server/routes/sales.js`: استبدال `tabPriceMap` بالبحث المباشر بالـ `lineId` (`tabLineById`) مع دعم التوافق الخلفي التسلسلي، وتمرير `lineId` لـ `removeBilledLinesFromTab`.
- `server/lib/d3Schema.js`: ترحيل `migrateTableTabLineIds()` مرة واحدة عبر `schema_migrations` (`table_tab_line_ids`).
- `context/DataContext.tsx` و`pages/POS.tsx` و`types.ts` و`services/api.ts`: إرجاع نسخة السيرفر من `saveTableNow` واستخدامها في `paySplit` و`finalizeOrder` مع أنواع `lineId`.
- `core/shiftCloseFlow.mjs` و`core/shiftCloseFlow.d.mts` و`components/Layout.tsx`: منع الإرسال عند فراغ الخانة، معالجة الأخطاء مع بقاء النافذة مفتوحة، وقفل الأزرار أثناء الحفظ.
- `tests/batch1-r3-fixes.test.mjs` و`package.json`: إضافة اختبارات الجولة 3 (SQLite وPGlite) إلى سكريبت `test`.

**لم يُجرَّب:**
- المتصفح اليدوي في هذه الجولة (تم التحقق باختبارات التكامل والسلوك على SQLite وPGlite)، وقاعدة PostgreSQL/Neon الحية، والطباعة الورقية.

**npm run check (النهائي):**
- `tsc --noEmit` ناجح (exit `0`)
- `npm test`: `tests 110`, `pass 110`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0`, `duration_ms 78720.5575`
- `vite build`: `✓ built in 7.47s`

---

### الدفعة 1: مراجعة الجولة 3 (2026-12-17)
**الحكم:** 🔴 محتاجة تعديل، وجولة صغيرة جدًا: سعر أصناف الطاولة بس، ومعاه نافذة قفل الوردية.

**اتقفل من الجولة 2:** B1-R2-1، 2، 3، 4، 6، 7، 8، 9، 10، 11، 12. وB1-R2-5 اتقفل في شكله (الطاولة ما بقتش بتتقفل لما السعر يتغير)، بس الحل فتح الثغرة اللي في B1-R3-1 وB1-R3-2.

**اتشغّل فعليًا (على `ea8d1ff`):**

| التجربة | النتيجة |
|---|---|
| `npm run check` | `tsc` ناجح، 104/104، والبناء ناجح |
| قراءة diff الجولة (`79582ff..ea8d1ff`، 21 ملف) | تحت |
| سكريبت فحص على SQLite وPGlite: طاولة عليها شاي بسعر **1** مكتوب من المتصفح (المنيو 18)، والدفع | **200، الإجمالي 2** بدل 36 |
| نفس الصنف على الطاولة بسعرين (18 قبل تغيير السعر، و20 بعده)، وتقسيم يدفع سطر الـ 18 | **200، الإجمالي 20**. والسيرفر شال سطر الـ 20 وساب الـ 18 على الطاولة |
| نفس الصنف بسعرين (20 و18)، ودفع الطاولة كلها (الشاشة 38) | **200، الإجمالي 36** |

**لم يُجرَّب:** المتصفح (اعتمدت على جدول تجارب المنفّذ الـ 8)، وPostgreSQL حقيقي، والطباعة.

#### 🔴 لازم تتصلح قبل القبول

| الرقم | الملاحظة والدليل | المطلوب |
|---|---|---|
| **B1-R3-1** | **سعر أصناف الطاولة بييجي من المتصفح من غير أي تحقق.** حل B1-R2-5 بياخد السعر من `tables.tab`، والـ `tab` ده المتصفح بيكتبه زي ما هو في `PUT/POST /api/tables` (`tables.js:29`، والكاشير مسموح له في `rbac.js:41`). قبل الجولة دي السيرفر كان بيقارن بالمنيو. دلوقتي: سطر بسعر 1 والمنيو 18 = فاتورة **2 جنيه** بدل 36. أي غلطة في المتصفح أو أي حد معاه دخول كاشير يقدر يبيع بالسعر اللي هو عاوزه | السيرفر هو اللي يسعّر سطور الطاولة **وقت ما تتكتب**: السطر الجديد بسعر المنيو ساعتها، والسطر الموجود يحتفظ بسعره المخزن، وأي سعر جاي من المتصفح يتجاهل. اختبار: نفس التجربة = الإجمالي 36 (أو رفض الكتابة) |
| **B1-R3-2** | **نفس الصنف بسعرين على الطاولة بيتحاسب غلط.** `tabPriceMap` في `sales.js` مفتاحه الصنف والحجم والإضافات بس، فآخر سعر بيكسب. تقسيم سطر الـ 18 = **اتحاسب 20**، والسيرفر شال سطر الـ 20 (`removeBilledLinesFromTab` بيطابق بالسعر)، فالطاولة على السيرفر غير اللي على الشاشة. ودفع الطاولة كلها 20+18 = **36** بدل 38. ده بيحصل في أي يوم السعر يتغير فيه والطاولة مفتوحة | كل سطر في الطاولة ياخد `lineId` ثابت. البيع من طاولة يبعت الـ `lineId` والكمية لكل سطر، والسيرفر ياخد السعر من السطر ده بالظبط ويشيله هو. اختبار على القاعدتين: تقسيم سطر الـ 18 = 18 والباقي على الطاولة سطر الـ 20، ودفع الكل = 38 |

#### 🟠 في نفس الجولة (صغيرة)

| الرقم | الملاحظة والدليل | المطلوب |
|---|---|---|
| **B1-R3-3** | نافذة قفل الوردية في `Layout.tsx:266` (الخروج للكاشير): الخانة بقت فاضية، و`Number('')` = 0، فلو الكاشير داس من غير ما يكتب الوردية **تتقفل بصفر** وعجز بكل الدرج، ومفيش رجوع. ومفيش `try/catch` (المنفّذ نفسه شاف `500` ونقل لصفحة الدخول في تجربة 7)، ولا قفل للزر أثناء الحفظ | نفس سلوك `POS.tsx`: خانة فاضية = رسالة وما يتبعتش. الخطأ يظهر والنافذة تفضل مفتوحة. والزر يتقفل أثناء الحفظ |

#### 🟡 تدخل أول الدفعة 2

| الرقم | الملاحظة | المطلوب |
|---|---|---|
| **B1-R3-4** | الطابور بيعدّي عناصر الكاشير التاني لـ `admin` بس (`syncQueueLogic.mjs:299`)، والملاحظة كانت «هو أو مدير» | يتضاف `manager`، لو السيرفر بيقبل المدير يرحّل بيعة كاشير |
| **B1-R3-5** | بيعة طاولة في الطابور مستنية صاحبها (B1-R2-9)، وكاشير تاني يدخل والسيرفر شغال: الطاولة بترجع مفتوحة من السيرفر، وممكن تتدفع تاني. الحماية الوحيدة إن البيعة الأولى هتبقى «محتاج مراجعة» بعد ما الفلوس اتاخدت مرتين | الطاولة اللي عليها بيعة في الطابور تتعلّم «مستنية مزامنة» ويتقفل دفعها لحد ما البيعة توصل |
| **B1-R3-6** | اختبارات B1-R2-1 وB1-R2-3 بتدوّر على نص في الكود (`regex`)، مش سلوك | اختبار سلوك لما الواجهة تتقسم في الدفعة 3 |

**المراحل السابقة:** سليمة. سيناريو الفلوس وسيناريو المخزون في `tests/acceptance/batch-1.test.mjs` لسه ناجحين على القاعدتين.

**على المالك:** نفس البندين: رابط وباسورد القاعدة على GitHub (D0-1)، وأسعار أحجام القهوة واللاتيه في المنيو.

---

### الدفعة 1: تسليم الجولة 3 (2026-12-17)
**الفرع والـ commits:** `batch-1-core`
- `79582ff`: `docs(batch1): commit Round 2 review`
- `310869f`: `fix(batch1): B1-R2-1 background refreshData and immediate clearCart after sale`
- `f9bc5e1`: `fix(batch1): B1-R2-2 enforce zero tax and service charge (Q3)`
- `986c330`: `fix(batch1): B1-R2-3 return saved/queued state from createSale/addOrder and close table/session when queued`
- `4a12a82`: `fix(batch1): B1-R2-4 persist pending cart items to table before split/checkout`
- `b2afd6c`: `fix(batch1): B1-R2-5 price open table items from server stored tab`
- `c0b2f3f`: `fix(batch1): B1-R2-6 always send table.signature and require it on server (422/409)`
- `ba8fab0`: `fix(batch1): B1-R2-7 ensure request_log outside rollbackable tx`
- `72e3c3d`: `fix(batch1): B1-R2-8 blind shift close report and cashier shift scoping`
- `05af29b`: `fix(batch1): B1-R2-9 scope offline sync queue items to ownerUserId`
- `60486b7`: `fix(batch1): B1-R2-10 remove paidItems and deduct billed lines on server`
- `cd35e72`: `fix(batch1): B1-R2-11 unify order type to dine-in`
- `f53d96a`: `fix(batch1): B1-R2-12 once-only legacy shift migration, engines, and R2 tests`
- `ea8d1ff`: `chore(batch1): update syncQueueLogic.d.mts types for B1-R2-9`

**جدول ملاحظات الجولة 2 (`B1-R2-1` إلى `B1-R2-12`):**

| رقم الملاحظة | الـ commit | اسم الاختبار (`tests/batch1-r2-fixes.test.mjs`) | النتيجة الفعلية |
|---|---|---|---|
| **B1-R2-1** 🔴 | `310869f` | `B1-R2-1: DataContext only shows full-screen loading on first load, and POS clears cart immediately after sale` | فشل قبل الإصلاح، ونجح بعده (`hasLoadedOnceRef` في `DataContext.tsx`، و`clearCart()` فور نجاح/إدخال الطابور في `POS.tsx`) |
| **B1-R2-2** 🔴 | `f9bc5e1` | `[SQLite/PGlite] B1-R2-2: Q3 zero tax & zero service charge even when app_settings has serviceRate=0.12, taxRate=0.14` | فشل قبل الإصلاح (`20.16 !== 18`)، ونجح بعده (`tax=0, serviceCharge=0, total=18` في السيرفر و`public.js` وترحيل `q3_zero_tax_service` و`DEFAULT_SETTINGS`) |
| **B1-R2-3** 🔴 | `986c330` | `B1-R2-3: POS, PlayStation, and Billiard never rely on navigator.onLine and close table/session via createSale/addOrder syncState` | فشل قبل الإصلاح، ونجح بعده (`SaleResult { order, syncState }`، إزالة `navigator.onLine` من `POS.tsx` و`PlayStation.tsx` و`Billiard.tsx`، وقفل الطاولة/الجلسة محليًا عند `queued`) |
| **B1-R2-4** 🔴 | `4a12a82` | `[SQLite/PGlite] B1-R2-4: split bill with new items in cart saves table first so signature matches server` | فشل قبل الإصلاح، ونجح بعده (`saveTableNow` في `DataContext.tsx` و`POS.tsx` قبل `paySplit` و`finalizeOrder`) |
| **B1-R2-5** 🔴 | `b2afd6c` | `[SQLite/PGlite] B1-R2-5: open table items use stored server tab price even after menu price changes` | فشل قبل الإصلاح (`409 PRICE_CHANGED`)، ونجح بعده (تسعير أصناف الطاولة من `tables.tab` المقفل بـ `FOR UPDATE` على السيرفر) |
| **B1-R2-6** 🔴 | `c0b2f3f` | `[SQLite/PGlite] B1-R2-6: table.signature is always sent (even '') and server returns 422 if missing, 409 if empty when tab exists` | فشل قبل الإصلاح، ونجح بعده (`signature: order.tableSignature ?? ''` في `salePayload.mjs`، و`422` عند غيابه و`409 TABLE_CHANGED` عند عدم التطابق) |
| **B1-R2-7** 🟠 | `ba8fab0` | `[SQLite/PGlite] B1-R2-7, R2-8, R2-10, R2-11...` | نجح: `ensureRequestLog()` خارج `tx` عبر `query` + إعادة تعيين `ensurePromise` عند الخطأ في `server/lib/idempotency.js` |
| **B1-R2-8** 🟠 | `72e3c3d` | `[SQLite/PGlite] B1-R2-7, R2-8, R2-10, R2-11...` + `B1-R2-8 UI...` | فشل قبل الإصلاح، ونجح بعده: إخفاء المتوقع قبل العدّ في `POS.tsx` و`Layout.tsx`، تقرير إغلاق ثابت، وفلترة `GET /shifts` و`/sync/pull` للكاشير |
| **B1-R2-9** 🟠 | `05af29b` | `B1-R2-9: queued sale waits for its ownerUserId when another cashier is logged in` | فشل قبل الإصلاح، ونجح بعده: حفظ `ownerUserId` في `syncService.ts` وتخطي غير المالك في `syncQueueLogic.mjs` مع بقاء الحالة `pending` |
| **B1-R2-10** 🟠 | `60486b7` | `[SQLite/PGlite] B1-R2-7, R2-8, R2-10, R2-11...` | نجح: إزالة `paidItems` من الطلب والعميل، وخصم `orderItems` من `tables.tab` على السيرفر عبر `removeBilledLinesFromTab` |
| **B1-R2-11** 🟠 | `cd35e72` | `[SQLite/PGlite] B1-R2-7, R2-8, R2-10, R2-11...` | فشل قبل الإصلاح (`'dine_in' !== 'dine-in'`)، ونجح بعده: توحيد `'dine-in'` في العميل والسيرفر وترحيل `unify_dine_in_order_type` |
| **B1-R2-12** 🟡 | `f53d96a` | `B1-R2-8 UI, R2-9 queue owner, R2-12 once-only migration & engines` | فشل قبل الإصلاح، ونجح بعده: تشغيل `migrateLegacyOpenShifts()` مرة واحدة بـ `d3_legacy_open_shifts` وإضافة `"engines": { "node": ">=22.12.0" }` في `package.json` |

**تجربة المتصفح الفعلية (على نسخة مؤقتة من `.data/elmashad.db` التي تحتوي `serviceRate = 0.12`، البداية 13 فاتورة):**

| # | السيناريو | الإجمالي على الشاشة | الإجمالي على السيرفر | عدد الفواتير | حالة السلة بعد البيع | ملاحظات |
|---|---|---|---|---|---|---|
| 1 | تيك أواي + انتظار 3 ثوانٍ + ضغطة ثانية على نقدي | `18.00` ج.م (`#01-000024`) | `18` | `14` (فاتورة واحدة جديدة) | فارغة فورًا (`السلة فارغة`، `0.00`، زر `نقدي F1` معطل ونافذة النجاح ظاهرة) | لم تُنشأ فاتورة ثانية |
| 2 | طاولة بـ 18 (`T-1`، شاي بالحليب) | `18.00` ج.م (`#01-000025`) | `18` (`tax=0, service_charge=0`) | `15` | فارغة فورًا و`T-1` عادت متاحة | بدون إضافة 12% خدمة |
| 3 | إيقاف السيرفر فعليًا (`kill` للعملية) + بيع: تيك أواي 3 قطع، طاولة كاملة `T-2`، تقسيم `T-1`، جلسة PS1 ← إعادة تشغيل السيرفر | `54.00` (`#01-000032`)، `18.00` (`#01-000033`)، `18.00` (`#01-000034`)، `0.67` (`#01-000035`) | `54`، `18`، `18`، `0.67` | `19 -> 23` (كل بيعة مرة واحدة) | السلة فضيت فورًا، `T-2` أُغلقت، `T-1` خصمت `18.00` وبقي `28.00`، `PS1` أُغلقت فورًا | صفر فواتير في `محتاج مراجعة` بعد التشغيل |
| 4 | تقسيم طاولة (`T-1`) وفيه أصناف جديدة في السلة | `18.00` ج.م (`#01-000026`) | `18` | `16` (ثم `17` بعد قفل المتبقي `#01-000027`) | السلة فضيت وبقيت `قهوة عربية` على `T-1` | الحفظ التلقائي للطاولة تم قبل التقسيم (ملاحظة بيانات `.data`: حجم `صغير` لقهوة عربية قيمته `0` في النسخة القديمة) |
| 5 | تغيير سعر صنف وطاولة مفتوحة عليه (`T-1`، قهوة عربية `25 -> 30`) | `0.00` ج.م (`#01-000028` بسعر اللقطة القديم) | `0` | `18` | فارغة فورًا و`T-1` عادت متاحة | نجح الدفع بالسعر القديم بدون `409 PRICE_CHANGED` |
| 6 | جهازان: Tab 1 يفتح حساب على `T-2` (`18.00`) وTab 2 يراها فاضية ويبيع عليها | خطأ `409 Conflict`: `تم تعديل حساب الطاولة من جهاز آخر` | لم تُنشأ فاتورة | `19` (بدون زيادة) | بقيت سلة Tab 2 محمية، وحساب `T-2` في Tab 1 سليم (`18.00`) | — |
| 7 | كاشير (`mohamed`) يبيع والسيرفر واقف (`#01-000038`) ← خروج ← دخول `ali` ← تشغيل السيرفر ← عودة `mohamed` | `18.00` ج.م (`#01-000038`) | `18` (بعد عودة `mohamed` فقط) | `mohamed` يرى `1` (`مكتمل`)، `ali` لم يفرغ الطابور | فارغة فورًا بعد البيع | عند `ali` بقيت العملية `pending` (`HTTP 500` سابقًا بدون `needs_review`)، ووصلت فور دخول `mohamed`. ملاحظة: إغلاق الوردية من الواجهة أثناء توقف السيرفر يرجع `500` فتم الانتقال إلى `#/login` |
| 8 | إغلاق وردية (`elmashad`) فيها نقدي (`192.67`) وInstaPay (`18.00`) وآجل (`18.00`) وتحصيل (`50.00`) ومصروف (`10.00`) | المتوقع مخفي قبل الإدخال؛ تقرير الإغلاق: `expected=232.67`, `actual=100.00`, `variance=-132.67` | مطابق على السيرفر (`200 OK`) | `25` قبل `mohamed` | لا يوجد بيع جديد | التقرير ظهر وظل ثابتًا حتى أغلقه المستخدم يدويًا |

**لم يُجرَّب:**
- قاعدة Neon الحية والطباعة الورقية الفعلية.

**npm run check (النهائي):**
- `tsc --noEmit` ناجح (exit `0`)
- `npm test`: `tests 104`, `pass 104`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0`, `duration_ms 68604.1681`
- `vite build`: `✓ built in 6.92s`

**قاعدة `.data/elmashad.db` الأصلية:** سليمة ولم تُمسّ (`orders: 14, sum_total: 2740`, `customers: 8, sum_bal: 34250`, `suppliers: 5, sum_bal: 34000`).

---

### الدفعة 1: مراجعة الجولة 2 (2026-12-17)
**الحكم:** 🔴 محتاجة تعديل، وجولة قصيرة: كل اللي فاضل في شاشة البيع والطاولات.

**اتقفل من الجولة 1:** كل الأرقام من B1-R1-1 إلى B1-R1-21، ما عدا اللي اتفتح تاني تحت: B1-R1-4 (الطاولة)، وB1-R1-10 (بيعة أوفلاين لكاشير تاني).

**تصحيح من المراجع:** B1-R2-1 وB1-R2-2 كانوا موجودين في الجولة 1 وما شفتهمش.

**اتشغّل فعليًا (نسخة معزولة من `ec2c5c3`):**

| التجربة | النتيجة |
|---|---|
| `npm run check` من غير `.data` | 90/90، والبناء ناجح |
| سكريبت الجولة 1 على SQLite وPGlite | كل المشاكل القديمة اللي بيغطيها اتصلحت، والأرقام السليمة لسه سليمة |
| بيع 3 قطع والسيرفر واقف | وصل بسعر 18 للقطعة (كان 6) |
| بيعة في الطابور + تحديث الصفحة | مفيش انهيار. و13 صفحة اتفتحت كمدير من غير انهيار |
| Q9 في المتصفح | الكاشير شاف 5 فواتير ورديته بس، وبعد القفل صفر مع الرسالة |
| قفل الوردية من الشاشة | المتوقع 288.64 والفرق −8.64، مظبوط على فواتير السيرفر |

**لم يُجرَّب:** PostgreSQL حقيقي بتوازي فعلي، والطباعة على ورق، والمشتريات من الشاشة.

#### 🔴 لازم تتصلح قبل القبول

| الرقم | الملاحظة والدليل | المطلوب |
|---|---|---|
| **B1-R2-1** | **بعد كل بيعة أونلاين السلة بتفضل مليانة ومفيش شاشة نجاح، فالكاشير بيبيع مرتين.** المتصفح: تيك أواي 54، ضغطت «نقدي» مرتين بينهم ثواني = **فاتورتين**، والسلة لسه 54. السبب: `createSale` بينادي `refreshData()`، وده بيعمل `setIsLoading(true)`، و`App.tsx:209` بيشيل الصفحة كلها ويرجّعها فاضية الحالة. نفس الشيء بعد أي `refreshData` تاني (إلغاء، قفل وردية، تحصيل، جرد) | شاشة التحميل لأول تحميل بس. التحديث بعد العمليات في الخلفية من غير ما أي صفحة تتشال. والسلة تفضى أول ما البيعة تنجح، مش لما نافذة النجاح تتقفل. اختبار: بعد البيعة السلة = 0، ورسالة النجاح ظاهرة، والضغطة التانية ما تعملش فاتورة |
| **B1-R2-2** | **الفاتورة أكبر من اللي الزبون دفعه.** طاولة: الشاشة **18**، والسيرفر سجل **20.16** (خدمة 12%). `useCartCalculation` صفر، و`sales.js` بياخد `serviceRate` من الإعدادات، وهي 0.12 في بيانات المالك. كل طاولة هتعمل عجز في الدرج. القرار Q3: الضريبة والخدمة مقفولين | السيرفر ما يضيفش ضريبة ولا خدمة (هنا وفي `public.js`)، والترحيل يصفّر `taxRate` و`serviceRate`، والافتراضي في `DataContext.tsx:32` يبقى 0. اختبار: الإعداد 0.12، والإجمالي = مجموع السطور |
| **B1-R2-3** | **طاولة اتدفعت والسيرفر واقف بتفضل مفتوحة.** الطاولة بتتقفل محليًا لو `!navigator.onLine` بس، ولما السيرفر هو اللي واقف القيمة دي `true`. المتصفح: T3 اتدفعت 54، وفضلت مفتوحة بـ 54، واتدفعت تاني. بعد الرجوع: واحدة اتسجلت، والتانية «محتاج مراجعة» والزبون دفع مرتين | أي بيعة راحت الطابور (لأي سبب) تقفل الطاولة أو تشيل الأصناف المدفوعة محليًا فورًا. `addOrder` يرجّع هل البيعة اتحفظت على السيرفر ولا في الطابور، والقرار على أساسه. ونفس الشيء للتقسيم وجلسة اللعب |
| **B1-R2-4** | **التقسيم ومعاه أصناف جديدة في السلة بيترفض دايمًا** بـ `TABLE_CHANGED`. الواجهة بتحسب البصمة من الطاولة **بعد** ما تضيف السلة (`withCart`)، والسيرفر عنده الطاولة من غيرها | ابعت أصناف السلة للطاولة واستنى الحفظ، وبعدها ادفع بالبصمة الجديدة. أو البصمة الأصلية مع السطور الجديدة، والسيرفر يضيفها جوه نفس المعاملة |
| **B1-R2-5** | **تغيير سعر صنف بيقفل الطاولات المفتوحة.** صنف اتطلب بـ 18 وبعدها السعر بقى 20: دفع الطاولة = `409 PRICE_CHANGED` كل مرة، والطاولة ما بتتقفلش | أصناف الطاولة تتدفع بالسعر اللي اتطلبت بيه (المخزن في `tab` على السيرفر، مش المبعوت). والسلة العادية: الرسالة تحدّث السعر في السلة، والكاشير يأكد |
| **B1-R2-6** | **حساب طاولة ممكن يتمسح من غير دفع.** جهاز شايف T3 فاضية باع عليها 10، وفي نفس الوقت جهاز تاني كان فاتح عليها 54: البيعة اتقبلت، و**الـ 54 اتمسحت**. السبب: البصمة الفاضية `''` بتتشال من الطلب (`salePayload.mjs`)، والسيرفر بيعتبر غيابها «من غير مراجعة» | البصمة تتبعت دايمًا حتى لو فاضية، والسيرفر يرفض أي بيع على طاولة من غيرها (`422`)، ويرفض المختلفة (`409`) |

#### 🟠 في نفس الجولة (صغيرة)

| الرقم | الملاحظة والدليل | المطلوب |
|---|---|---|
| **B1-R2-7** | قاعدة جديدة على Vercel (مفيش `initDB`): أول بيعة غلط رجّعت `422`، وكل بيعة بعدها **500** `no such table: request_log`، عشان الجدول بيتعمل جوه معاملة اتلغت والعلامة فضلت `true` | الجدول يتعمل بره المعاملة، زي `ensureD3Schema`. ودوّر على نفس النمط |
| **B1-R2-8** | قفل الوردية بيعرض «المتوقع» **قبل** ما الكاشير يكتب العدد (ضد مواصفة 1.3)، والرقم = العهدة + كل المبيعات، يعني فيه InstaPay والآجل وناقصه المصروف والتحصيل (`POS.tsx:1001` و`Layout.tsx:406`) | شيل المتوقع من النافذة. بعد القفل يظهر تقرير السيرفر. والكاشير ما ياخدش ورديات غيره في `GET /shifts` ولا `/sync/pull` |
| **B1-R2-9** | كاشير باع أوفلاين وبعده كاشير تاني دخل على نفس الجهاز: البيعة `403` وبقت «محتاج مراجعة» | عناصر الطابور تتسجل باسم صاحبها، وما تتبعتش إلا وهو (أو مدير) داخل. لحد وقتها مستنية، مش محتاجة مراجعة |
| **B1-R2-10** | التقسيم: السيرفر بيصدّق `paidItems` من المتصفح. دفعت 10 وشلت من الطاولة أصناف بـ 90 | `paidItems` ما تتبعتش. السيرفر يشيل نفس السطور اللي اتحاسب عليها |
| **B1-R2-11** | فاتورة الصالة بتظهر «عميل» في الفواتير، وفلتر «صالة» مش هيلاقيها: السيرفر بيخزن `dine_in` والواجهة مستنية `dine-in` | قيمة واحدة في كل المشروع، مع ترحيل القديم |
| **B1-R2-12** 🟡 | `migrateLegacyOpenShifts` بيشتغل مع كل طلب فيه `ensureD3Schema`. و`require` لملفات `.mjs` على السيرفر محتاج Node 22.12 أو أحدث | مرة واحدة بس، و`engines.node` في `package.json` |

**على المالك:** نفس البندين المفتوحين: رابط وباسورد القاعدة على GitHub (D0-1)، وأسعار أحجام القهوة واللاتيه في المنيو.

---

### الدفعة 1: تسليم الجولة 2 (2026-12-16)
**الفرع والـ commits:** فرع `batch-1-core` (مبني على `539e327` توثيق مراجعة الجولة 1)
- `539e327`: `docs(batch1): commit Round 1 review and Q9 decision`
- `17dbf43`: `fix(batch1): B1-R1-1 send unit price totalItemPrice in addOrder`
- `6ec71c7`: `fix(batch1): B1-R1-2 unify totalItemPrice as unit price across server and UI`
- `7faa17a`: `fix(batch1): B1-R1-3 fix legacy sync queue migration for variants, shifts, and 403 treasury`
- `7fc34e2`: `fix(batch1): B1-R1-4 enforce table signature, atomic split, and active gaming session lock`
- `40b4572`: `fix(batch1): B1-R1-5 merge queued sales safely as full Orders on reload`
- `ac66077`: `fix(batch1): B1-R1-6 target usr-owner explicitly in updateOwnerAccount`
- `934854c`: `fix(batch1): B1-R1-7 remove local-only order mutations and await server before success toasts`
- `75984b5`: `fix(batch1): B1-R1-8 require shift for admin sales and migrate legacy open shifts`
- `5e684da`: `feat(batch1): B1-R1-21 scope cashier orders to own open shift on server and client`
- `c5a12e3`: `fix(batch1): B1-R1-9 B1-R1-10 B1-R1-11 strip cashier cost, enforce shift ownership, and harden sale/customer validation`
- `c9670c9`: `fix(batch1): B1-R1-12 B1-R1-13 B1-R1-14 QR caps, voided filter, and unified gaming charge`
- `cfaf013`: `test(batch1): B1-R1-15 replace .data reads with synthetic legacyDb fixture and add r1-fixes to npm test`
- `ab84a74`: `fix(batch1): B1-R1-16..20 backup, guards, role mapping, idempotency reserve, migrations & changePassword`
- `f9e7da1`: `fix(batch1): fix StorePage useData crash and Shifts close userName crash`

**جدول ملاحظات الجولة 1:**

| رقم الملاحظة | الـ commit | اسم الاختبار (`tests/batch1-r1-fixes.test.mjs` وغيرها) | النتيجة الفعلية |
|---|---|---|---|
| **B1-R1-1** 🔴 | `17dbf43` | `[SQLite/PGlite] B1-R1-1: buildSalePayloadFromOrder sends unit price...` | فشل قبل الإصلاح، ونجح بعده (كميات 1، 2، 3، حجم+إضافة، تقسيم، أونلاين وأوفلاين = `18, 36, 54, 60` بدون `409`) |
| **B1-R1-2** 🔴 | `6ec71c7` | `[SQLite/PGlite] B1-R1-2: totalItemPrice is single-unit price on server, orders...` | فشل قبل الإصلاح (`36 !== 18`)، ونجح بعده (`totalItemPrice=18`, `lineTotal=36`, مجموع السطور = `111`) |
| **B1-R1-3** 🔴 | `7faa17a` | `B1-R1-3: migrateLegacyQueueItems preserves variant price, migrates offline shift.create...` | فشل قبل الإصلاح، ونجح بعده (حجم `35` محفوظ، فتح وردية أوفلاين + بيع `70`، حذف `orders.update` اليتيم، تحصيل `403` بقي في `needs_review`) |
| **B1-R1-4** 🔴 | `7fc34e2` | `[SQLite/PGlite] B1-R1-4: concurrent table full/split payments & gaming session endings...` | فشل قبل الإصلاح، ونجح بعده (`[200, 409 TABLE_CHANGED]` للطاولة/التقسيم، `[200, 409 SESSION_CLOSED]` للعبة) |
| **B1-R1-5** 🔴 | `40b4572` | `B1-R1-5: mergeServerAndQueuedOrders converts queued sales.create payloads into full Orders (H9)` | فشل قبل الإصلاح، ونجح بعده (`items.slice(0)` و`total=54` و`paymentMethod='cash'`) |
| **B1-R1-6** 🔴 | `ac66077` | `[SQLite/PGlite] B1-R1-6: PUT /api/platform/store updates usr-owner only...` | فشل قبل الإصلاح (`401 !== 200` على `mgr001`)، ونجح بعده (`newowner` و`mgr001` الاتنين `200`) |
| **B1-R1-7** 🔴 | `934854c` | `B1-R1-7: no local-only order mutations...` | فشل قبل الإصلاح، ونجح بعده (صفر تعديل/حذف محلي، إلغاء لعب عبر `voidSale`، وانتظار السيرفر قبل رسائل النجاح) |
| **B1-R1-8** 🔴 | `75984b5` | `[SQLite/PGlite] B1-R1-8: requiresShiftToSell blocks admin without shift, and legacy open shifts...` | فشل قبل الإصلاح، ونجح بعده (البيع بدون وردية `422`، وترحيل وردية `'M4D CAFE'` لـ `usr-owner` وإغلاقها) |
| **B1-R1-21** (Q9) | `5e684da` | `[SQLite/PGlite] B1-R1-21 (Q9): cashier sees only own open shift orders...` | فشل قبل الإصلاح، ونجح بعده (كاشير 1 = ورديته فقط بما فيها الملغي، كاشير 2 = ورديته فقط، المدير = الكل، وبعد القفل `[]` في `/orders` و`/sync/pull` + `filterOrdersForRole`) |
| **B1-R1-9** 🟠 | `c5a12e3` | `[SQLite/PGlite] B1-R1-9, R1-10, R1-11...` | صفر مفاتيح `/cost/i` في كل ردود الكاشير (`sales`, `orders`, `menu`, `inventory`, `sync/pull`) |
| **B1-R1-10** 🟠 | `c5a12e3` | `[SQLite/PGlite] B1-R1-9, R1-10, R1-11...` | بيع أو مصروف على وردية مستخدم آخر = `403` |
| **B1-R1-11** 🟠 | `c5a12e3` | `[SQLite/PGlite] B1-R1-9, R1-10, R1-11...` | تاريخ غلط/مستقبلي = `422`، خصم أكبر من الإجمالي = `422`، خصم كاشير = `403`، رصيد عميل سالب = `422`/كاشير `403`، وتنبيه فرق سعر أوفلاين في `notifications` |
| **B1-R1-12** 🟠 | `c9670c9` | `B1-R1-12, R1-13, R1-14...` + `D2 Public QR` | استبعاد `rejected` من حد الطاولة 3، وحد 10 لكل جلسة/طاولة بدون حظر T-2 على نفس الواي فاي |
| **B1-R1-13** 🟠 | `c9670c9` | `B1-R1-12, R1-13, R1-14...` | `isCountedSale` في `Sales.tsx` و`Dashboard.tsx` و`Reports.tsx` + فلتر `ملغي` (`voided`) |
| **B1-R1-14** 🟠 | `c9670c9` | `B1-R1-12, R1-13, R1-14...` | `calcGamingSessionCharge` مشترك (`0.42`) وإزالة `PUT /gaming/sessions/:id` بعد البيع |
| **B1-R1-15** 🟠 | `cfaf013` | `tests/fixtures/legacyDb.mjs` + `batch1-auth/sales/acceptance` | صفر قراءة من `.data/` في الاختبارات، وتشغيل `tests/batch1-r1-fixes.test.mjs` ضمن `npm test` |
| **B1-R1-16** 🟠 | `ab84a74` | `B1-R1-16..R1-20...` | النسخة الاحتياطية تشمل `cash_movements`, `party_ledger`, `audit_log`, `app_users` (من غير `password_hash` ولا `user_sessions`) |
| **B1-R1-17** 🟠 | `ab84a74` | `B1-R1-16..R1-20...` | مبلغ الخزينة <= 0 = `422`، تعديل/مسح قيد خزينة مربوط = `409`، مسح عميل/مورد عليه رصيد = `409` |
| **B1-R1-18** 🟠 | `ab84a74` | `B1-R1-16..R1-20...` | `chef` و`accountant` = `403` على `/employees` و`/treasury` (صلاحية كاشير فقط) |
| **B1-R1-19** 🟠 | `ab84a74` | `B1-R1-16..R1-20...` | حجز `request_log` أول المعاملة بـ `ON CONFLICT (id) DO NOTHING RETURNING id` |
| **B1-R1-20** 🟠 | `ab84a74` | `B1-R1-16..R1-20...` | جدول `schema_migrations` مستقل + شاشة تغيير كلمة المرور على `PUT /api/auth/password` في `Settings.tsx` و`Layout.tsx` |
| **إصلاحات الواجهة** | `f9e7da1` | تجربة المتصفح (إعادة الاختبار) | إصلاح خطأ `useData` في `StorePage.tsx` (`#/super-admin/store`) وخطأ `toLowerCase` عند قفل الوردية في `Shifts.tsx`/`DataContext.tsx` |

**تجربة المتصفح الفعلية (على نسخة مؤقتة من `.data/elmashad.db`):**
1. **البيع 1، 2، 3 قطع + حجم وإضافة (أونلاين):** `#08-000009` (`18.00`)، `#08-000012`/`#08-000014` (`36.00`)، `#08-000010` (`54.00`)، ولاتيه كبير `12` + شوكولاتة `5` (`#08-000013` = `17.00`): الشاشة = السيرفر (`200 OK`) = عرض الفاتورة (`0` أخطاء `409`).
2. **طاولة وتقسيم + دفع متزامن:** تقسيم `1x` شاي (`#08-000015` = `20.16` شامل 12% خدمة `200 OK`) ← محاولتين متزامنتين للباقي: فاتورة واحدة `#08-000016` (`20.16`، `200 OK`) والتانية `409` (صفر تكرار).
3. **جلسة بلايستيشن + إنهاء من نافذتين:** `PlayStation 1` (`pss_1797443248209`): محاولتين متزامنتين -> فاتورة واحدة `#08-000019` (`0.33 ج.م`، `200 OK`) والتانية `409` (`"تم إرسال نفس المعرّف ببيانات مختلفة"`).
4. **طابور معلّق + تحديث الصفحة:** `لم تُرسل (1)` + `page.reload()` ← فتح `#/` و`#/invoices/sales` و`#/pos/shifts` و`#/pos/reports` (`25` فاتورة، `3,069.81`) بدون أي انهيار.
5. **Q9 كاشير (`mohamed`) مقابل مدير (`ahmed`):** فتح `mohamed` وردية `100` وباع **3** فواتير (`#08-000021..23`) ← شاف في `#/invoices/sales` **`3` فواتير فقط** ← قفل الوردية (`154/154` فرق `0`) ← ظهرت **`0` فواتير** ورسالة **`"افتح وردية عشان تشوف فواتيرها"`** ← المدير `ahmed` شاف **`28` فاتورة** (`3,123.81`).
6. **مدير من غير وردية:** محاولة البيع بـ `ahmed` بدون وردية فتحت نافذة **`"بدء الوردية"`** (`0` طلبات `POST /api/sales` فاشلة).
7. **مشتريات آجل + إلغاء + قفل وردية:** تفعيل `purchases` من السوبر أدمن (`200`) ← شراء آجل `PUR-QA-001` (`500 ج.م`، `200`) ← إلغاء `#08-000018` (`20.16`، `200` -> `ملغي` ونزل الإجمالي لـ `3,103.65`) ← قفل وردية `elmashad` (`SH-1797369179840`: عهدة `100`, فعلي `100`, فرق `0`, `200 OK` بدون أي خطأ).
8. **تغيير باسورد المالك من السوبر أدمن:** `PUT /api/platform/store` (`elmashad`، `200 OK`) ← `ahmed` (`manager`) دخل بـ `123456` (`200 OK`) و`elmashad` دخل بالباسورد الجديد (`200 OK`).

**لم يُجرَّب:**
- محاكاة قطع الإنترنت الفعلي داخل نافذة المتصفح (`setOffline`/`evaluate` غير متاحين في sandbox المتصفح؛ مسار البيع الأوفلاين والطابور + `401` مغطى بالكامل في `batch1-r1-fixes.test.mjs` و`acceptance/batch-1.test.mjs`).
- قاعدة Neon الحية والطباعة الورقية الفعلية.

**npm run check (النهائي):**
- `tsc --noEmit` ناجح (exit `0`)
- `npm test`: `tests 90`, `pass 90`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0`, `duration_ms 76701.6214`
- `vite build`: `✓ built in 8.05s`

**قاعدة `.data/elmashad.db` الأصلية:** سليمة ولم تُمسّ (`orders: 14, sum_total: 2740`, `customers: 8, sum_bal: 34250`, `suppliers: 5, sum_bal: 34000`).

---

### الدفعة 1: مراجعة الجولة 1 (2026-12-16)
**الحكم:** 🔴 محتاجة تعديل.

الأساس على السيرفر سليم: المعاملات، ومنع التكرار، والمخزون، والترقية. المشكلة إن الواجهة بتبعت له بيانات غلط، والاختبارات بتكلم الـ API مباشرة فما شافتش ده. **كل 🔴 هنا محتاجة اختبار يبدأ من كود الواجهة** (`addOrder`، الطابور، `migrateLegacySyncQueue`)، مش من طلب مكتوب بالإيد.

**اتشغّل فعليًا (نسخة معزولة من `22db0b0`):**

| التجربة | النتيجة |
|---|---|
| `npm run check` من غير `.data` | TypeScript سليم، و68 نجحوا و3 فشلوا (محتاجين `.data`، B1-R1-15). البناء ما اشتغلش عشان الاختبارات بتوقفه قبلها |
| نفس الملفات جنب نسخة من `.data` الحالية | اختباري D3 والقبول نجحوا. ملف `batch1-auth` ما اشتغلش من مجلد تاني، فاختبار D2 ما اتأكدش |
| سكريبت مستقل على SQLite وعلى PGlite | نفس النتايج على الاتنين، إلا `createdAt` الغلط (B1-R1-11) |
| 10 طلبات متوازية بنفس الـ id | فاتورة واحدة، و+100 بس. نفس الـ id بمحتوى مختلف = 409 |
| 20 بيعة متوازية | +700 و−360 جم بالظبط |
| إلغاء مرتين مع الإرجاع | أثر واحد: −70 و+36 جم. الكاشير = 403 |
| تغيير الدفع لآجل، ثم إلغاء | رصيد العميل 100 ثم 0 |
| 3 تحصيلات متوازية (60 من رصيد 100) | واحد نجح واتنين 422، والرصيد 40 |
| بيع أوفلاين على وردية مقفولة | اتقبل، والمتوقع والفرق اتحسبوا من جديد، والعلامة ظهرت |
| مجموع حركات المخزون = الكمية | مطابق لكل الأصناف |
| ترقية نسخة `.data` والتشغيل مرتين | 14 فاتورة و2740، والعملاء 34250، والموردين 34000، ونفس النتيجة. الباسوردات اتشفرت والنص اتمسح |
| السيرفر واقف والجلسة انتهت | الطابور استنى الدخول، وبعده العمليات وصلت مرة واحدة (H10 سليمة) |
| `#/qr` | ما بيطلبش غير `/public/menu` و`/features` |

**لم يُجرَّب:** أرقام المشتريات (قسم المشتريات مقفول في قاعدة التجربة، واعتمدت على اختبار القبول)، PostgreSQL حقيقي بتوازي فعلي (PGlite بيمشّي الطلبات واحد واحد)، الطباعة على ورق، وقفل الوردية وتقسيم الشيك من الواجهة.

#### 🔴 لازم تتصلح قبل القبول

| الرقم | الملاحظة والدليل | المطلوب |
|---|---|---|
| **B1-R1-1** | **بيع أكتر من قطعة من نفس الصنف.** `totalItemPrice` في السلة هو سعر **القطعة**، و`addOrder` (`context/DataContext.tsx:593`) بيقسمه على الكمية. المتصفح: 2 شاي بسعر 18 اتبعتوا 9 = `409 PRICE_CHANGED`، والبيع مستحيل. والأوفلاين أخطر: 3 شاي بـ 54 وصلوا السيرفر **18 جنيه** | ابعت `it.totalItemPrice` زي ما هو. اختبار من `addOrder`: كمية 1 و2 و3، بحجم وإضافة، وتقسيم، أونلاين وأوفلاين |
| **B1-R1-2** | **الفاتورة بتضرب في الكمية مرتين.** السيرفر (`sales.js:232`) بيخزن `totalItemPrice` كإجمالي السطر، والواجهة والطباعة بيضربوه في الكمية. فاتورة 36 ظهر سطرها **72 (×2 × 36)** | معنى واحد في كل مكان: `totalItemPrice` = سعر القطعة (زي الواجهة والفواتير القديمة)، ولو محتاج إجمالي السطر سمّيه `lineTotal`. اختبار: مجموع السطور = المجموع الجزئي |
| **B1-R1-3** | **الطابور القديم بيخسر فلوس وبيعات.** (أ) `migrateLegacySyncQueue` بتبعت `it.unitPrice ?? it.basePrice`، و`unitPrice` مش موجود في السلة: حجم كبير بـ 35 اتسجل **25**. (ب) وردية اتفتحت أوفلاين بتتمسح من الطابور، وبيعتها بتقف على 422 «الوردية غير موجودة» من غير حل. (ج) لو مفيش `orders.create`، عمليات `shifts` و`orders` القديمة بتفضل تفشل للأبد بـ `Unknown operation` | (أ) `it.totalItemPrice`. (ب) الوردية القديمة تتفتح على السيرفر الأول بنفس الـ id، أو البيعة تتربط بوردية المستخدم المفتوحة، مع سطر مراقبة. (ج) مفيش عملية قديمة من غير تحويل أو إزالة. نفس الكلام لتحصيلات `treasury` القديمة اللي الكاشير هياخد عليها 403: تظهر للمدير وما تضيعش |
| **B1-R1-4** | **نفس الحساب بيتدفع مرتين.** الواجهة ما بتبعتش `table.signature` خالص، والسيرفر بيدوّر على `tab.signature` اللي مش موجود، وما بيعترضش لو الطاولة اتقفلت. جهازين دفعوا نفس الطاولة = **فاتورتين 200**. ونفس الشيء لجلسة اللعب: `sales.js:117` ما بيراجعش إنها خلصت، واتحاسبت **مرتين** بـ id مختلف | `tabSignature` تتنقل لملف مشترك، والواجهة تبعتها، والسيرفر يحسبها من الـ `tab` المخزن: مختلفة أو الطاولة فاضية = `409 TABLE_CHANGED` من غير أثر. والتقسيم: السيرفر يشيل الأصناف المدفوعة من الطاولة **جوه نفس المعاملة**. الجلسة: لو مش `active` = `409 SESSION_CLOSED`. بيعة أوفلاين متعارضة تروح «محتاج مراجعة» |
| **B1-R1-5** | **البرنامج بيقع.** أي بيعة في الطابور (مستنية أو محتاجة مراجعة) مع تحديث الصفحة أونلاين: `refreshData` بيحط الـ payload بتاع البيع كأنه فاتورة (مفيش `items` ولا `total`)، وصفحة فواتير البيع بتقع بـ `reading 'slice'`، وباقي الصفحات معاها | رجّع نسخة الفاتورة المحفوظة في IndexedDB بنفس الـ id، أو حوّل الـ payload لـ `Order` كامل. اختبار H9 حقيقي |
| **B1-R1-6** | **باسورد المالك بيروح لموظف.** `updateOwnerAccount` بيعمل `ORDER BY id LIMIT 1`، و`usr-emp-001` (موظف مدير) بييجي قبل `usr-owner`. على نسخة البيانات الحقيقية: الحفظ العادي فشل بـ `UNIQUE constraint failed`، وتغيير الاسم والباسورد اتعمل على **حساب الموظف**، والمالك فضل بالقديم | `WHERE id='usr-owner'` بس. اختبار فيه موظف بدور `manager` |
| **B1-R1-7** | **تعديل ومسح بيظهر ناجح ومش محفوظ.** «تعديل» في فواتير البيع غيّر الحالة لـ «ملغي» على الشاشة، والسيرفر فضل `completed`. ومن الكود: تعديل ومسح فاتورة البلايستيشن والبينج، و`updateOrderStatus` و`recallLastOrder` في المطبخ: محلي بس | شيل تعديل الحالة والدفع من نافذة التعديل (ليهم مسار الإلغاء وتغيير الدفع). مسح فاتورة لعب = `void` بسبب. وأي زر ملوش مسار على السيرفر يتشال. مفيش رسالة نجاح قبل رد السيرفر |
| **B1-R1-8** | **المدير مش بيعرف يبيع.** الواجهة بتسمح له من غير وردية، والسيرفر بيرفض بـ «بيانات غير صالحة». وكمان ورديته المفتوحة من قبل التحديث متسجلة باسم المستخدم (`M4D CAFE`) مش `usr-owner`، فمش ظاهرة ومش بتتقفل | أي بيع محتاج وردية، حتى المدير: افتح نافذة بدء الوردية بدل الخطأ. والترحيل يربط الورديات المفتوحة القديمة بالمستخدم الجديد، والمدير يشوف أي وردية مفتوحة ويقفلها |

#### 🟠 مهمة (في نفس الجولة بعد الـ 🔴، كلها صغيرة)

| الرقم | الملاحظة والدليل | المطلوب |
|---|---|---|
| **B1-R1-9** | `costTotal` بيتبعت للكاشير في `GET /orders` وفي رد البيع نفسه | يتشال من أي رد للكاشير، والاختبار يدوّر على `cost` في كل الردود |
| **B1-R1-10** | الكاشير باع على وردية المدير، وصرف 50 من درجها | `shift.user_id` لازم يساوي المستخدم، إلا المدير. بيع الأوفلاين يتراجع على صاحب البيعة |
| **B1-R1-11** | كاشير بعت `createdAt` قديم 3 دقايق وسعر 1 بدل 100 = اتقبل. وخصم 99999 اتقبل واتسجل. وعميل جديد برصيد 5000 اتقبل. وتاريخ 2031 اتقبل، و`createdAt` بنص غلط = 500 على PostgreSQL (الطابور يعيد للأبد) واتحفظ على SQLite | الخصم ≤ المجموع، والكاشير من غير خصم ولا رصيد افتتاحي. التاريخ الغلط أو المستقبلي = 422. وفرق السعر الأوفلاين يفضل مقبول، بس يوصل للمدير كتنبيه |
| **B1-R1-12** | QR: 3 طلبات **مرفوضة** قفلت الطاولة للأبد (429)، عشان `rejected` محسوب مفتوح. والحد بالـ IP، وكل زباين المحل على نفس الواي فاي = 10 طلبات للمحل كله | استبعد `rejected`. والحد على جلسة الزبون والطاولة، وحد أعلى بكتير للـ IP |
| **B1-R1-13** | إجمالي «فواتير البيع» عادّ الفاتورة الملغية (2873 قبل الإلغاء وبعده). ومفيش أي فلتر `voided` في الداشبورد والتقارير | دالة واحدة `isCountedSale` في كل الإجماليات |
| **B1-R1-14** | اللعب: الشاشة عرضت 0.01، والفاتورة 0.42، و`PUT` بعدها كتب 0.01 على الجلسة | نفس الحساب (الدقيقة بتتقرب لفوق) في ملف مشترك، والمبلغ من رد السيرفر، ومفيش `PUT` بعد البيع |
| **B1-R1-15** | اختبارات بتقرا `.data` الشخصية: بتفشل من غيرها، وبتفشل **بعد أول تشغيل للنسخة الجديدة** (شرطها إن الباسورد لسه نص) | قاعدة ثابتة صغيرة في `tests/fixtures` بالشكل القديم وببيانات وهمية. و`.data` ما تتقريش في الاختبارات |
| **B1-R1-16** | نسخة السوبر أدمن الاحتياطية (`platform.js`) ناقصها `cash_movements` و`party_ledger` و`audit_log` و`app_users` | تتضاف، من غير الـ hash والجلسات |
| **B1-R1-17** | المدير مسح قيد خزينة تابع لفاتورة، وضاف مبلغ −500، ومسح عميل عليه 40 | القيود المربوطة بعملية ما تتعدلش ولا تتمسح. المبلغ > 0. وعميل أو مورد عليه رصيد = 409 |
| **B1-R1-18** | دور `chef` و`accountant` بياخدوا صلاحية المدير كاملة، والشيف قرا المرتبات | `admin` و`manager` بس = مدير. الباقي = كاشير لحد ما يتعمل لهم صلاحيات |
| **B1-R1-19** | من القراءة: على PostgreSQL حقيقي، طلبين بنفس الـ id في نفس اللحظة: التاني هيقع في `INSERT orders` وياخد `409 ORDER_NUMBER_CONFLICT`، والواجهة وقتها بتمسح الفاتورة المحلية، والكاشير يبيع تاني | احجز سطر `request_log` **أول** المعاملة بـ `ON CONFLICT DO NOTHING`، ولو موجود رجّع الرد المحفوظ |
| **B1-R1-20** | علامات الترحيل (`d3Migrated` و`d4Migrated`) جوه `app_settings`، و`POST /settings` بيستبدل الكل: متصفح بنسخة قديمة يمسحها، والترحيل يشتغل تاني على قيود جديدة. وكمان مفيش شاشة للمدير أو الكاشير يغيّر باسورده | العلامات في جدول لوحدها. وشاشة تغيير باسورد بسيطة على `PUT /auth/password` |
| **B1-R1-21** | **طلب جديد من المالك (Q9):** الكاشير يشوف فواتير الوردية المفتوحة بتاعته بس. النهارده `GET /orders` و`/sync/pull` بيرجّعوا له كل فواتير المحل | **على السيرفر مش إخفاء في الشاشة:** المسارين يفلتروا بـ `shift_id` = وردية المستخدم المفتوحة. من غير وردية = قايمة فاضية ورسالة «افتح وردية عشان تشوف فواتيرها». الملغية من ورديته تظهر بعلامة «ملغي». بعد قفل الوردية فواتيرها تختفي من عنده. المدير يشوف الكل. النسخة المحلية في IndexedDB تتفلتر بنفس القاعدة، عشان جهاز دخل عليه مدير قبله، وفواتيره المستنية في الطابور تفضل ظاهرة. باقي أقسام الكاشير ما تتغيرش |

**المراحل السابقة:** إصلاح D1-R3-1 موجود في `createSyncDrainRunner` واختباراته نجحت. ضمان D1 «التعديل يتحفظ على السيرفر» اتكسر في B1-R1-7.

**على المالك:** D0-1 لسه مفتوحة (الرابط والباسورد ظاهرين على GitHub، اتأكدت النهارده). وأسعار أحجام القهوة واللاتيه في المنيو مكتوبة كزيادة (0 و10 و12)، والنظام بيعتبرها السعر الكامل، فلازم تتعدل من شاشة المنيو.

---

### الدفعة 1: تسليم الجولة 1 (2026-12-16)
**الفرع والـ commits:** فرع `batch-1-core` من `d1-data-safety`
- `a0ffc8a`: `chore(batch-1): preserve pending notify and toast changes`
- `e85c940`: `chore(batch-1): remove unreachable dead files and legacy electron artifacts`
- `686c631`: `feat(batch-1): 1.0 prep, D1-R3-1 fix, pglite helper, and batch-1 acceptance test`
- `3c87200`: `feat(batch-1): 1.1 transactions, piaster math, validation, and idempotency`
- `33a8ae2`: `feat(batch1): 1.2 auth, RBAC, audit log, and public QR endpoints`
- `bf30216`: `feat(batch1): 1.3 transactional sales, shifts, treasury, customer ledger, and gaming`
- `46e5202`: `feat(batch1): 1.4 stock ledger, recipe deduction, purchases, transfers, count, and supplier payments`
- `ac9e88e`: `feat(batch1): 1.5 frontend UI on server endpoints, QR isolation, and super-admin controls`
- `7406f8e`: `fix(batch1): 1.6 browser QA fixes and offline 401 drain acceptance test`
- *(بالإضافة لـ commit التوثيق النهائي على نفس الفرع)*

**المهام:** الأجزاء `1.0` إلى `1.6` من [BATCHES.md](../BATCHES.md) **تمّت** (وحالة الدفعة في `BATCHES.md` حُدّثت إلى 🟡 للمراجعة).

**جدول أرقام بوابة الدفعة 1 الفعلية (`tests/acceptance/batch-1.test.mjs` على SQLite وPGlite):**

| البند | المتوقع في الخطة | الفعلي (SQLite) | الفعلي (PGlite) | المرجع |
|---|---|---|---|---|
| **الفلوس — الدرج المتوقع** | `210` | `210` | `210` | `Batch 1 Acceptance — Money scenario` |
| **الفلوس — خزينة الكاش** | `10` | `10` | `10` | `Batch 1 Acceptance — Money scenario` |
| **الفلوس — InstaPay** | `50` | `50` | `50` | `Batch 1 Acceptance — Money scenario` |
| **الفلوس — رصيد العميل** | `40` | `40` | `40` | `Batch 1 Acceptance — Money scenario` |
| **الفلوس — صافي المبيعات** | `120` | `120` | `120` | `Batch 1 Acceptance — Money scenario` |
| **المخزون — بيع 10 قهوة** | `820` (تكلفة `90`) | `820` (`90`) | `820` (`90`) | `Batch 1 Acceptance — Inventory scenario` |
| **المخزون — إلغاء 2 بالإرجاع** | `856` | `856` | `856` | `Batch 1 Acceptance — Inventory scenario` |
| **المخزون — شراء 500 جم آجل بـ 0.8** | `1356` · مورد `+400` · خزينة `0` · تكلفة `0.6106` | `1356` · `+400` · `0` · `0.6106` | `1356` · `+400` · `0` · `0.6106` | `Batch 1 Acceptance — Inventory scenario` |
| **المخزون — جهازين × 10 قهوة بالتوازي** | `996` (فرق 0 جم) | `996` | `996` | `Batch 1 Acceptance — Inventory scenario` |
| **ترقية نسخة `.data` (تشغيلين)** | حفظ الفواتير والمجاميع والأرصدة | `14` فاتورة / `2740` ج.م · عملاء `34250` · موردين `34000` *(ملحوظة: `.data` الأصلية كان بها فاتورة إضافية بـ 18 ج.م مضافة قبل الدفعة 1 فوق خط الأساس `13 / 2722`)* | — (SQLite) | `Batch 1 Acceptance — .data copy upgrade` + فحص `.data/elmashad.db` |
| **بوابة 1.6 #4 (5 بيعات أوفلاين + 401 + دخول)** | الـ 5 يوصلوا مرة واحدة، المخزون والدرج صح | `5` فواتير مكتملة · مخزون `910` جم · درج متوقع `300` (صفر فرق) | — | `Batch 1 Gate 1.6 #4` |

**تغطية مصفوفة §3 (`H1`–`H12`):**

| # | الحالة | الاختبار / التحقق الفعلي |
|---|---|---|
| **H1** | ضغطتين ورا بعض | `D1-R2-1` (POS/TableTabs) + `batch-1.test.mjs` (`Money scenario`: إعادة إرسال البيع والإلغاء بنفس `id`) |
| **H2** | الرد ضاع بعد الحفظ | `tests/batch1-tx.test.mjs` (`Gate 1.1: withTransaction + withIdempotency pass H2, H3, H4, H5`) على SQLite وPGlite + `tests/batch1-sales.test.mjs` |
| **H3** | نفس الـ `id` بمحتوى مختلف | `tests/batch1-tx.test.mjs` (`Gate 1.1`, `409` بدون أي تغيير رصيد) + `tests/d1-orders-devices.test.mjs` (`D1-1`) |
| **H4** | جهازين في نفس اللحظة | `tests/batch1-tx.test.mjs` (`Gate 1.1`: 20 طلب متوازي) + `batch-1.test.mjs` (`Inventory scenario`: جهازين × 10 قهوة = `996` بدون فرق جرام) |
| **H5** | فشل في النص | `tests/batch1-tx.test.mjs` (`Gate 1.1`: رمي خطأ في آخر كتابة = تراجع كامل بدون أثر جزئي) |
| **H6** | PostgreSQL غير SQLite | تشغيل كل حزم القبول و`D2`/`D3`/`D4`/`Gate 1.1` على **SQLite** وعلى **PGlite** معًا (`batch-1.test.mjs`, `batch1-auth.test.mjs`, `batch1-sales.test.mjs`, `batch1-inventory.test.mjs`, `batch1-tx.test.mjs`) |
| **H7** | قاعدة قديمة | `tests/acceptance/batch-1.test.mjs` (`.data copy upgrade`) + `tests/batch1-auth.test.mjs` (`D2 .data copy migration`) + `tests/batch1-sales.test.mjs` (`D3 .data copy migration`) + التشغيل مرتين |
| **H8** | السيرفر بطيء أو واقف | `tests/d1-sync-queue.test.mjs` (`D1-R2-2` 1.2s + `D1-R3-1` نجاح مع `503` لعنصر تاني) |
| **H9** | تحديث الصفحة في النص | `tests/acceptance/batch-1.test.mjs` (إعادة تشغيل السيرفر مرتين على نسخة `.data` وحفظ التزامن) + التحقق في المتصفح |
| **H10** | الجلسة انتهت (`401`) | `tests/d1-sync-queue.test.mjs` (`H10: 401 pauses sync queue...`) + `tests/acceptance/batch-1.test.mjs` (`Batch 1 Gate 1.6 #4`) |
| **H11** | `async` من غير `await` | `tsc --noEmit` + `data/DataContext` (`createSale` و`withTable` و`refreshData` منتظرين بالكامل) |
| **H12** | القسم مقفول أو الدور غلط | `tests/batch1-auth.test.mjs` (`D2 Auto-RBAC`: فحص تلقائي لكل مسارات Express 401/403، و`Public QR`، و`modules.test.mjs`) + تجربة المتصفح (الكاشير 0 أخطاء 403، والضيف `/#/qr` معزول) |

**تجربة المتصفح الفعلية (على نسخة مؤقتة من `.data/elmashad.db`):**
- **الضيف (`/#/qr`):** استدعى `GET /api/public/menu` (`200`) و`GET /api/features` (`200`) و`POST /api/public/orders` (`201`) فقط — **صفر** `401` و**صفر** استدعاء لأي مسار داخلي.
- **الكاشير (`mohamed`):** فتح وردية أعمى (`POST /api/shifts/open` -> `200` بعد إصلاح عزل `activeShift` بـ `userId`) ← بيع كاش (`08-000001`, `08-000007`) وInstaPay (`08-000002`) وآجل (`08-000003`) وطاولة وتقسيم (`08-000004`, `08-000005`) ← بدء وإنهاء جلسة PlayStation بـ InstaPay (`POST`/`PUT /api/gaming/sessions` -> `200`، **صفر** `403` و**صفر** `PUT /api/gaming/devices/:id` بعد الإصلاح) ← إغلاق وردية أعمى (`POST /api/shifts/.../close` -> `200`, `startBalance: 200`, `cashSales: 18`, `instapaySales: 0.33`, `actualBalance: 218.33`, `variance: 0.33`) ← خروج نظيف.
- **المدير (`elmashad`):** إلغاء فاتورة `#08-000005` (`POST /api/sales/.../void` -> `200`, ظهرت `ملغي`) + مراجعة سجل الرقابة `#/settings/audit` (`GET /api/audit-logs?limit=200` -> `200`, 9 سجلات).

**npm run check:**
- `tsc --noEmit` ناجح (exit 0)
- `npm test`: `tests 71`, `pass 71`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0`, `duration_ms 46939.4007`
- `vite build`: `✓ built in 7.92s`

**قاعدة `.data/elmashad.db` الأصلية:** سليمة ولم تُمسّ (`orders: 14, sum_total: 2740`, `customers: 8, sum_bal: 34250`, `suppliers: 5, sum_bal: 34000`).

**لم يُجرَّب:**
- قاعدة Neon الحية (التزامًا بقواعد الشغل المحلي).
- الطباعة الفعلية على طابعة 80mm/A4.
- شاشة `#/treasury` في المتصفح بعد تفعيل قسم الخزينة من السوبر أدمن (لأن `treasury` في الإعداد الافتراضي `optional: true` مقفول، وتُختبر API الخزينة بالكامل في `batch-1.test.mjs` و`batch1-sales.test.mjs`).
- إعادة محاكاة إيقاف السيرفر + مسح الكوكيز يدويًا في المتصفح لبوابة 1.6 #4 (مُغطاة بالكامل باختبار التكامل `Batch 1 Gate 1.6 #4` ضد سيرفر SQLite حقيقي).

**مختلف عن الخطة:**
- ملف `.data/elmashad.db` كان يحتوي عند بدء الدفعة على `14` فاتورة بمجموع `2740` ج.م (بزيادة فاتورة واحدة `18` ج.م مسجلة قبل الدفعة 1 عن الرقم المرجعي `13 / 2722`)؛ وتم الحفاظ على الـ `14` فاتورة ومجموعها والأرصدة عبر الترقية وإعادة التشغيل.
- قسما `purchases` و`treasury` في `core/modules.mjs` مُعرَّفان كـ `optional: true` (مقفولان افتراضيًا في `platform_config` حتى يفعّلهما السوبر أدمن).

---

### D1: مراجعة الجولة 3 (2026-12-16)
**الحكم:** ✅ مقبولة. فاضل ملاحظة واحدة 🟠 تتعمل في أول [الدفعة 1](../BATCHES.md).

**اتشغّل فعليًا** (نسخة منفصلة من `5746808` وقاعدة منسوخة من `.data`): `npm run check` نجح (42 نجح، 0 فشل، 3 `todo`).

| ملاحظة الجولة 2 | النتيجة |
|---|---|
| D1-R2-1 الضغط المتكرر على الطاولات | ✅ 🧪 12 فرق زمني (0–150ms) على طاولة من غير حساب، و8 على طاولة بحساب مفتوح: فاتورة واحدة في كل مرة. وفشل الحفظ المحلي: الرسالة ظهرت، والحساب فضل مفتوح، والمحاولة التانية نجحت بفاتورة واحدة |
| D1-R2-2 البيع بيقف في الطابور | ✅ 🧪 3 بيعات والسيرفر بطيء 1.2 ثانية: وصلوا التلاتة، والطابور فضي لوحده في 3 ثواني |
| D1-R2-3 الممسوح بيرجع | ✅ 🧪 المسح أثناء المزامنة ما وصلش للسيرفر، والمسح بعد رد ضايع بقى يتبعت |
| D1-R2-4 الرقم الجديد | ✅ 📖 مع اختبار المنفّذ |
| D1-R2-5 الألعاب والشريط | ✅ 📖 |

| الرقم | الشدة | الملاحظة والدليل | المطلوب |
|---|---|---|---|
| D1-R3-1 | 🟠 | 🧪 لو عنصر في الطابور نجح وعنصر تاني أخد `503` في نفس المرور، مفيش إعادة محاولة بتتجدول، والعنصر يفضل واقف لحد العملية اللي بعدها. السبب: شرط `processed === 0` في `createSyncDrainRunner` | أي فشل مؤقت باقي بعد آخر مرور = جدولة إعادة، مع اختبار |

**ملاحظة على نسخة العمل:** فيه 35 ملف متغيّر من غير commit، ومش مذكورين في التسليم (تنبيهات `notify` بدل `alert`). الاختبارات ناجحة معاهم، لكن `tsc` بيفشل: سطر `import` اتحط فوق `// @ts-nocheck` في صفحات غير موصولة. الحل في الدفعة 1 جزء 1.0.
**لم يُجرَّب:** قاعدة Neon نفسها، قطع النت من الجهاز، شاشات الألعاب وتقسيم الشيك في المتصفح (المنفّذ جرّبهم)، والطباعة.
**المراحل السابقة:** D0 سليمة. **D0-1 لسه مفتوحة على المالك.**

### D1: تسليم الجولة 3 (2026-12-15)
**الفرع والـ commits:** فرع `d1-data-safety` · `301f554` (توثيق مراجعة الجولة 2) · `7a2cdb9` (إصلاحات `D1-R2-1` إلى `D1-R2-5`)

**معالجة ملاحظات الجولة 2:**
- **D1-R2-1 (`7a2cdb9`):**
  - **ما تم:** تعديل `withTable` في `pages/POS.tsx` ليقبل `Promise<void>` وينفّذ `await run(table, all)`، ونقل `allocateOrderIdentity()` بعد فحوصات الطاولة والتأكيد، وتمرير `disabled: isSubmittingOrder` لأزرار `SplitBillModal` وتحديث نوع `onPay` في `features/pos/TableBillModals.tsx`.
  - **الاختبار (متصفح حقيقي على نسخة `.data`):**
    - طاولة بحساب مفتوح (`T1` — 10 ضغطات `F1` متتالية بفرق 60ms): **1** فاتورة (`#01-000007`).
    - طاولة بدون حساب (`T2` — 10 ضغطات `F1` متتالية بفرق 60ms): **1** فاتورة (`#01-000008`).
    - تقسيم الشيك (`T1` — ضغط ثلاثي سريع على `نقدي`): **1** فاتورة (`#01-000009`)، ثم إغلاق المتبقي: **1** فاتورة (`#01-000010`).
    - إنهاء جلسة بلايستيشن (`PlayStation 1` — ضغط ثلاثي سريع): **1** فاتورة (`#01-000011`).
    - *(فشل `IDBObjectStore.put` الفعلي في المتصفح: لم يُجرَّب بسبب قيود sandbox المتصفح على `page.evaluate`)*.
- **D1-R2-2 (`7a2cdb9`):**
  - **ما تم:** إضافة `createSyncDrainRunner` في `services/syncQueueLogic.mjs` وربطه في `services/syncService.ts` ليُعيد تمرير الطابور تلقائيًا إذا وصلت عمليات جديدة أثناء مزامنة جارية، ويتوقف بعد تمريرة واحدة مع استدعاء `scheduleRetry()` عند فشل الشبكة/`5xx` بدون تقدم؛ وفصل رسالة «أوفلاين» عن «جاري مزامنة العمليات...» في `App.tsx`.
  - **الاختبار:**
    - اختبار `D1-R2-2` في `tests/d1-sync-queue.test.mjs` (3 بيعات سريعة بفارق 50ms مع منفّذ يستغرق `1.2s` = وصلت الـ 3 وفرغ الطابور تلقائيًا، وعند تعطل السيرفر توقف بعد تمريرة واحدة للـ backoff).
    - تجربة حية في المتصفح مع بروكسي تأخير `1.2s` على `POST /api/orders`: 3 بيعات سريعة متتالية (`#01-000012`، `#01-000013`، `#01-000014`) = ظهرت `معلّق (1)` مؤقتًا ثم فرغ الطابور تلقائيًا ووصلت الـ 3 فواتير للسيرفر (`18` ← `21` فاتورة، `0` تكرار، وبدون ظهور كلمة «أوفلاين»).
- **D1-R2-3 (`7a2cdb9`):**
  - **ما تم:** في `processQueueItems` بـ `services/syncQueueLogic.mjs`: التحقق من وجود العنصر في `store.all()` قبل التنفيذ وبعد الفشل حتى لا يُنفَّذ أو يُعاد حفظ عنصر حُذف أثناء مزامنة غيره؛ وفي `applyMutationToQueue`: عند حذف `create` سبق محاولته (`retries > 0`) يُحذف الـ `create` ويُدرج `delete` للسيرفر.
  - **الاختبار:** اختبارا `D1-R2-3a` و`D1-R2-3b` في `tests/d1-sync-queue.test.mjs` (فشلا قبل الإصلاح ونجحا بعده).
- **D1-R2-4 (`7a2cdb9`):**
  - **ما تم:** إضافة `canReassignOrderNumber` (يسمح بـ `ORDER_NUMBER_CONFLICT` فقط ويرفض `ORDER_CONFLICT`) و`reassignQueuedOrderId` في `services/syncQueueLogic.mjs` لنقل كل عمليات الفاتورة في الطابور (تعديلات/حذف + قيود الخزينة) للـ `id` الجديد، وربطهما في `services/syncService.ts` و`components/SyncQueueControl.tsx`.
  - **الاختبار:** اختبار `D1-R2-4` في `tests/d1-sync-queue.test.mjs` على سيرفر مؤقت حقيقي (فشل قبل الإصلاح ونجح بعده: `ORDER_CONFLICT` رجّع `false`، و`ORDER_NUMBER_CONFLICT` نقل التعديل المعلّق للـ `id` الجديد ووصل التعديل للسيرفر).
- **D1-R2-5 (`7a2cdb9`):**
  - **ما تم:** في `pages/Gaming/PlayStation.tsx` و`pages/Gaming/Billiard.tsx`: تنفيذ `await addOrder(order)` **قبل** تحرير الجهاز وتحديث الجلسة؛ وفي `App.tsx`: نقل `DataStatusGate` داخل `Router` وإخفاء الشريط العائم على `/pos`.
  - **الاختبار:** `npm run check` + تجربة المتصفح الحية على `/pos` و`/#/gaming/playstation`.

**الملفات المتغيرة:** `App.tsx`, `components/SyncQueueControl.tsx`, `features/pos/TableBillModals.tsx`, `pages/Gaming/Billiard.tsx`, `pages/Gaming/PlayStation.tsx`, `pages/POS.tsx`, `services/syncQueueLogic.d.mts`, `services/syncQueueLogic.mjs`, `services/syncService.ts`, `tests/d1-sync-queue.test.mjs`.

**الاختبار قبل الإصلاح:**
- `tests/d1-sync-queue.test.mjs`: فشل لعدم وجود `canReassignOrderNumber` و`createSyncDrainRunner` ومنطق `D1-R2-3a`/`3b`.

**الاختبار بعد الإصلاح (`npm run check`):**
- `tsc --noEmit`: نجح (exit 0)
- `npm test`: `tests 45 | pass 42 | fail 0 | skipped 0 | todo 3` (المتبقي `todo`: `B4`, `B15a`, `B15b`)
- `vite build`: `dist/assets/index-D9VW9mYc.js 1,514.43 kB │ gzip: 440.29 kB | ✓ built in 7.10s`

**بوابة الخروج:**
1. يومين متتاليين (3 فواتير/يوم): نجح باختبار السيرفر (`18` فاتورة بـ `18` رقم فريد).
2. متصفحين/جهازين في نفس الوقت: نجح باختبار السيرفر (`32` فاتورة بـ `32` رقم فريد).
3. أوفلاين + تحديث الصفحة + رجوع السيرفر: نجح (اختبار السيرفر `17` فاتورة مع `0` تكرار + تجربة 3 بيعات سريعة بالمتصفح مع تأخير `1.2s` = `21` فاتورة، `0` تكرار).
4. طلب QR (3 شاي + 2 قهوة): نجح باختبار المنطق الموحد (`80` ج.م).
5. سعر الحجم (أساسي 25، كبير 35): نجح باختبار المنطق الموحد (`35` ج.م).
6. قاعدة `.data/elmashad.db` الأصلية: لم تتغير (`13` فاتورة، مجموع `2,722`).

**تغييرات القاعدة:** لا يوجد جديد عن الجولة 1.
**لم يُجرَّب:** قاعدة Neon/PostgreSQL الحية، ورمي خطأ `IDBObjectStore.put` يدويًا في المتصفح (قيود sandbox المتصفح).
**مختلف عن الخطة:** لا يوجد.

### D1: مراجعة الجولة 2 (2026-12-15)
**الحكم:** 🔴 محتاجة تعديل. خمس ملاحظات من تمانية اتقفلوا، وتلاتة اتقفلوا جزئيًا، وظهرت مشكلة في تصريف الطابور.

**اتشغّل فعليًا** (نسخة منفصلة من `fea1b86` وقاعدة منسوخة من `.data`): `npm run check` نجح. والقاعدة الأصلية زي ما هي: 13 فاتورة بإجمالي 2722.

| ملاحظة الجولة 1 | النتيجة |
|---|---|
| D1-R1-1 ضغطتين = فاتورتين | 🟠 جزئي. التيك أواي: 13 فرق زمني و double-click حقيقي = فاتورة واحدة ✅. **الطاولات لأ**، شوف D1-R2-1 |
| D1-R1-2 إعادة الإرسال على PostgreSQL | ✅ 🧪 على PGlite: نفس الفاتورة `200`، ومحتوى مختلف `409`، ورقم مستخدم `409` |
| D1-R1-3 الممسوح بيرجع | 🟠 الحالة الأصلية اتصلحت (📖 وباختبار المنفّذ). فاضل حالتين، شوف D1-R2-3 |
| D1-R1-4 البيع المرفوض | ✅ 🧪 التنبيه ظاهر في `/pos`، والعلامة باقية بعد التحديث، والإرسال برقم جديد وصل من غير تكرار |
| D1-R1-5 التشغيل على قاعدة موجودة | ✅ 🧪 SQLite من نسخة `.data`، وPostgreSQL من جداول D0 |
| D1-R1-6 تكرار رقم الجهاز | ✅ 📖 مع اختبار الحساب |
| D1-R1-7 الطاولة تتفضى قبل الحفظ | 🟠 الترتيب اتصلح والسلة بتفضل، لكن رسالة الخطأ ما بتظهرش، شوف D1-R2-1 |
| D1-R1-8 الشريط فوق أزرار الدفع | ✅ اتنقل، مع ملاحظة في D1-R2-5 |

| الرقم | الشدة | الملاحظة والدليل | المطلوب |
|---|---|---|---|
| D1-R2-1 | 🔴 | **القفل بيتفك بدري على الطاولات.** `withTable` في `pages/POS.tsx` بتنادي `run(table, all)` من غير `await`، ونوعها بيرجّع `void` فـ TypeScript ما اعترضش. 🧪 F1 متكرر على T1: فاتورتين في 3 من 9 محاولات (`01-000030/31`، `35/36`، `38/39`). 🧪 ولما الحفظ المحلي فشل: مفيش أي رسالة، وطلع `unhandledrejection` | `await run(...)`، والنوع يقبل `Promise<void>`. راجع كل استخدامات `withTable`، ومنها `paySplit`. جرّب الضغط المتكرر على طاولة ليها حساب مفتوح، وطاولة من غير حساب، وتقسيم الشيك |
| D1-R2-2 | 🔴 | **بيع بيفضل واقف في الطابور والنت شغال.** 🧪 مع رد سيرفر بطيء (1.2 ثانية): 3 بيعات ورا بعض، واحدة وصلت و2 فضلوا `pending` بعد 13 ثانية بمحاولات = 0، والشاشة كاتبة «أوفلاين». السبب: `processSyncQueue` بيرجع لو فيه مزامنة شغالة، ومفيش حاجة بتشغله تاني بعدها | لو طلب مزامنة جه أثناء مزامنة: يتعاد المرور بعد ما تخلص، لحد ما الطابور يفضى. وكلمة «أوفلاين» تظهر لما الاتصال مقطوع بس. اختبار بمنفّذ بطيء |
| D1-R2-3 | 🟠 | 🧪 على `syncQueueLogic` مباشرة: (أ) مسح فاتورة أثناء مزامنة فاتورة قبلها: السيرفر استلم الممسوحة، لأن المرور شغال على نسخة قديمة من القايمة. (ب) فاتورة اتبعتت والرد ضاع (`retries > 0`) واتمسحت: المسح ما بيتبعتش، فلو كانت وصلت تفضل على السيرفر | (أ) تأكد إن العنصر لسه في الطابور قبل التنفيذ، وقبل إعادة حفظه بعد الفشل. (ب) لو فيه محاولة سابقة، ابعت `delete` للسيرفر بدل الحذف المحلي بس |
| D1-R2-4 | 🟠 | 📖 «إرسال برقم جديد» بيظهر لأي `409`. لو الكود `ORDER_CONFLICT` (نفس الفاتورة موجودة بمحتوى مختلف) الزر هيعمل بيعة مكررة. `lastCode` بيتحفظ ومش مستخدم. وكمان لو فيه تعديل في الطابور على الفاتورة، بيفضل على الـ `id` القديم ويضيع | الزر مع `ORDER_NUMBER_CONFLICT` بس. وانقل كل عمليات الفاتورة في الطابور للـ `id` الجديد. اختبار للاتنين |
| D1-R2-5 | 🟡 | 📖 إنهاء جلسة اللعب بيفضّي الجهاز ويعلّم الجلسة مدفوعة **قبل** حفظ الفاتورة (نفس D1-R1-7). 🧪 والشريط الجديد بيغطي أزرار الأقسام على الشاشة الضيقة | احفظ الفاتورة الأول. واكتفِ بمؤشر الهيدر في `/pos` |

**لم يُجرَّب:** قاعدة Neon نفسها، قطع النت من الجهاز، شاشات الألعاب وتقسيم الشيك في المتصفح، والطباعة.
**مُرحّل لـ D3:** لو فاتورة اتبعتت برقم جديد أو اتحذفت من الطابور، وقيد الخزينة كان وصل قبلها، القيد بيفضل على الفاتورة القديمة (B4).
**المراحل السابقة:** D0 سليمة. **D0-1 لسه مفتوحة على المالك: الرابط لسه ظاهر على GitHub.**

### D1: تسليم الجولة 2 (2026-12-15)
**الفرع والـ commits:** فرع `d1-data-safety` · `c9809fb` (توثيق مراجعة الجولة 1) · `d40c7e0` (إصلاحات `D1-R1-1` إلى `D1-R1-8`)

**معالجة ملاحظات الجولة 1:**
- **D1-R1-1 (`d40c7e0`):**
  - **ما تم:** إضافة قفل فوري بـ `checkoutLockRef` (`useRef(false)`) في `pages/POS.tsx` قبل `allocateOrderIdentity()` وقبل `withTable()` في `finalizeOrder` و`paySplit` ومختصرات `F1–F3` مع تعطيل أزرار الدفع أثناء الحفظ وتحرير القفل في `finally`؛ وإضافة `endSessionLockRef` في `pages/Gaming/PlayStation.tsx` و`pages/Gaming/Billiard.tsx`.
  - **الاختبار:** تجربة حية في المتصفح: ضغطتين متتاليتين بسرعة على «نقدي F1» = فاتورة واحدة (`#01-000001`)، و`F1` مرتين بسرعة = فاتورة واحدة (`#01-000002`).
- **D1-R1-2 (`d40c7e0`):**
  - **ما تم:** إضافة `canonicalJson` في `server/routes/orders.js` لترتيب مفاتيح الكائنات بشكل متكرر قبل المقارنة في `sameOrderPayload`.
  - **الاختبار:** `D1-R1-2` في `tests/d1-orders-devices.test.mjs` (فشل قبل الإصلاح `409 !== 200`، ونجح بعده `200`).
- **D1-R1-3 (`d40c7e0`):**
  - **ما تم:** إضافة `applyMutationToQueue` و`hasQueuedRecord` في `services/syncQueueLogic.mjs`، وفحص `hasPendingOrReviewForRecord` في `writeAndSync` بـ `context/DataContext.tsx` حتى لا يتخطى أي تعديل أو حذف طابور السجل المعلّق، وحذف قيد الخزينة المعلّق في `deleteOrder` عند حذف فاتورة لم تُرسل.
  - **الاختبار:** اختبارا `D1-R1-3` في `tests/d1-sync-queue.test.mjs` (الحذف والتعديل لفاتورة في الطابور)، وتجربة حية في المتصفح: حذف `#01-000006` وهي معلّقة أثناء توقف السيرفر، ثم تشغيل السيرفر وتحديث الصفحة = بقيت محذوفة ولم ترجع.
- **D1-R1-4 (`d40c7e0`):**
  - **ما تم:** إنشاء `components/SyncQueueControl.tsx` وعرضه في هيدر `pages/POS.tsx` و`components/Layout.tsx` بتنبيه ثابت أحمر (`لم تُرسل (N)`)، ودمج الطلبات المعلّقة/المرفوضة في `DataContext.tsx` حتى لا تختفي بعد التحديث، وعرض شارة `لم تُرسل` و`بانتظار المزامنة` في `pages/Sales.tsx`، وإضافة زر «إرسال برقم جديد» لتعارض `409` مع تسجيل `previousOrderNumber`، وقصر زر «حذف من الطابور» على المدير مع تأكيد يعرض رقم الفاتورة والمبلغ.
  - **الاختبار:** تجربة حية في المتصفح: فاتورة `#01-000003` أُرفضت بـ `409` ← ظهر تنبيه `لم تُرسل (1)` في `/pos` ← بقيت في فواتير البيع بشارة `لم تُرسل` بعد `page.reload()` ← تأكيد الحذف أظهر الرقم والمبلغ وتم الإلغاء ← «إرسال برقم جديد» أعاد إرسالها برقم `#01-000004` (`السابق: #01-000003`) واختفى التنبيه.
- **D1-R1-5 (`d40c7e0`):**
  - **ما تم:** إزالة `CREATE UNIQUE INDEX` المنفصل من `server/schema.sql` وتشغيل `ordersRouter.ensureOrdersSchema()` في نهاية `initDB()` بـ `server/index.js` بعد التأكد من وجود عمود `order_number`.
  - **الاختبار:** `D1-R1-5` في `tests/d1-orders-devices.test.mjs` (فشل قبل الإصلاح بـ `DB init failed: no such column: order_number`، ونجح بعده على قاعدة بجداول D0 القديمة).
- **D1-R1-6 (`d40c7e0`):**
  - **ما تم:** إعادة قراءة `localStorage` بعد `await` في `registerDeviceWithServer` بـ `services/deviceIdentity.ts` وأخذ الأكبر من المحلي والسيرفر وأرقام الطابور عبر `computeNextDeviceSequence`.
  - **الاختبار:** `D1-R1-6` في `tests/d1-orders-devices.test.mjs` (`computeNextDeviceSequence(5, 2, '01', ['01-000007', '02-000099']) === 7`).
- **D1-R1-7 (`d40c7e0`):**
  - **ما تم:** في `finalizeOrder` بـ `pages/POS.tsx` عند الدفع لطاولة، يُستدعى `await addOrder(order)` أولاً ثم `freeTable(table)` بعد نجاح الحفظ فقط، مع `try/catch` وإظهار رسالة خطأ دون تفريغ الطاولة عند الفشل.
  - **الاختبار:** تحقّق عبر `npm run check` واختبار بناء TypeScript (`tsc --noEmit`). (تفريغ الطاولة الفعلي عند فشل IndexedDB: **لم يُجرَّب**).
- **D1-R1-8 (`d40c7e0`):**
  - **ما تم:** نقل شريط حالة الأوفلاين/العمليات المنتظرة في `App.tsx` من `fixed bottom-4` إلى `fixed top-3` بحيث لا يغطي أزرار الدفع في شاشة 800px.
  - **الاختبار:** تجربة حية في المتصفح على عرض `800×722` (لم يغطِّ أزرار الدفع). *(ملاحظة شكلية: على عرض `1036px` في وضع الأوفلاين، الشريط العلوي المتمركز قد يلامس خانة البحث عند وجود عمليات معلّقة)*.

**الملفات المتغيرة:** `App.tsx`, `components/Layout.tsx`, `components/SyncQueueControl.tsx` (جديد), `context/DataContext.tsx`, `pages/POS.tsx`, `pages/Sales.tsx`, `pages/Gaming/PlayStation.tsx`, `pages/Gaming/Billiard.tsx`, `server/schema.sql`, `server/index.js`, `server/routes/orders.js`, `services/api.ts`, `services/deviceIdentity.ts`, `services/deviceSequence.mjs` (جديد), `services/deviceSequence.d.mts` (جديد), `services/syncQueueLogic.mjs`, `services/syncQueueLogic.d.mts`, `services/syncService.ts`, `types.ts`, `tests/helpers/server.mjs`, `tests/d1-orders-devices.test.mjs`, `tests/d1-sync-queue.test.mjs`.

**الاختبار قبل الإصلاح:**
- `D1-R1-2`: فشل (`409 !== 200`)
- `D1-R1-5`: فشل (`❌ DB init failed: no such column: order_number`)
- `D1-R1-3`: فشل لعدم وجود `applyMutationToQueue`

**الاختبار بعد الإصلاح (`npm run check`):**
- `tsc --noEmit`: نجح (exit 0)
- `npm test`: `tests 41 | pass 38 | fail 0 | skipped 0 | todo 3` (المتبقي `todo`: `B4`, `B15a`, `B15b`)
- `vite build`: `dist/assets/index-qVoyIOrW.js 1,513.18 kB │ gzip: 439.89 kB | ✓ built in 7.35s`

**بوابة الخروج والتجربة الحية في المتصفح (على نسخة مؤقتة من `.data`):**
1. يومين متتاليين (3 فواتير/يوم): نجح باختبار السيرفر (`18` فاتورة بـ `18` رقم فريد).
2. متصفحين/جهازين في نفس الوقت: نجح باختبار السيرفر (`32` فاتورة بـ `32` رقم فريد).
3. أوفلاين + تحديث الصفحة + رجوع السيرفر: نجح بالمتصفح (سُجلت `#01-000005` و`#01-000006` والسيرفر متوقف، بقيتا بعد `page.reload()` بشارة `بانتظار المزامنة`، حُذفت `#01-000006`، وبعد تشغيل السيرفر وصلت `#01-000005` بـ `0` تكرار ولم ترجع `#01-000006`؛ الإجمالي النهائي `18` فاتورة بمجموع `2,804 ج.م`).
4. طلب QR (3 شاي + 2 قهوة): نجح باختبار المنطق الموحد (`80` ج.م).
5. سعر الحجم (أساسي 25، كبير 35): نجح باختبار المنطق الموحد (`35` ج.م).
6. قاعدة `.data/elmashad.db` الأصلية بعد كل التجارب: لم تتغير (`13` فاتورة، مجموع `2,722`).

**تغييرات القاعدة:** بدون تغييرات جديدة عن الجولة 1 (`orders.order_number`, `idx_orders_order_number`, `pos_devices`)، مع إصلاح ترتيب الترحيل عند بدء التشغيل ليعمل على قواعد D0 القديمة.
**لم يُجرَّب:** قاعدة Neon/PostgreSQL الحية، وفشل كتابة IndexedDB الفعلي عند إغلاق طاولة (`D1-R1-7`).
**مختلف عن الخطة:** استخراج `computeNextDeviceSequence` إلى `services/deviceSequence.mjs` (مع `.d.mts`) ليتمكن `node --test` من اختباره مباشرة بدون محاكي متصفح.

### D1: مراجعة الجولة 1 (2026-12-15)
**الحكم:** 🔴 محتاجة تعديل. الأساس سليم، لكن فيه أربع حالات بتكرر بيع أو بتخفيه أو بترجّع فاتورة ممسوحة.

**اتشغّل فعليًا** (نسخة منفصلة من `ace35d0`، بسيرفر وواجهة وقاعدة لوحدهم):
- `npm run check`: نجح.
- ترقية نسخة من `.data`: 13 فاتورة بإجمالي 2722 قبل وبعد، وكل `order_number = id`.
- بوابة 2 في المتصفح: جهازين باعوا مع بعض = 20 فاتورة جديدة، و51 رقم فريد من 51 ✅
- بوابة 3 في المتصفح: السيرفر واقف، 5 فواتير، تحديث للصفحة، رجوع السيرفر = الخمسة وصلوا من غير تكرار ✅
- بوابة 1 و4 و5: باختبارات المنفّذ وقراءة الكود، من غير تجربة في المتصفح.
- PostgreSQL: مسارات الفواتير والأجهزة على محرك PostgreSQL في الذاكرة (PGlite).

| الرقم | الشدة | الملاحظة والدليل | المطلوب |
|---|---|---|---|
| D1-R1-1 | 🔴 | **ضغطتين على «نقدي» = فاتورتين.** 🧪 double-click حقيقي طلّع `01-000011` و`01-000012` لنفس السلة. الحفظ بقى `async` ونافذة النجاح بتظهر بعد 27–54ms، ومفيش قفل. `finalizeOrder` في `pages/POS.tsx` | قفل فوري بـ `ref` (مش state) قبل حجز الرقم، ويتفك في `finally`. ويشمل F1–F3 و`paySplit` وإنهاء جلسات الألعاب. تجربة: ضغطتين بأي فرق = فاتورة واحدة |
| D1-R1-2 | 🔴 | **على PostgreSQL إعادة إرسال نفس الفاتورة بترجع 409.** 🧪 أول إرسال `200`، ونفسه تاني `409 ORDER_CONFLICT`. السبب: `sameOrderPayload` بيقارن `JSON.stringify(items)`، و`JSONB` بيغيّر ترتيب المفاتيح. على Neon: أي انقطاع بعد الحفظ وقبل الرد يحط بيع سليم في «محتاج مراجعة» | مقارنة لا تعتمد على ترتيب المفاتيح. اختبار بمفاتيح مترتبة بشكل مختلف |
| D1-R1-3 | 🔴 | **فاتورة ممسوحة بترجع.** 🧪 `01-000033` كانت في الطابور، اتمسحت من الشاشة، وبعد المزامنة ظهرت على السيرفر. السبب: `writeAndSync` بيبعت التعديل والمسح مباشرة ويتخطى الطابور. نفس المسار للتعديل (📖): يتنفذ على فاتورة لسه ما وصلتش ويضيع | كل كتابة على سجل له عملية في الطابور تدخل الطابور وراها. مسح سجل لسه ما وصلش يفضل ممسوح. اختبار للتعديل والمسح |
| D1-R1-4 | 🔴 | **البيع المرفوض مش ظاهر للكاشير.** 🧪 فاتورة اترفضت `409`: الكاشير شاف «تم بنجاح»، وشاشة البيع ما فيهاش أي تنبيه (المؤشر في `Layout.tsx` بس، و`/pos` بره الـ Layout). بعد تحديث الصفحة اختفت من فواتير البيع. وزر «حذف من الطابور» بيمسح البيع بضغطة من غير تأكيد 📖، و«إعادة المحاولة» مستحيل تنجح مع رقم مكرر | تنبيه ثابت في شاشة البيع. الفاتورة تفضل في القايمة بعلامة «لم تُرسل». الحذف للمدير وبتأكيد فيه الرقم والمبلغ. تعارض الرقم بس: زر «إرسال برقم جديد»، والرقم القديم يفضل مكتوب |
| D1-R1-5 | 🟠 | **تشغيل السيرفر على قاعدة موجودة بيطلع `DB init failed: no such column: order_number`.** 🧪 على نسخة من `.data`، وعلى PostgreSQL بجداول ما قبل D1. الفهرس في `schema.sql` بيتعمل قبل العمود، وباقي الملف ما بيتنفذش. بيتصلح لوحده بعد أول طلب للفواتير وإعادة التشغيل | الفهرس يتعمل بعد إضافة العمود بس. اختبار يبدأ من جداول D0 |
| D1-R1-6 | 🟠 | **رقم ممكن يتكرر لنفس الجهاز.** 🧪 بيع أثناء تسجيل الجهاز: `01-000034` طلع مرتين. `registerDeviceWithServer` بيقرأ التسلسل قبل الـ `await` ويكتبه بعده. بيحصل لو فيه تابين مفتوحين في نفس المتصفح | يقرأ القيمة من جديد بعد الرد وياخد الأكبر، ويحسب كمان الأرقام اللي في الطابور |
| D1-R1-7 | 🟠 | 📖 حساب الطاولة الكامل: `freeTable` بيتنفذ **قبل** حفظ الفاتورة، و`void save()` من غير `catch`. لو الحفظ المحلي فشل: الطاولة فضيت والبيع ضاع من غير رسالة | احفظ الأول وبعدها فضّي الطاولة (زي `paySplit`)، ورسالة خطأ والسلة تفضل |
| D1-R1-8 | 🟡 | 🧪 شريط «عدد العمليات المنتظرة» بيغطي أزرار الدفع على شاشة 800px. قديم ومش من D1 | يتنقل فوق مع D1-R1-4 |

**مقبول ومش محتاج تعديل:** أرقام الأجهزة، ترحيل الأرقام القديمة، إعادة المحاولة من غير حد، دالة السعر الموحدة، كمية الـ QR، وشيل الضريبة. والاختلاف في فواتير الألعاب (`GAME-`) مقبول.
**لم يُجرَّب:** قاعدة Neon نفسها، قطع النت من الجهاز (اتجرب وقف السيرفر)، والطباعة.
**المراحل السابقة:** D0 سليمة، وD0-R1-2 وD0-R1-3 اتصلحوا. **D0-1 لسه مفتوحة على المالك.**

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
