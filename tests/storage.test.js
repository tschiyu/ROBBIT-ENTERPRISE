import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import * as S from '../storage.js';
// In-memory transactional IndexedDB double. Verifies application's read/write sequencing;
// browser storage durability is covered separately by browser_e2e.py.
function memoryIDB(initial = {}) {
  let records = new Map(Object.entries(initial)),
    tail = Promise.resolve();
  const clone = (x) => structuredClone(x);
  const db = {
    transaction(store, mode) {
      const ops = [],
        tx = {
          error: null,
          aborted: false,
          objectStore() {
            return {
              get(key) {
                let req = {};
                ops.push(() => {
                  req.result = clone(w.get(key));
                  req.onsuccess?.();
                });
                return req;
              },
              put(value, key) {
                let req = {};
                ops.push(() => {
                  w.set(key, clone(value));
                  req.result = key;
                  req.onsuccess?.();
                });
                return req;
              },
            };
          },
          abort() {
            tx.aborted = true;
          },
        };
      let w;
      tail = tail.then(
        () =>
          new Promise((resolve) =>
            queueMicrotask(() => {
              w = new Map([...records].map(([k, v]) => [k, clone(v)]));
              try {
                for (let i = 0; i < ops.length && !tx.aborted; i++) ops[i]();
                if (tx.aborted) tx.onabort?.();
                else {
                  if (mode === 'readwrite') records = w;
                  tx.oncomplete?.();
                }
              } catch (e) {
                tx.error = e;
                tx.onerror?.();
              } finally {
                resolve();
              }
            }),
          ),
      );
      return tx;
    },
  };
  return {
    open() {
      const r = { result: db };
      queueMicrotask(() => r.onsuccess?.());
      return r;
    },
  };
}
test('legacy local state migration, atomic writes, concurrent revision conflict and restoration checkpoint (IDB double)', async () => {
  const c = M.newCycle('V1.0 原資料', '2026-12-01', '2026-12-31'),
    original = { schema: 1, active: c.id, cycles: [c] };
  globalThis.indexedDB = memoryIDB({ state: original });
  const first = await S.load();
  assert.equal(first.meta.revision, 0);
  assert.deepEqual(first.state, original);
  const n = structuredClone(first.state);
  n.cycles[0].name = '更新後';
  const meta = await S.save(n, 0);
  assert.equal(meta.revision, 1);
  const stale = structuredClone(original);
  stale.cycles[0].name = '不應覆蓋';
  await assert.rejects(S.save(stale, 0), /其他頁籤/);
  assert.deepEqual((await S.load()).state, n);
  const meta2 = await S.restore(original, 1);
  assert.equal(meta2.revision, 2);
  assert.deepEqual(await S.previous(), n);
  assert.deepEqual((await S.load()).state, original);
  await assert.rejects(S.restore(stale, 1), /其他頁籤/);
  assert.deepEqual(await S.previous(), n);
  assert.deepEqual((await S.load()).state, original);
});
