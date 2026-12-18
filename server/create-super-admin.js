// Creates a super admin from the command line (the first one has to come from here):
//   npm run super-admin -- <email> "<name>"          on the database in .env
//   npm run super-admin:local -- <email> "<name>"    on the local development database
// The password comes from SUPER_ADMIN_PASSWORD, or a random one is generated.
// With --save the credentials are written to .data/dev.env instead of being printed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const args = process.argv.slice(2);
const local = args.includes('--local');
const save = args.includes('--save');
const [email, name = 'Super Admin'] = args.filter(a => !a.startsWith('--'));

if (local) {
  process.env.NEON_DATABASE_URL = '';
  process.env.DATABASE_URL = '';
  process.env.LOCAL_DB_PATH ??= path.join(__dirname, '..', '.data', 'elmashad.db');
}
require('dotenv').config({ quiet: true });

(async () => {
  if (!email) throw new Error('Usage: npm run super-admin -- <email> "<name>"');
  const { createAdmin } = require('./platform/auth');
  const password = process.env.SUPER_ADMIN_PASSWORD || crypto.randomBytes(12).toString('base64url');
  const admin = await createAdmin({ email, name, password });
  if (save) {
    const file = path.join(__dirname, '..', '.data', 'dev.env');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `SUPER_ADMIN_EMAIL=${admin.email}\nSUPER_ADMIN_PASSWORD=${password}\n`);
    console.log(`Super admin ${admin.email} created. Credentials saved in ${file}`);
  } else {
    console.log(`Super admin ${admin.email} created.`);
    if (!process.env.SUPER_ADMIN_PASSWORD) console.log(`Password (shown once): ${password}`);
  }
  process.exit(0);
})().catch(err => {
  console.error(err.fields ? Object.values(err.fields).join('\n') : err.message);
  process.exit(1);
});
