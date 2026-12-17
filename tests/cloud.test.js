import test from 'node:test';
import assert from 'node:assert/strict';
import { Cloud, credentials, proof } from '../cloud.js';
const url = 'https://mockrobbitvtestabcde.supabase.co',
  key = 'sb_publishable_test_only_0000000000';
test('only HTTPS Supabase URLs and public keys', () => {
  for (const host of [
    'http://demo.supabase.co',
    'https://demo.supabase.co.evil',
    'https://a@mockrobbitvtestabcde.supabase.co',
    url + '/rpc',
  ])
    assert.throws(() => new Cloud(host, key));
  for (const bad of [
    '',
    'sb_secret_test',
    'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.xx',
  ])
    assert.throws(() => new Cloud(url, bad));
});
test('independent link and access code are both needed', async () => {
  const a = credentials(),
    b = credentials();
  assert.equal(a.token.length, 64);
  assert.equal(a.code.length, 19);
  const value = await proof(a.token, a.code);
  assert.equal(value, await proof(a.token, a.code.toLowerCase().replaceAll('-', ' ')));
  assert.notEqual(value, await proof(b.token, a.code));
  assert.notEqual(value, await proof(a.token, b.code));
  await assert.rejects(proof(a.token, ''));
});
test('manager session, read-only request, no credential caching, logout', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    if (url.includes('/auth/v1/token'))
      return Response.json({
        user: { id: 'u1', email: 'test@example.test' },
        access_token: 'token',
      });
    if (url.endsWith('rb_access')) return Response.json({ role: 'owner' });
    if (url.endsWith('rb_open'))
      return Response.json({
        state: { schema: 1, active: null, cycles: [] },
        meta: { revision: 0 },
        links: [],
      });
    if (url.endsWith('rb_save'))
      return Response.json({ message: 'REVISION_CONFLICT' }, { status: 400 });
    return Response.json([]);
  });
  const cl = new Cloud(url, key);
  await assert.rejects(cl.list());
  const d = await cl.login('test@example.test', 'test-password');
  assert.equal(d.meta.revision, 0);
  await assert.rejects(cl.save(d.state, 0), /其他裝置/);
  await cl.statement('a'.repeat(64));
  assert.equal(requests[1].options.headers.Authorization, 'Bearer token');
  assert.equal(requests[4].options.headers.Authorization, undefined);
  assert.equal(requests[4].options.cache, 'no-store');
  assert.deepEqual(Object.keys(JSON.parse(requests[4].options.body)), ['p_proof']);
  cl.logout();
  await assert.rejects(cl.list());
});
test('failed admin authorization clears local session', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('/auth/v1/token')
      ? Response.json({ user: { id: 'other' }, access_token: 'other' })
      : Response.json({ message: 'ADMIN_REQUIRED' }, { status: 403 }),
  );
  const cl = new Cloud(url, key);
  await assert.rejects(cl.login('other@example.test', 'x'), /管理權限/);
  assert.equal(cl.session, null);
});
