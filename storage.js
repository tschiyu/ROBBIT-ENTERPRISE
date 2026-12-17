import { empty, validate } from './model.js';
const DB = 'robbit-enterprise';
let db;
function open() {
  return (db ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('data');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => {
      db = null;
      reject(r.error);
    };
    r.onblocked = () => reject(Error('請先關閉其他版本的 ROBBIT 頁籤'));
  }));
}
export function assertRevision(expected, actual) {
  if (expected !== actual) throw Error('其他頁籤已更新本機資料。請重新載入後再操作，避免覆蓋。');
}
async function read(keys) {
  const d = await open();
  return new Promise((res, rej) => {
    const tx = d.transaction('data', 'readonly'),
      o = tx.objectStore('data'),
      rs = keys.map((k) => o.get(k));
    tx.oncomplete = () => res(rs.map((r) => r.result));
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error || Error('本機讀取中斷'));
  });
}
export async function load() {
  const [x, m] = await read(['state', 'meta']);
  return { state: x ? validate(x) : empty(), meta: m || { revision: 0, updatedAt: null } };
}
async function write(s, expected, restore) {
  validate(s);
  const d = await open();
  return new Promise((res, rej) => {
    const tx = d.transaction('data', 'readwrite'),
      o = tx.objectStore('data'),
      r = o.get('meta'),
      old = o.get('state');
    let meta, reason;
    r.onsuccess = () => {
      try {
        assertRevision(expected, r.result?.revision || 0);
        meta = { revision: expected + 1, updatedAt: new Date().toISOString() };
      } catch (e) {
        reason = e;
        tx.abort();
      }
    };
    old.onsuccess = () => {
      if (!meta) return;
      try {
        if (restore) o.put(old.result || empty(), 'beforeRestore');
        o.put(s, 'state');
        o.put(meta, 'meta');
      } catch (e) {
        reason = e;
        tx.abort();
      }
    };
    tx.oncomplete = () => res(meta);
    tx.onerror = () => rej(reason || tx.error || Error('本機儲存交易失敗'));
    tx.onabort = () => rej(reason || tx.error || Error('本機儲存交易中斷'));
  });
}
export const save = (s, expected) => write(s, expected, false);
export const restore = (s, expected) => write(s, expected, true);
export async function previous() {
  const [a] = await read(['beforeRestore']);
  return a;
}
export function download(filename, data, type = 'application/json') {
  const u = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = u;
  a.download = filename;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
export async function photo(file) {
  if (!file || !file.type.startsWith('image/')) throw Error('請選擇圖片');
  if (file.size > 30 * 1024 * 1024) throw Error('圖片超過 30 MB');
  let bmp;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    let url = URL.createObjectURL(file);
    try {
      bmp = new Image();
      bmp.src = url;
      await bmp.decode();
    } catch {
      throw Error('無法讀取圖片，請改用 JPEG、PNG 或 WebP 格式');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  // Keep more detail for the photo viewer while retaining the schema-1 size limit.
  const canvas = document.createElement('canvas');
  try {
    for (const maxSide of [1200, 960, 720]) {
      const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      for (const quality of [.86,.76,.66]) {
        const out = canvas.toDataURL('image/jpeg', quality);
        if (out.startsWith('data:image/jpeg;base64,') && out.length <= 1200000) return out;
      }
    }
    throw Error('圖片過大，請選較小圖片');
  } finally {
    bmp.close?.();
  }
}
