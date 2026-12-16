import { DatabaseSync } from 'node:sqlite';

/**
 * Creates a synthetic pre-D2/D3/D4 legacy SQLite database at `dbPath`
 * so tests never read personal `.data/elmashad.db`.
 *
 * Baseline totals:
 *  - 13 completed orders summing to 2722
 *  - 2 customers summing to 34250
 *  - 2 suppliers summing to 34000
 *  - 5 employees with plaintext passwords + plaintext adminPassword in app_settings
 *  - 1 legacy open shift with user_id = 'M4D CAFE'
 */
export function createLegacyFixtureDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE app_settings (
        id INTEGER PRIMARY KEY,
        data TEXT,
        updated_at TEXT
      );
      CREATE TABLE categories (
        id TEXT PRIMARY KEY, name_ar TEXT, name_en TEXT, icon TEXT, updated_at TEXT
      );
      CREATE TABLE menu_items (
        id TEXT PRIMARY KEY, name_ar TEXT, name_en TEXT, base_price REAL, cost REAL,
        category_id TEXT, image TEXT, available INTEGER, variants TEXT, addons TEXT, recipe TEXT, updated_at TEXT
      );
      CREATE TABLE orders (
        id TEXT PRIMARY KEY, items TEXT, subtotal REAL, discount REAL, tax REAL, service_charge REAL,
        total REAL, payment_method TEXT, amount_received REAL, change_amount REAL,
        customer_id TEXT, customer_name TEXT, type TEXT, status TEXT,
        table_id TEXT, table_name TEXT, created_at TEXT, completed_at TEXT,
        shift_id TEXT, performed_by TEXT, updated_at TEXT
      );
      CREATE TABLE customers (
        id TEXT PRIMARY KEY, name TEXT, phone TEXT, address TEXT, balance REAL DEFAULT 0, updated_at TEXT
      );
      CREATE TABLE suppliers (
        id TEXT PRIMARY KEY, name TEXT, phone TEXT, company TEXT, balance REAL DEFAULT 0, updated_at TEXT
      );
      CREATE TABLE warehouses (
        id TEXT PRIMARY KEY, name TEXT, location TEXT, updated_at TEXT
      );
      CREATE TABLE inventory_items (
        id TEXT PRIMARY KEY, name_ar TEXT, name_en TEXT, unit TEXT, min_level REAL,
        cost_per_unit REAL, warehouse_quantities TEXT, updated_at TEXT
      );
      CREATE TABLE stock_movements (
        id TEXT PRIMARY KEY, item_id TEXT, warehouse_id TEXT, type TEXT, quantity REAL,
        date TEXT, reference_id TEXT, note TEXT, updated_at TEXT
      );
      CREATE TABLE purchases (
        id TEXT PRIMARY KEY, supplier_id TEXT, supplier_name TEXT, items TEXT,
        total_amount REAL, paid_amount REAL, payment_method TEXT, date TEXT, notes TEXT, updated_at TEXT
      );
      CREATE TABLE treasury_transactions (
        id TEXT PRIMARY KEY, type TEXT, category TEXT, amount REAL, date TEXT,
        description TEXT, reference_id TEXT, performed_by TEXT, updated_at TEXT
      );
      CREATE TABLE employees (
        id TEXT PRIMARY KEY, name_ar TEXT, name_en TEXT, role TEXT, username TEXT, password TEXT,
        phone TEXT, salary REAL, active INTEGER DEFAULT 1, updated_at TEXT
      );
      CREATE TABLE attendance_records (
        id TEXT PRIMARY KEY, employee_id TEXT, date TEXT, check_in TEXT, check_out TEXT, status TEXT, updated_at TEXT
      );
      CREATE TABLE loans (
        id TEXT PRIMARY KEY, employee_id TEXT, amount REAL, reason TEXT, date TEXT, status TEXT, updated_at TEXT
      );
      CREATE TABLE shifts (
        id TEXT PRIMARY KEY, user_id TEXT, user_name TEXT, start_time TEXT, end_time TEXT,
        start_balance REAL, expected_balance REAL, end_balance REAL, total_sales REAL,
        cash_sales REAL, instapay_sales REAL, credit_sales REAL, expenses REAL, status TEXT, updated_at TEXT
      );
      CREATE TABLE tables (
        id TEXT PRIMARY KEY, name TEXT, capacity INTEGER, status TEXT, tab TEXT, updated_at TEXT
      );
      CREATE TABLE notifications (
        id TEXT PRIMARY KEY, title_ar TEXT, title_en TEXT, message_ar TEXT, message_en TEXT,
        type TEXT, created_at TEXT, is_read INTEGER DEFAULT 0, updated_at TEXT
      );
      CREATE TABLE gaming_devices (
        id TEXT PRIMARY KEY, name TEXT, type TEXT, hourly_rate REAL, status TEXT, updated_at TEXT
      );
      CREATE TABLE gaming_sessions (
        id TEXT PRIMARY KEY, device_id TEXT, device_name TEXT, device_type TEXT, hourly_rate REAL,
        start_time TEXT, end_time TEXT, duration_minutes INTEGER, total_amount REAL, status TEXT,
        customer_id TEXT, customer_name TEXT, payment_method TEXT, notes TEXT, updated_at TEXT
      );
      CREATE TABLE customer_orders (
        id TEXT PRIMARY KEY, customer_name TEXT, customer_phone TEXT, table_number TEXT,
        items TEXT, subtotal REAL, tax REAL, total REAL, status TEXT, session_token TEXT,
        created_at TEXT, updated_at TEXT
      );
    `);

    const now = '2026-12-10T12:00:00.000Z';
    db.prepare('INSERT INTO app_settings (id, data, updated_at) VALUES (1, ?, ?)').run(
      JSON.stringify({
        restaurantNameAr: 'M4D CAFE',
        restaurantNameEn: 'M4D CAFE',
        adminUsername: 'elmashad',
        adminPassword: 'LegacyAdmin!123',
        taxRate: 0,
        serviceRate: 0,
      }),
      now
    );

    db.prepare('INSERT INTO warehouses (id, name, location, updated_at) VALUES (?, ?, ?, ?)').run('wh-main', 'الرئيسي', 'Main', now);
    db.prepare('INSERT INTO categories (id, name_ar, name_en, icon, updated_at) VALUES (?, ?, ?, ?, ?)').run('cat-001', 'مشروبات', 'Drinks', 'Coffee', now);

    // 5 employees with plaintext passwords
    const emps = [
      ['emp-cash-1', 'محمد', 'Mohamed', 'cashier', 'mohamed', '123456'],
      ['emp-cash-2', 'أحمد', 'Ahmed', 'cashier', 'ahmed', '123456'],
      ['emp-mgr-1', 'مدير الصالة', 'Floor Manager', 'manager', 'mgr_legacy', 'MgrPass!1'],
      ['emp-chef-1', 'الشيف', 'Chef', 'chef', 'chef_legacy', 'ChefPass!1'],
      ['emp-acc-1', 'المحاسب', 'Accountant', 'accountant', 'acc_legacy', 'AccPass!1'],
    ];
    for (const [id, na, ne, role, u, p] of emps) {
      db.prepare('INSERT INTO employees (id, name_ar, name_en, role, username, password, phone, salary, active, updated_at) VALUES (?,?,?,?,?,?,?,3000,1,?)')
        .run(id, na, ne, role, u, p, '01000000000', now);
    }

    // 2 customers totaling 34250
    db.prepare('INSERT INTO customers (id, name, phone, address, balance, updated_at) VALUES (?,?,?,?,?,?)').run('cust-leg-1', 'عميل 1', '0101', '', 30000, now);
    db.prepare('INSERT INTO customers (id, name, phone, address, balance, updated_at) VALUES (?,?,?,?,?,?)').run('cust-leg-2', 'عميل 2', '0102', '', 4250, now);

    // 2 suppliers totaling 34000
    db.prepare('INSERT INTO suppliers (id, name, phone, company, balance, updated_at) VALUES (?,?,?,?,?,?)').run('sup-leg-1', 'مورد 1', '0103', 'شركة أ', 24000, now);
    db.prepare('INSERT INTO suppliers (id, name, phone, company, balance, updated_at) VALUES (?,?,?,?,?,?)').run('sup-leg-2', 'مورد 2', '0104', 'شركة ب', 10000, now);

    // Legacy open shift with user_id = 'M4D CAFE'
    db.prepare('INSERT INTO shifts (id, user_id, user_name, start_time, start_balance, total_sales, cash_sales, instapay_sales, credit_sales, expenses, status, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run('sh-leg-open', 'M4D CAFE', 'M4D CAFE', now, 200, 0, 0, 0, 0, 0, 'open', now);

    // 13 orders summing to 2722 (12 x 200 + 1 x 322 = 2722)
    for (let i = 1; i <= 13; i++) {
      const amt = i === 13 ? 322 : 200;
      db.prepare(`INSERT INTO orders (id, items, subtotal, discount, tax, service_charge, total, payment_method, amount_received, change_amount, type, status, created_at, completed_at, shift_id, performed_by, updated_at)
        VALUES (?,?,?,0,0,0,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(
          `leg-ord-${i}`,
          JSON.stringify([{ id: 'm1', nameAr: 'صنف', quantity: 1, totalItemPrice: amt }]),
          amt,
          amt,
          'cash',
          amt,
          0,
          'takeaway',
          'completed',
          now,
          now,
          'sh-leg-open',
          JSON.stringify({ name: 'elmashad', role: 'admin' }),
          now
        );
    }
  } finally {
    db.close();
  }
}
