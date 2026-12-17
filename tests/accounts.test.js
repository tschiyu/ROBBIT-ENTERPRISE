import test from 'node:test';
import assert from 'node:assert/strict';
import { Cloud } from '../cloud.js';
import {
  appURL,
  validatePassword,
  register,
  recover,
  handleReturn,
  changePassword,
} from '../accounts.js';

const url = 'https://mockrobbitvtestabcde.supabase.co';
const key = 'sb_publishable_fake_0000000000000000';
const mail = 'mia@example.test';
const app = 'https://shop.example/ROBBIT-ENTERPRISE/';

function browser(t) {
  const data = new Map();
  const props = {
    location: { href: app + 'index.html?detail=1#ignored' },
    history: {
      replaceState(a, b, path) {
        globalThis.location.href = new URL(path, app).href;
      },
    },
    localStorage: {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k),
    },
  };
  for (const k in props) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { configurable: true, value: props[k] });
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, k, prev);
      else delete globalThis[k];
    });
  }
  return data;
}

test('password boundaries, confirmation and preserving spaces', () => {
  for (const p of ['too short', ' '.repeat(10), '好'.repeat(25)])
    assert.throws(() => validatePassword(p, p));
  assert.throws(() => validatePassword('example-abc', 'example-xyz'), /不一致/);
  assert.throws(() => validatePassword('example-abc', 'example-abc', 'example-abc'), /相同/);
  for (const p of ['好'.repeat(24), 'A password ']) assert.equal(validatePassword(p, p), p);
});

test('redirect stays within Pages subpath and drops query and hash', () => {
  assert.equal(appURL(app + 'index.html?code=no#no'), app);
  assert.equal(appURL(app), app);
  assert.throws(() => appURL('http://example.com/'));
});

test('registration requires email confirmation and signup never sends a role', async (t) => {
  browser(t);
  for (const settings of [
    { disable_signup: true },
    { external: { email: false } },
    { mailer_autoconfirm: true },
    {},
  ]) {
    let calls = 0;
    await assert.rejects(
      register(
        {
          request: async () => {
            calls++;
            return settings;
          },
        },
        mail,
        'example-123',
        '同仁',
      ),
    );
    assert.equal(calls, 1);
  }
  const calls = [];
  await register(
    {
      request: async (...args) => {
        calls.push(args);
        return { mailer_autoconfirm: false };
      },
    },
    mail,
    'example-123',
    '同仁',
  );
  assert.equal(calls[1][0], '/auth/v1/signup?redirect_to=' + encodeURIComponent(app));
  assert.deepEqual(calls[1][1].data, { robbit_name: '同仁', robbit_application: 'team-v1' });
});

test('only verified manager and owner can request ledger data', async (t) => {
  let role = 'pending',
    opened = 0;
  t.mock.method(globalThis, 'fetch', async (path) => {
    if (path.includes('/token')) return Response.json({ user: { id: 'a' }, access_token: 'token' });
    if (path.endsWith('rb_access')) return Response.json({ role });
    if (path.endsWith('rb_open')) {
      opened++;
      return Response.json({ meta: { revision: 1 } });
    }
    return Response.json({});
  });
  const cl = new Cloud(url, key);
  for (role of ['unconfirmed', 'pending', 'rejected', 'revoked', 'changed', 'none', '__proto__']) {
    await assert.rejects(cl.login(mail, 'example-pass'));
    assert.equal(cl.session, null);
  }
  assert.equal(opened, 0);
  for (role of ['owner', 'manager']) {
    await cl.login(mail, 'example-pass');
    await cl.logout();
  }
  assert.equal(opened, 2);
});

test('recovery is tied to the latest request and local verifier expires', async (t) => {
  const data = browser(t);
  let body;
  const cl = {
    url,
    request: async (path, b) => {
      body = b;
    },
  };
  await recover(cl, mail);
  assert.equal(body.code_challenge_method, 's256');
  const challenge = body.code_challenge;
  assert.equal(challenge.length, 43);
  assert.ok(!JSON.stringify([...data]).includes(mail));
  await recover(cl, mail);
  assert.notEqual(challenge, body.code_challenge);
  const [id, value] = [...data][0];
  data.set(id, JSON.stringify({ ...JSON.parse(value), until: Date.now() - 1000 }));
  location.href = app + '?code=old';
  await assert.rejects(handleReturn(cl), /失效/);
  assert.equal(location.href, app);
  assert.equal(data.size, 0);
});

test('a token in the URL cannot start password reset or open the book', async (t) => {
  browser(t);
  location.href = app + '#access_token=supplied&type=recovery&refresh_token=ignored';
  const cl = new Cloud(url, key);
  await assert.rejects(handleReturn(cl), /失效/);
  assert.equal(location.href, app);
  assert.equal(cl.session, null);
  location.href = app + '#error_code=otp_expired&error_description=private';
  await assert.rejects(handleReturn(cl), /過期/);
  assert.equal(location.href, app);
});

test('reset request uses no password in URL, clears verifier on failure', async (t) => {
  const data = browser(t);
  t.mock.method(globalThis, 'fetch', async (path, opts) => {
    assert.equal(path, url + '/auth/v1/recover?redirect_to=' + encodeURIComponent(app));
    assert.equal(opts.cache, 'no-store');
    assert.equal(opts.headers.Authorization, undefined);
    return Response.json({ error_code: 'over_email_send_rate_limit' }, { status: 429 });
  });
  await assert.rejects(recover(new Cloud(url, key), mail), /寄信次數/);
  assert.equal(data.size, 0);
});

test('different identity on reauthentication prevents password update', async (t) => {
  const cl = new Cloud(url, key);
  cl.session = { email: mail, id: 'original' };
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (path, opts) => {
    seen.push(opts.method);
    return Response.json({ user: { id: 'not-original' }, access_token: 'second' });
  });
  await assert.rejects(changePassword(cl, 'current-pass', 'new-pass-123'), /狀態已變更/);
  assert.ok(!seen.includes('PUT'));
});
