/* Cüzdan — Google Drive eşitleme. Sunucu yok: her cihaz verinin tam kopyasını tutar,
   Drive'daki tek bir JSON dosyası ortak buluşma noktasıdır. İsteğe bağlı uçtan uca şifreleme. */
(function (root) {
  'use strict';
  const FILE_NAME = 'cuzdan-veri.json';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const KEY = 'cuzdan.sync';
  let tokenClient = null, gisLoading = null;

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { } };
  const cfg = () => load();
  const setCfg = (patch) => { const o = { ...load(), ...patch }; save(o); return o; };

  function loadGis() {
    if (root.google && root.google.accounts && root.google.accounts.oauth2) return Promise.resolve();
    if (gisLoading) return gisLoading;
    gisLoading = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => res(); s.onerror = () => { gisLoading = null; rej(new Error('Google oturum betiği yüklenemedi (internet bağlantısını kontrol edin).')); };
      document.head.appendChild(s);
    });
    return gisLoading;
  }
  const tokenValid = () => { const c = cfg(); return c.token && c.tokenExp && Date.now() < c.tokenExp - 60e3; };

  /** interactive=true: kullanıcı dokunuşuyla çağrılmalı (açılır pencere). */
  async function getToken(interactive) {
    if (tokenValid()) return cfg().token;
    if (!interactive) return null;
    const clientId = cfg().clientId;
    if (!clientId) throw new Error('Önce Ayarlar → Eşitleme bölümüne Google Client ID girin.');
    await loadGis();
    return new Promise((res, rej) => {
      tokenClient = root.google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope: SCOPE,
        callback: (r) => {
          if (r.error) return rej(new Error('Google izni alınamadı: ' + r.error));
          setCfg({ token: r.access_token, tokenExp: Date.now() + (r.expires_in || 3600) * 1000, connected: true });
          res(r.access_token);
        },
        error_callback: (e) => rej(new Error(e && e.type === 'popup_closed' ? 'Google penceresi kapatıldı.' : 'Google girişi başarısız: ' + (e && (e.message || e.type))))
      });
      tokenClient.requestAccessToken({ prompt: cfg().connected ? '' : 'consent' });
    });
  }

  async function api(token, url, opts = {}) {
    const r = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + token, ...(opts.headers || {}) } });
    if (r.status === 401) { setCfg({ token: null, tokenExp: 0 }); throw new Error('Google oturumunun süresi doldu, yeniden "Eşitle"ye dokunun.'); }
    if (!r.ok) throw new Error('Drive hatası ' + r.status + ': ' + (await r.text()).slice(0, 200));
    return r;
  }
  async function findFile(token) {
    const c = cfg();
    if (c.fileId) {
      try { const r = await api(token, `https://www.googleapis.com/drive/v3/files/${c.fileId}?fields=id,trashed`); const j = await r.json(); if (!j.trashed) return c.fileId; } catch (e) { if (/oturum/.test(e.message)) throw e; }
    }
    const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
    const r = await api(token, `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,modifiedTime)&orderBy=modifiedTime desc`);
    const j = await r.json(); const id = j.files && j.files[0] ? j.files[0].id : null;
    setCfg({ fileId: id }); return id;
  }
  async function download(token, id) {
    const r = await api(token, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
    return r.text();
  }
  async function upload(token, id, body) {
    if (id) { await api(token, `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }); return id; }
    const boundary = 'cz' + Math.random().toString(36).slice(2);
    const meta = { name: FILE_NAME, mimeType: 'application/json', description: 'Cüzdan uygulamasının veri dosyası. Elle düzenlemeyin.' };
    const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
    const r = await api(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body: multipart });
    const j = await r.json(); setCfg({ fileId: j.id }); return j.id;
  }

  // ---------- şifreleme (AES-GCM, PBKDF2) ----------
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function deriveKey(pass, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encode(state, pass) {
    const json = JSON.stringify(state);
    if (!pass) return json;
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(pass, salt);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(json)));
    return JSON.stringify({ cuzdanEncrypted: 1, salt: b64(salt), iv: b64(iv), data: b64(ct) });
  }
  async function decode(text, pass) {
    const o = JSON.parse(text);
    if (!o.cuzdanEncrypted) return o;
    if (!pass) throw new Error('Drive\'daki veri şifreli. Ayarlar → Eşitleme bölümüne şifreyi girin.');
    try {
      const key = await deriveKey(pass, unb64(o.salt));
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, key, unb64(o.data));
      return JSON.parse(new TextDecoder().decode(pt));
    } catch { throw new Error('Şifre yanlış: Drive\'daki veri çözülemedi.'); }
  }

  /**
   * Tam eşitleme: indir → birleştir → (gerekirse) yükle.
   * getLocal(): yerel durum, setLocal(merged): yerel durumu güncelle. Dönen: {pulled, pushed}
   */
  async function sync({ interactive, getLocal, setLocal, Core }) {
    const token = await getToken(interactive);
    if (!token) return { skipped: true };
    const c0 = cfg();
    const decPass = c0.passphrase || '';
    const encPass = c0.newPassphrase !== undefined && c0.newPassphrase !== null ? c0.newPassphrase : decPass;
    const passChanging = encPass !== decPass;
    const id = await findFile(token);
    const local = getLocal();
    let merged = local, pulled = false, pushed = false;
    if (id) {
      const text = await download(token, id);
      let remote;
      try { remote = await decode(text, decPass); }
      catch (e) { if (passChanging) remote = await decode(text, encPass); else throw e; }
      merged = Core.compact(Core.merge(local, remote));
      pulled = Core.fingerprint(merged) !== Core.fingerprint(local);
      if (pulled) setLocal(merged);
      if (passChanging || Core.fingerprint(merged) !== Core.fingerprint(remote)) { await upload(token, id, await encode(merged, encPass)); pushed = true; }
    } else {
      await upload(token, null, await encode(merged, encPass)); pushed = true;
    }
    if (passChanging) setCfg({ passphrase: encPass, newPassphrase: null });
    setCfg({ lastSync: Date.now() });
    return { pulled, pushed };
  }

  function disconnect() {
    const c = cfg();
    if (c.token && root.google && root.google.accounts) try { root.google.accounts.oauth2.revoke(c.token, () => { }); } catch { }
    setCfg({ token: null, tokenExp: 0, connected: false, fileId: null });
  }

  root.Sync = { cfg, setCfg, sync, tokenValid, getToken, disconnect, encode, decode, FILE_NAME };
})(self);
