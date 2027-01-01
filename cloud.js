// Auth requests are never cached. Only session.js persists a device renewal credential.
const messages = {
  ADMIN_REQUIRED: '這個帳號沒有管理權限，請聯絡主管理者。',
  OWNER_REQUIRED: '這項操作須由主管理者執行。',
  BAD_INVITE: '邀請碼錯誤、已停用或已過期，請向主管理者確認。',
  SCOPE_DENIED: '週期權限已變更或不足，請重新整理帳本。',
  REVIEW_CHANGED: '這筆申請已更新，請重新整理名單後確認。',
  IDENTITY_CHANGED: '信箱或帳號狀態已異動，無法核准。請先核對帳號。',
  email_not_confirmed: '信箱尚未驗證，請先點選信中的連結，或按「重寄驗證信」。',
  invalid_credentials: '信箱或密碼錯誤，請再試一次。',
  weak_password: '密碼未符合服務的強度規則，請更換較長且不常用的密碼。',
  same_password: '請選擇與原密碼不同的新密碼。',
  signup_disabled: '尚未開放註冊，請主管理者檢查 Auth 設定。',
  email_provider_disabled: '尚未開啟 Email 登入，請聯絡主管理者。',
  over_email_send_rate_limit: '寄信次數已達限制，請稍後再試。',
  email_address_not_authorized: '寄信服務尚未開放外部信箱，請主管理者設定 SMTP。',
  reauthentication_needed: '需要重新驗證身分，請登出後再試。',
  reauthentication_not_valid: '驗證失敗，請重新登入後再試。',
  otp_expired: '驗證連結已過期或使用過，請重新申請。',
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
  async request(path, body, token, method = 'POST') {
    let response;
    try {
      response = await fetch(this.url + path, {
        method,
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
      const code = data?.error_code ?? data?.code;
      const known = Object.hasOwn(messages, data?.message)
        ? messages[data.message]
        : Object.hasOwn(messages, code)
          ? messages[code]
          : null;
      if (
        token &&
        token === this.session?.token &&
        (response.status === 401 || data?.message === 'ADMIN_REQUIRED')
      )
        this.onExpired?.(known || undefined);
      if (
        path.startsWith('/auth/v1/signup') &&
        ['user_already_exists', 'email_exists'].includes(code)
      )
        return {};
      if (path.startsWith('/auth/v1/recover') && code === 'user_not_found') return {};
      const error = Error(
        known ||
          (response.status === 429
            ? '嘗試次數過多，請稍後再試。'
            : path.startsWith('/auth/v1/user') && method === 'PUT'
              ? '密碼更新失敗，請確認密碼規則及驗證是否仍有效。'
              : /^\/auth\/v1\/(recover|resend|signup|settings)/.test(path)
                ? '無法完成申請，請確認信箱、註冊及寄信設定，或稍後再試。'
                : path.startsWith('/auth/')
                  ? '登入失敗，請確認帳號、密碼或重新登入。'
                  : response.status === 401
                    ? '登入已逾時，請重新登入。'
                    : response.status === 413
                      ? '帳本過大，請減少照片或分開保存已結束的週期。'
                      : '雲端操作失敗（' + response.status + '），請重新整理並核對紀錄。'),
      );
      if (
        (path.endsWith('grant_type=refresh_token') && [400, 401, 403].includes(response.status)) ||
        data?.message === 'ADMIN_REQUIRED' ||
        (response.status === 401 && token)
      )
        error.expired = true;
      throw error;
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
      id: res.user.id,
      expires: Date.now() + 1000 * (res.expires_in || 3600),
    };
  }
  async login(email, password) {
    try {
      await this.authenticate('password', { email, password });
      return await this.authorize();
    } catch (e) {
      this.logout();
      throw e;
    }
  }
  async authorize() {
    const { role } = await this.rpc('rb_access');
    const notices = {
      pending: '信箱已驗證，申請正在等待管理者審核。核准後請再登入。',
      rejected: '申請未通過。若需要重新審核，請聯絡主管理者。',
      revoked: '管理權限已停用，請聯絡主管理者。',
      changed: '信箱與核准紀錄不符，請聯絡主管理者。',
      unconfirmed: '請先完成信箱驗證。',
    };
    if (!['owner', 'manager'].includes(role))
      throw Object.assign(
        Error(Object.hasOwn(notices, role) ? notices[role] : messages.ADMIN_REQUIRED),
        { expired: true },
      );
    this.role = role;
    const account = await this.rpc('rb_open');
    if (!account?.meta) throw Error('無法取得管理者帳本');
    return account;
  }
  async rpc(name, args = {}) {
    if (this.isCurrent && !this.isCurrent()) {
      this.onExpired?.('此裝置已登出或切換帳號。');
      throw Error('登入已結束');
    }
    if (!this.session) throw Error('請先登入管理者帳號');
    if (Date.now() + 60000 >= this.session.expires) {
      this.pending ??= (
        this.renew
          ? this.renew()
          : this.authenticate('refresh_token', { refresh_token: this.session.refresh })
      )
        .catch((e) => {
          if (e.expired) this.onExpired?.();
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
  logout(scope = 'local') {
    const old = this.session;
    this.generation++;
    this.session = null;
    this.role = null;
    if (old)
      return this.request('/auth/v1/logout?scope=' + scope, {}, old.token).then(
        () => true,
        () => false,
      );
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
