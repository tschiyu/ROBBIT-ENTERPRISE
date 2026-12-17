// Auth credentials stay in memory. Only the short-lived recovery PKCE verifier is persisted.
import { Cloud } from './cloud.js';

export function validatePassword(password, confirm, previous) {
  if (
    typeof password !== 'string' ||
    !password.trim() ||
    [...password].length < 10 ||
    new TextEncoder().encode(password).length > 72
  )
    throw Error('新密碼至少 10 個字元，最多 72 個 UTF-8 位元組。');
  if (password !== confirm) throw Error('兩次輸入的新密碼不一致。');
  if (password === previous) throw Error('新密碼不能與目前密碼相同。');
  return password;
}

export function appURL(href) {
  const url = new URL('./', href);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw Error('請從正式的 HTTPS 網站操作。');
  return url.href;
}

const redirect = () => '?redirect_to=' + encodeURIComponent(appURL(location.href));

export async function register(cl, email, password, name) {
  name = name.trim();
  if (!name || [...name].length > 40 || /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(name))
    throw Error('請填寫 1 到 40 字的姓名。');
  const settings = await cl.request('/auth/v1/settings', undefined, undefined, 'GET');
  if (settings?.disable_signup || settings?.external?.email === false)
    throw Error('目前未開放註冊，請主管理者開啟 Email 與新使用者註冊。');
  if (settings?.mailer_autoconfirm !== false)
    throw Error('請主管理者先在 Supabase 開啟 Confirm Email，再進行註冊。');
  const result = await cl.request('/auth/v1/signup' + redirect(), {
    email,
    password,
    data: { robbit_application: 'team-v1', robbit_name: name },
  });
  if (result?.access_token) {
    await cl.request('/auth/v1/logout?scope=local', {}, result.access_token).catch(() => {});
    throw Error('請主管理者確認信箱驗證設定後再試。');
  }
}

export function resend(cl, email) {
  return cl.request('/auth/v1/resend' + redirect(), { type: 'signup', email });
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
const ttl = 60 * 60 * 1000;
const keyFor = (cl) => 'robbit.pkce.v1.' + cl.url + ':' + new URL(appURL(location.href)).pathname;
const recoveryError = '連結已失效或瀏覽器不同。請在原本申請的瀏覽器開啟最新郵件，或重新申請。';
function verifierFor(cl) {
  try {
    const key = keyFor(cl),
      data = JSON.parse(localStorage.getItem(key));
    if (!data) return;
    if (
      /^[a-zA-Z0-9_-]{64}$/.test(data.verifier) &&
      data.until > Date.now() &&
      data.until <= Date.now() + ttl
    )
      return data.verifier;
    localStorage.removeItem(key);
  } catch {}
}

export async function recover(cl, email) {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = base64url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  );
  const key = keyFor(cl);
  try {
    localStorage.setItem(key, JSON.stringify({ verifier, until: Date.now() + ttl }));
    if (verifierFor(cl) !== verifier) throw Error();
  } catch {
    throw Error('請允許此網站使用瀏覽器儲存空間，再申請重設密碼。');
  }
  try {
    await cl.request('/auth/v1/recover' + redirect(), {
      email,
      code_challenge: challenge,
      code_challenge_method: 's256',
    });
  } catch (e) {
    if (verifierFor(cl) === verifier) localStorage.removeItem(key);
    throw e;
  }
}

// Only a server-accepted code bound to this browser can start a password reset.
// Never treat a pasted token or a registration link as a management login.
export async function handleReturn(cl) {
  const u = new URL(location.href),
    hash = new URLSearchParams(u.hash.slice(1));
  const code = u.searchParams.get('code');
  const failed = ['error', 'error_code', 'error_description'].some(
    (k) => hash.has(k) || u.searchParams.has(k),
  );
  const signup = hash.get('type') === 'signup';
  const verifier = verifierFor(cl);
  if (
    !code &&
    !failed &&
    !signup &&
    !hash.has('access_token') &&
    !hash.has('refresh_token') &&
    !hash.has('type')
  )
    return null;
  history.replaceState(null, '', u.pathname);
  if (failed) throw Error('此驗證連結已過期或無效，請重新申請。');
  if (!code) {
    if (signup) {
      const t = hash.get('access_token');
      if (t && /^[A-Za-z0-9_.-]+$/.test(t)) {
        const u = await cl.request('/auth/v1/user', undefined, t, 'GET');
        await cl.request('/auth/v1/logout?scope=local', {}, t).catch(() => {});
        if (u?.email_confirmed_at) return 'verified';
      }
    }
    throw Error(recoveryError);
  }
  if (!verifier || code.length > 1024) throw Error(recoveryError);
  try {
    await cl.authenticate('pkce', { auth_code: code, code_verifier: verifier });
  } catch {
    throw Error(recoveryError);
  }
  if (verifierFor(cl) === verifier) localStorage.removeItem(keyFor(cl));
  return 'reset';
}

export async function finishPassword(cl, password, current) {
  const session = cl.session;
  if (!session || session.expires <= Date.now()) throw Error('此驗證已逾時，請重新申請。');
  const update = { password };
  if (current !== undefined) update.current_password = current;
  const user = await cl.request('/auth/v1/user', update, session.token, 'PUT');
  if (user?.id !== session.id) throw Error('無法確認密碼更新結果，請重新登入。');
  const revoked = await cl.logout('global');
  return revoked
    ? '密碼已更新，請用新密碼重新登入。'
    : '密碼已更新，請重新登入。未能確認其他裝置已登出，請在其他裝置登出。';
}

export async function changePassword(cl, current, next) {
  const old = cl.session;
  if (!old || !current) throw Error('請輸入目前密碼。');
  const fresh = new Cloud(cl.url, cl.key);
  try {
    await fresh.authenticate('password', { email: old.email, password: current });
    if (fresh.session.id !== old.id || cl.session !== old) throw Error('登入狀態已變更，請重試。');
    return await finishPassword(fresh, next, current);
  } finally {
    fresh.logout();
  }
}
