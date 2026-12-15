// Runs the API and the UI against a private local database in .data/ (never the cloud database in .env).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = {
  ...process.env,
  // Set but empty: dotenv does not override existing variables, so the cloud URL in .env is ignored.
  NEON_DATABASE_URL: '',
  DATABASE_URL: '',
  LOCAL_DB_PATH: path.join(root, '.data', 'elmashad.db'),
};

const children = [
  ['server/index.js'],
  ['node_modules/vite/bin/vite.js'],
].map(args => spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' }));

const stop = code => {
  for (const child of children) child.kill();
  process.exit(code ?? 0);
};
for (const child of children) child.on('exit', stop);
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
