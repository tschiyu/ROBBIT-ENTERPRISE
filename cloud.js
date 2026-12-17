// No API tokens, login password or viewer credentials are written to storage.
const messages = {
  ADMIN_REQUIRED: '這個帳號沒有管理權限，請使用已指定的管理者帳號。',
  REVISION_CONFLICT: '其他裝置已更新帳本。請先記下本次輸入、關閉表單，按「重新整理」再操作。',
  LINK_CHANGED: '這份分享已變更，請重新整理後再確認。',
  INVALID_SCOPE: '客戶或週期已變更，請重新整理後再試。',
  INVALID_BOOK: '請確認資料格式及容量，雲端帳本上限為 16 MiB。',
};
export class Cloud {
  constructor(url, key) {
    if (
      !/^https:\/\/[a-z0-9]{10,40}\.supabase\.co$/.test(url) ||
      !/^sb_publishable_[A-Za-z0-9_-]{16,240}$/.test(key)
    )
      throw Error('雲端設定未完成，請確認部署參數。');
    this.url = url;
    this.key = key;
    this.session = null;
    this.generation = 0;
  }
  async request(path, body, token) {
    let response;
    try {
      response = await fetch(this.url + path, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        headers: {
          apikey: this.key,
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      throw Error('無法確認雲端結果。請檢查網路，重新整理並核對紀錄後再重試。');
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const known = Object.hasOwn(messages, data?.message) ? messages[data.message] : null;
      if (response.status === 401 && token) this.onExpired?.();
      throw Error(
        known ||
          (response.status === 429
            ? '嘗試次數過多，請稍後再試。'
            : path.startsWith('/auth/')
              ? '登入失敗，請確認帳號、密碼或重新登入。'
              : response.status === 401
                ? '登入已逾時，請重新登入。'
                : response.status === 413
                  ? '帳本過大，請減少照片或分開保存已結束的週期。'
                  : '雲端操作失敗（' + response.status + '），請重新整理並核對紀錄。'),
      );
    }
    return data;
  }
  async authenticate(grant, body) {
    const gen = this.generation;
    const res = await this.request('/auth/v1/token?grant_type=' + grant, body);
    if (gen !== this.generation || !res?.access_token || !res.user?.id) throw Error('請重新登入');
    this.session = {
      token: res.access_token,
      refresh: res.refresh_token,
      email: res.user.email,
      expires: Date.now() + 1000 * (res.expires_in || 3600),
    };
  }
  async login(email, password) {
    try {
      await this.authenticate('password', { email, password });
      const account = await this.rpc('rb_open');
      if (!account?.meta) throw Error('無法取得管理者帳本');
      return account;
    } catch (e) {
      this.logout();
      throw e;
    }
  }
  async rpc(name, args = {}) {
    if (!this.session) throw Error('請先登入管理者帳號');
    if (Date.now() + 60000 >= this.session.expires) {
      this.pending ??= this.authenticate('refresh_token', { refresh_token: this.session.refresh })
        .catch((e) => {
          this.onExpired?.();
          throw e;
        })
        .finally(() => (this.pending = null));
      await this.pending;
    }
    const gen = this.generation;
    const value = await this.request('/rest/v1/rpc/' + name, args, this.session.token);
    if (gen !== this.generation) throw Error('登入已結束');
    if (value == null) throw Error('找不到指定的資料，請重新整理。');
    return value;
  }
  save(data, rev, restore = false) {
    return this.rpc('rb_save', { p_data: data, p_rev: rev, p_restore: restore });
  }
  list() {
    return this.rpc('rb_snapshots');
  }
  backup(label, rev) {
    return this.rpc('rb_backup', { p_label: label, p_rev: rev });
  }
  restore(id) {
    return this.rpc('rb_snapshot', { p_id: id });
  }
  issue(cycle, customer, proof, days, rev) {
    return this.rpc('rb_issue', {
      p_cycle: cycle,
      p_customer: customer,
      p_proof: proof,
      p_days: days,
      p_rev: rev,
    });
  }
  revoke(id) {
    return this.rpc('rb_revoke', { p_id: id });
  }
  // Never attach a management token, including when previewing a statement.
  statement(proof) {
    return this.request('/rest/v1/rpc/rb_statement', { p_proof: proof });
  }
  logout() {
    const old = this.session;
    this.generation++;
    this.session = null;
    if (old) this.request('/auth/v1/logout?scope=local', {}, old.token).catch(() => {});
  }
}

function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
export function credentials() {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => alphabet[n & 31])
    .join('')
    .match(/.{4}/g)
    .join('-');
  return { token, code };
}
export async function proof(token, code) {
  const normalized = code.toUpperCase().replace(/[-\s]/g, '');
  if (!/^[a-f0-9]{64}$/.test(token) || !/^[A-HJ-NP-Z2-9]{16}$/.test(normalized))
    throw Error('請確認專屬連結和 16 碼查閱碼。');
  const input = new TextEncoder().encode('ROBBIT/statement/v2/' + token + '/' + normalized);
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', input)));
}
