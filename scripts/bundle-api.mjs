// Bundles the Express server (CommonJS) together with the shared ESM modules in /core into one
// CommonJS file. Vercel's Node runtime cannot require() ES modules, so the API function loads this
// bundle instead of the source tree. Runs as part of `npm run build`.
import { build } from 'esbuild';

await build({
  entryPoints: ['server/index.js'],
  outfile: 'build-server/index.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  logLevel: 'info',
  // Optional / lazily loaded native or WASM drivers stay out of the bundle.
  external: ['pg-native', 'cloudflare:sockets', 'better-sqlite3', '@electric-sql/pglite', 'node:sqlite'],
});
