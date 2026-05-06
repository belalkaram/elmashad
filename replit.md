# Smart Cafeteria POS

A cafeteria/coffee-shop POS and accounting system (Arabic RTL UI) with gaming session management (PlayStation & Billiard).

## Run & Operate

- `npm run dev` — start dev server on port 5000
- `npm run build` — production build
- No backend — all data in localStorage

## Stack

- React 19 + TypeScript
- Vite 5 (bundler & dev server)
- React Router DOM 6 (HashRouter)
- Zustand (cart + toast stores)
- Recharts (charts)
- Tailwind CSS (CDN via index.html)
- localStorage (all data persistence)

## Where things live

- `App.tsx` — root router (cafeteria-only routes; Kitchen & Purchases removed)
- `components/Layout.tsx` — collapsed/expanded sidebar (Kitchen & Purchases removed)
- `pages/POS.tsx` — POS with Takeaway/Customer order types; Cash/InstaPay/Credit payments; held orders panel
- `pages/Gaming/PlayStation.tsx` — PS device & session management
- `pages/Gaming/Billiard.tsx` — billiard table & session management
- `pages/Sales.tsx` — sales invoices: 7-column table (Order#, Employee, Items, Type, Customer, Total+badge, Actions)
- `pages/Inventory/` — stock balances & movement
- `pages/Customers.tsx`, `pages/Suppliers.tsx` — parties
- `pages/Menu.tsx`, `pages/Categories.tsx` — catalog management
- `context/DataContext.tsx` — all app data; includes `updateOrder(id, updates)`
- `store/cartStore.ts` — HeldOrder v3 with orderType/customerName/customerId/label
- `features/pos/hooks/useCartCalculation.ts` — cart totals
- `types.ts` — all shared TypeScript types incl. GamingDevice, GamingSession, Table

## Architecture decisions

- HashRouter used for Electron file:// compat (kept for portability)
- Gaming sessions stored under `ps_devices`, `ps_sessions`, `billiard_devices`, `billiard_sessions` in localStorage
- Order.type is `'takeaway' | 'customer'` (no dine-in / delivery / tables)
- Order.paymentMethod is `'cash' | 'instapay' | 'credit'` (no 'card')
- Held orders store full metadata (orderType, customerName, customerId, label) so resuming restores full context
- Old ERP modules (Manufacturing, HR, Accounting, MobileSales, SalesTeam, Tables, Kitchen, Purchases) remain on disk but are unreachable — dead code

## Product

- POS: Takeaway or Customer order type; Cash/InstaPay/Credit payment; held orders panel with resume/edit/delete/rename
- Sales Invoices: 7-column table with items detail, employee, customer, payment badge; view/edit/print actions; edit modal (customer, payment, type, status)
- Dashboard, inventory with stock movement, menu & category management
- Customers & Suppliers management
- PlayStation sessions: device CRUD, start/end session, auto-billing by hour
- Billiard sessions: table CRUD, start/end session, auto-billing by hour
- Both gaming modules: optional customer linking, cash/card payment, history log

## User preferences

_Populate as you build_

## Gotchas

- Tailwind CSS loaded via CDN — no PostCSS plugin
- `database/` files reference Electron/Node APIs — no-ops in browser
- Gaming session timers refresh every 30 s (not real-time)
- Cart store key: `smart-pos-cart-storage-v3` (breaking change from v2)
- DataContext "useData" export causes Vite HMR full reload (not a bug)

## Pointers

- Vite config: `vite.config.ts`
- Seed data: `seedData.ts`, `constants.ts`
- Types: `types.ts`
