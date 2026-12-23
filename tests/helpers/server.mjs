import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

async function removeDirWithRetries(dirPath, attempts = 8) {
  for (let i = 0; i < attempts; i++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch (err) {
      if (i === attempts - 1 || (err.code !== 'EBUSY' && err.code !== 'EPERM')) {
        throw err;
      }
      await new Promise(r => setTimeout(r, 100 * (i + 1)));
    }
  }
}

export async function startTestServer(options = {}) {
  const optEnv = options.env || {};
  const hasPg = Boolean(
    String(optEnv.DATABASE_URL || '').trim() ||
    String(optEnv.NEON_DATABASE_URL || '').trim() ||
    String(process.env.DATABASE_URL || '').trim() ||
    String(process.env.NEON_DATABASE_URL || '').trim()
  );
  if (hasPg) {
    throw new Error(
      'Refusing to start test server: DATABASE_URL or NEON_DATABASE_URL is set. Tests must run on temporary SQLite only.'
    );
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmashad-test-'));
  const dbPath = path.join(tempDir, 'test.db');
  if (options.seedDbPath) {
    for (const suffix of ['', '-wal', '-shm']) {
      const src = options.seedDbPath + suffix;
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dbPath + suffix);
      }
    }
  }
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      ...options.env,
      NEON_DATABASE_URL: '',
      DATABASE_URL: '',
      LOCAL_DB_PATH: dbPath,
      SERVER_PORT: String(port),
      NODE_ENV: 'test',
      // QR ordering is off by default in the product; the suites that order by QR need it.
      TEST_PLATFORM_MODULES: JSON.stringify({ 'cap:qr.ordering': true, ...JSON.parse(optEnv.TEST_PLATFORM_MODULES || '{}') }),
      TEST_ADMIN_PASSWORD: optEnv.TEST_ADMIN_PASSWORD || 'test-admin-password-123',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  let schemaReady = false;
  let exited = false;
  let exitCode = null;

  const exitPromise = new Promise(resolve => {
    child.once('exit', code => {
      exited = true;
      exitCode = code;
      resolve(code);
    });
  });

  child.stdout.on('data', chunk => {
    const text = chunk.toString();
    stdout += text;
    if (text.includes('Database schema initialized')) {
      schemaReady = true;
    }
    if (text.includes('PostgreSQL mode')) {
      child.kill();
    }
  });

  child.stderr.on('data', chunk => {
    stderr += chunk.toString();
  });

  const stop = async () => {
    if (!exited) {
      child.kill();
      await Promise.race([
        exitPromise,
        new Promise(r => setTimeout(r, 3000)),
      ]);
      if (!exited) {
        child.kill('SIGKILL');
        await exitPromise;
      }
    }
    await removeDirWithRetries(tempDir);
  };

  try {
    const deadline = Date.now() + (options.timeoutMs ?? 15000);
    while (Date.now() < deadline) {
      if (stdout.includes('PostgreSQL mode')) {
        throw new Error('Test server unexpectedly entered PostgreSQL mode.');
      }
      if (stderr.includes('DB init failed')) {
        throw new Error(`Test server DB init failed.\nstdout:\n${stdout}\nstderr:\n${stderr}`);
      }
      if (exited) {
        throw new Error(
          `Test server exited prematurely (code=${exitCode}).\nstdout:\n${stdout}\nstderr:\n${stderr}`
        );
      }
      if (schemaReady) {
        try {
          const res = await fetch(`${baseUrl}/api/health`);
          if (res.ok) {
            break;
          }
        } catch {
          // Server not accepting connections yet
        }
      }
      await new Promise(r => setTimeout(r, 50));
    }

    if (!schemaReady) {
      throw new Error(
        `Timed out waiting for test server schema initialization.\nstdout:\n${stdout}\nstderr:\n${stderr}`
      );
    }

    const res = await fetch(`${baseUrl}/api/health`);
    if (!res.ok) {
      throw new Error(`Test server health check failed with status ${res.status}`);
    }
  } catch (err) {
    await stop().catch(() => {});
    throw err;
  }

  function createClient() {
    const cookies = new Map();
    async function request(urlPath, init = {}) {
      const headers = { ...(init.headers || {}) };
      if (cookies.size > 0 && !headers.cookie && !headers.Cookie) {
        headers.cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
      }
      let body = init.body;
      if (body !== undefined && typeof body !== 'string') {
        body = JSON.stringify(body);
        if (!headers['content-type'] && !headers['Content-Type']) {
          headers['content-type'] = 'application/json';
        }
      }
      const response = await fetch(`${baseUrl}${urlPath}`, {
        ...init,
        headers,
        body,
      });
      const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
      for (const rawCookie of setCookies) {
        const [pair, ...attrs] = rawCookie.split(';');
        const eq = pair.indexOf('=');
        if (eq === -1) continue;
        const name = pair.slice(0, eq).trim();
        const val = pair.slice(eq + 1).trim();
        const maxAgeZero = attrs.some(a => a.trim().toLowerCase() === 'max-age=0');
        if (!val || maxAgeZero) cookies.delete(name);
        else cookies.set(name, val);
      }
      const text = await response.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return {
        status: response.status,
        ok: response.ok,
        json,
        text,
        headers: response.headers,
      };
    }

    async function login(username, password) {
      return request('/api/auth/login', {
        method: 'POST',
        body: { username, password },
      });
    }

    async function loginAs(role = 'admin') {
      const creds = role === 'cashier'
        ? ['mohamed', optEnv.TEST_ADMIN_PASSWORD || 'test-admin-password-123']
        : ['elmashad', optEnv.TEST_ADMIN_PASSWORD || 'test-admin-password-123'];
      const res = await login(creds[0], creds[1]);
      if (!res.ok) {
        throw new Error(`loginAs(${role}) failed with ${res.status}: ${res.text}`);
      }
      return res.json.user;
    }

    return { request, login, loginAs, clearCookies: () => cookies.clear() };
  }

  const defaultClient = createClient();

  return {
    baseUrl,
    port,
    dbPath,
    tempDir,
    getLogs: () => ({ stdout, stderr }),
    createClient,
    request: defaultClient.request,
    login: defaultClient.login,
    loginAs: defaultClient.loginAs,
    clearCookies: defaultClient.clearCookies,
    stop,
  };
}
