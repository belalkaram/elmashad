// Creates or resets the cafe's own owner/admin login (the one used on /login):
//   $env:ADMIN_PASSWORD="..."; npm run set-admin -- <username> "<display name>"      (database in .env)
//   $env:ADMIN_PASSWORD="..."; npm run set-admin -- <username> "<name>" --local     (local dev database)
// Also unlocks the account and signs out its open sessions.
const path = require('path');

const args = process.argv.slice(2);
const local = args.includes('--local');
const [username, name = 'المدير'] = args.filter(a => !a.startsWith('--'));

if (local) {
  process.env.NEON_DATABASE_URL = '';
  process.env.DATABASE_URL = '';
  process.env.LOCAL_DB_PATH ??= path.join(__dirname, '..', '.data', 'elmashad.db');
}
require('dotenv').config({ quiet: true });

(async () => {
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) throw new Error('Usage: set ADMIN_PASSWORD, then: npm run set-admin -- <username> "<name>"');
  if (password.length < 8) throw new Error('ADMIN_PASSWORD must be at least 8 characters');
  process.env.SKIP_LISTEN = '1';
  const { query } = require('./db');
  const { hashPassword } = require('./lib/authCore');
  await require('./index').initDB(); // creates tables (+ demo data on an empty DB) and the auth schema
  const user = String(username).trim().toLowerCase();
  const hash = await hashPassword(password);
  const { rows } = await query("SELECT id FROM app_users WHERE id='usr-owner'");
  if (rows.length) {
    await query(
      `UPDATE app_users SET username=$2, name=$3, password_hash=$4, is_active=TRUE, failed_attempts=0, locked_until=NULL, updated_at=NOW() WHERE id=$1`,
      ['usr-owner', user, name, hash]
    );
    await query('DELETE FROM app_sessions WHERE user_id=$1', ['usr-owner']);
  } else {
    await query(
      `INSERT INTO app_users (id, username, name, role, password_hash, employee_id, is_active) VALUES ($1,$2,$3,'admin',$4,NULL,TRUE)`,
      ['usr-owner', user, name, hash]
    );
  }
  console.log(`Admin "${user}" is ready. Sign in at /login.`);
  process.exit(0);
})().catch(err => { console.error(err.message); process.exit(1); });
