import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import webpush from 'web-push';
import { startTestServer } from './helpers/server.mjs';

const ece = createRequire(import.meta.url)('http_ece');

/** Stands in for Apple/Google: records what the server posts and answers with the chosen status. */
async function startPushService() {
  const received = [];
  const state = { status: 201 };
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      received.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(state.status).end();
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { received, state, url: `http://127.0.0.1:${srv.address().port}`, stop: () => new Promise(r => { srv.closeAllConnections(); srv.close(r); }) };
}

function createDevice(service, name) {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return {
    subscription: {
      endpoint: `${service.url}/${name}`,
      keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') },
      deviceName: name,
    },
    open: message => JSON.parse(ece.decrypt(message.body, { version: 'aes128gcm', privateKey: ecdh, authSecret: auth.toString('base64url') })),
  };
}

const post = (client, path, body) => client.request(path, { method: 'POST', body });

for (const [mode, extraEnv] of [['SQLite', {}], ['PostgreSQL (PGlite)', { PGLITE_DATA_DIR: 'memory://' }]]) {
  test(`Push on ${mode}: only a real receipt plus the user's answer confirms a device`, async () => {
    const service = await startPushService();
    const vapid = webpush.generateVAPIDKeys();
    const srv = await startTestServer({
      timeoutMs: 40000,
      env: {
        ...extraEnv,
        VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'https://example.com',
      },
    });
    try {
      const admin = srv.createClient();
      const guest = srv.createClient();
      await admin.loginAs('admin');
      assert.equal((await post(guest, '/api/push/status', {})).status, 401);

      const phone = createDevice(service, 'iPhone');
      const { endpoint } = phone.subscription;

      // Registration: real push services only, valid keys only
      for (const bad of ['https://evil.example/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'http://localhost/x']) {
        assert.equal((await post(admin, '/api/push/subscribe', { ...phone.subscription, endpoint: bad })).status, 422, bad);
      }
      assert.equal((await post(admin, '/api/push/subscribe', { ...phone.subscription, keys: { p256dh: 'x', auth: 'y' } })).status, 422);
      const saved = await post(admin, '/api/push/subscribe', phone.subscription);
      assert.equal(saved.status, 200);
      const deviceId = saved.json.id;
      const status = async () => (await post(admin, '/api/push/status', { endpoint })).json;
      assert.equal((await status()).publicKey, vapid.publicKey);
      assert.equal((await status()).device.lastConfirmedAt, null, 'registering alone is not a confirmation');

      // Test message: encrypted, and "sent" is not "received"
      const sent = await post(admin, '/api/push/test', { deviceId });
      assert.equal(sent.json.ok, true);
      assert.match(service.received[0].headers.authorization, /^vapid /);
      const message = phone.open(service.received[0]);
      assert.equal(message.id, sent.json.id);
      const delivery = `/api/push/deliveries/${message.id}`;
      assert.equal((await admin.request(delivery)).json.receivedAt, null);
      assert.equal((await post(admin, `${delivery}/confirm`, { seen: true })).status, 409, 'cannot confirm before the receipt');

      // Receipt: needs the token from inside the message, no session
      assert.equal((await post(guest, '/api/push/ack', { id: message.id, token: 'wrong', event: 'received' })).status, 404);
      assert.equal((await post(guest, '/api/push/ack', { id: message.id, token: message.token, event: 'received' })).status, 200);
      assert.ok((await admin.request(delivery)).json.receivedAt);
      assert.equal((await status()).device.lastConfirmedAt, null, 'received but not yet seen');
      assert.equal((await post(admin, `${delivery}/confirm`, { seen: true })).status, 200);
      assert.ok((await status()).device.lastConfirmedAt);

      // Opening the app again re-registers without losing the confirmation; a new test cancels it
      await post(admin, '/api/push/subscribe', phone.subscription);
      assert.ok((await status()).device.lastConfirmedAt);
      await post(admin, '/api/push/test', { deviceId });
      assert.equal((await status()).device.lastConfirmedAt, null);
      const second = phone.open(service.received.at(-1));
      await post(guest, '/api/push/ack', { id: second.id, token: second.token, event: 'seen' });
      assert.ok((await status()).device.lastConfirmedAt, 'tapping the notification confirms too');
      assert.equal((await post(admin, `/api/push/deliveries/${second.id}/confirm`, { seen: false })).status, 200);
      assert.equal((await status()).device.lastConfirmedAt, null, 'answering "no" withdraws it');

      // A cashier manages only their own devices and cannot see the team
      await admin.request('/api/employees', {
        method: 'POST',
        body: { id: 'emp-push', nameAr: 'كاشير', nameEn: 'Cashier', role: 'cashier', username: 'push_cashier', password: 'UserPass!123', status: 'active' },
      });
      const cashier = srv.createClient();
      assert.equal((await cashier.login('push_cashier', 'UserPass!123')).status, 200);
      assert.equal((await cashier.request('/api/push/team')).status, 403);
      assert.equal((await post(cashier, '/api/push/test', { deviceId })).status, 404);
      assert.equal((await cashier.request(delivery)).status, 404);
      await cashier.request(`/api/push/devices/${deviceId}`, { method: 'DELETE' });
      assert.ok((await status()).device, "another user's device is untouched");
      assert.ok((await admin.request('/api/push/team')).json.some(m => m.devices === 1 && m.confirmed === 0));

      // The same phone signs in as the cashier: it stops belonging to the admin
      const tablet = createDevice(service, 'tablet');
      await post(admin, '/api/push/subscribe', tablet.subscription);
      const moved = await post(cashier, '/api/push/subscribe', tablet.subscription);
      assert.equal((await status()).devices.length, 1);

      // Signing out silences the device
      const before = service.received.length;
      await post(cashier, '/api/auth/logout', {});
      await cashier.login('push_cashier', 'UserPass!123');
      assert.equal((await post(cashier, '/api/push/test', { deviceId: moved.json.id })).status, 404);
      assert.equal(service.received.length, before);

      // Failures are reported; an expired subscription is removed
      service.state.status = 500;
      const failed = await post(admin, '/api/push/test', { deviceId });
      assert.equal(failed.json.ok, false);
      assert.match((await status()).device.lastError, /^PUSH_500/);
      service.state.status = 410;
      assert.equal((await post(admin, '/api/push/test', { deviceId })).json.error, 'EXPIRED');
      assert.equal((await status()).device, null);
    } finally {
      await srv.stop();
      await service.stop();
    }
  });
}

test('Push without VAPID keys says so instead of pretending to work', async () => {
  const service = await startPushService();
  const srv = await startTestServer({ env: { VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '' } });
  try {
    const admin = srv.createClient();
    await admin.loginAs('admin');
    assert.equal((await post(admin, '/api/push/status', {})).json.configured, false);
    const saved = await post(admin, '/api/push/subscribe', createDevice(service, 'phone').subscription);
    const sent = await post(admin, '/api/push/test', { deviceId: saved.json.id });
    assert.deepEqual([sent.json.ok, sent.json.error, service.received.length], [false, 'NOT_CONFIGURED', 0]);
  } finally {
    await srv.stop();
    await service.stop();
  }
});
