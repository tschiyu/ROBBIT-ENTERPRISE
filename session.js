// Only an approved manager can opt into automatic restoration by signing in.
// The persistent secret is a rotating refresh token, encrypted with a non-exportable
// browser key. Same-origin code can still use this key; this is a trusted device feature.
const encoder = new TextEncoder();
const scope = (client) =>
  'robbit.login.v1:' + client.url + ':' + new URL('./', location.href).pathname;
const invalid = () =>
  Object.assign(new Error('此裝置的登入已結束，請重新登入。'), { expired: true });

function transaction(fn, mode = 'readonly') {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('robbit-device-session-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('sessions');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('無法開啟裝置儲存空間'));
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction('sessions', mode);
        const result = fn(tx.objectStore('sessions'));
        tx.oncomplete = () => resolve(result.result);
        tx.onabort = () => reject(tx.error || Error('裝置儲存空間無法寫入'));
      } catch (e) {
        reject(e);
      } finally {
        db.close();
      }
    };
  });
}
const remove = (tag) => transaction((s) => s.delete(tag), 'readwrite').catch(() => {});
const lock = (cl, fn) => (navigator.locks?.request ? navigator.locks.request(scope(cl), fn) : fn());

export function deviceTag(cl) {
  try {
    return localStorage.getItem(scope(cl));
  } catch {
    return null;
  }
}
export function current(cl) {
  return !cl?.deviceTag || deviceTag(cl) === cl.deviceTag;
}
export function forget(cl, tag = cl?.deviceTag) {
  if (!cl || !tag) return;
  if (deviceTag(cl) === tag) localStorage.removeItem(scope(cl));
  remove(tag);
}
function cryptParams(cl, tag, iv) {
  return { name: 'AES-GCM', iv, additionalData: encoder.encode(scope(cl) + '|' + tag) };
}
async function seal(cl, tag, key) {
  const s = cl.session;
  if (!s?.id || !s.refresh) throw invalid();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = encoder.encode(JSON.stringify({ id: s.id, refresh: s.refresh }));
  const data = await crypto.subtle.encrypt(cryptParams(cl, tag, iv), key, payload);
  await transaction((store) => store.put({ iv, key, data }, tag), 'readwrite');
}
async function renew(cl, tag) {
  return lock(cl, async () => {
    if (deviceTag(cl) !== tag) throw invalid();
    const row = await transaction((s) => s.get(tag));
    if (!row) throw invalid();
    let saved;
    try {
      const raw = await crypto.subtle.decrypt(cryptParams(cl, tag, row.iv), row.key, row.data);
      saved = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      throw invalid();
    }
    if (!saved.id || !saved.refresh || deviceTag(cl) !== tag) throw invalid();
    await cl.authenticate('refresh_token', { refresh_token: saved.refresh });
    if (cl.session.id !== saved.id || deviceTag(cl) !== tag) throw invalid();
    await seal(cl, tag, row.key);
    if (deviceTag(cl) !== tag) {
      forget(cl, tag);
      throw invalid();
    }
  });
}
function bind(cl, tag) {
  cl.deviceTag = tag;
  cl.renew = () => renew(cl, tag);
  cl.isCurrent = () => current(cl);
}
export async function remember(cl) {
  if (!['owner', 'manager'].includes(cl.role) || !cl.session?.refresh) return false;
  const tag = crypto.randomUUID();
  try {
    await lock(cl, async () => {
      const previous = deviceTag(cl);
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ]);
      await seal(cl, tag, key);
      if (!cl.session || deviceTag(cl) !== previous) throw invalid();
      localStorage.setItem(scope(cl), tag);
      bind(cl, tag);
      if (previous) remove(previous);
    });
    return true;
  } catch {
    forget(cl, tag);
    return false;
  }
}
export async function resume(cl, tag) {
  if (!tag) throw invalid();
  bind(cl, tag);
  await cl.renew();
  return cl.authorize();
}
