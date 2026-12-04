/* Cüzdan — arayüz */
(function () {
  'use strict';
  const C = self.Core, IO = self.IO, Sync = self.Sync;
  const LS = 'cuzdan.v1';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  const tl = (v) => nf2.format(v || 0) + ' ₺';
  const tl0 = (v) => nf0.format(Math.round(v || 0)) + ' ₺';
  const compact = (v) => Math.abs(v) >= 1000 ? nf0.format(Math.round(v / 100) / 10).replace(/\.0$/, '') + 'b' : nf0.format(v);
  const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${+d} ${C.AYLAR[+m - 1]} ${y}`; };
  const fmtDay = (iso) => { const d = new Date(iso + 'T12:00'); return d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }); };

  // ---------- durum ----------
  let S = loadState();
  const ui = { period: null, filters: { q: '', cat: '', acc: '' }, showDone: false, yearSel: null, imp: null };
  function loadState() {
    try { const s = JSON.parse(localStorage.getItem(LS)); if (s && s.settings) return normalize(s); } catch { }
    return C.emptyState();
  }
  function normalize(s) { for (const k of ['tx', 'monthly', 'debts', 'debtPayments']) s[k] = s[k] || []; return s; }
  function persist() {
    try { localStorage.setItem(LS, JSON.stringify(S)); }
    catch (e) { toast('Kaydedilemedi: tarayıcı depolama alanı dolu olabilir.'); }
  }
  const isEmpty = () => !C.live(S.tx).length && !C.live(S.monthly).length && !C.live(S.debts).length;
  const cards = () => S.settings.cards || [];
  const accName = (id) => id === 'cash' ? 'Nakit' : ((cards().find(c => c.id === id) || {}).name || id);
  const cats = () => S.settings.categories || [];
  const cardLabel = (l4) => { const n = (S.settings.cardLabels || {})[l4]; return n ? `(${n})` : '•' + l4; };

  /** Değişiklik: koleksiyona kayıt ekle/güncelle */
  function upsert(col, rec) {
    rec.updatedAt = Date.now();
    const i = S[col].findIndex(x => x.id === rec.id);
    if (i >= 0) S[col][i] = rec; else S[col].push(rec);
  }
  function remove(col, id) { const r = S[col].find(x => x.id === id); if (r) { r.deleted = true; r.updatedAt = Date.now(); } }
  function touchSettings() { S.settings.updatedAt = Date.now(); }
  function commit(msg) { persist(); markDirty(); render(); if (msg) toast(msg); scheduleSync(); }

  // ---------- eşitleme ----------
  let syncState = { busy: false, err: null }, syncTimer = null;
  function markDirty() { Sync.setCfg({ dirty: true }); paintSync(); }
  function paintSync() {
    const c = Sync.cfg(), pill = $('#syncPill'), txt = $('#syncText');
    pill.className = 'sync-pill';
    if (syncState.busy) { pill.classList.add('busy'); txt.textContent = 'Eşitleniyor…'; return; }
    if (syncState.err) { pill.classList.add('err'); txt.textContent = 'Eşitleme hatası'; pill.title = syncState.err; return; }
    if (!c.clientId || !c.connected) { txt.textContent = c.dirty ? 'Yalnız bu cihazda' : 'Yerel'; pill.title = 'Drive eşitlemesi kurulmadı (Ayarlar)'; return; }
    if (c.dirty) { pill.classList.add('dirty'); txt.textContent = Sync.tokenValid() ? 'Bekleyen değişiklik' : 'Eşitlemek için dokun'; return; }
    pill.classList.add('ok'); txt.textContent = c.lastSync ? 'Eşitlendi ' + ago(c.lastSync) : 'Bağlı';
  }
  function ago(t) { const m = Math.round((Date.now() - t) / 60000); if (m < 1) return 'şimdi'; if (m < 60) return m + ' dk önce'; const h = Math.round(m / 60); if (h < 24) return h + ' sa önce'; return Math.round(h / 24) + ' gün önce'; }
  async function doSync(interactive) {
    const c = Sync.cfg();
    if (!c.clientId) { if (interactive) { location.hash = '#ayarlar'; toast('Drive eşitlemesi için önce Client ID girin.'); } return; }
    if (syncState.busy) return;
    syncState = { busy: true, err: null }; paintSync();
    try {
      const r = await Sync.sync({ interactive, Core: C, getLocal: () => S, setLocal: (m) => { S = normalize(m); persist(); } });
      if (!r.skipped) { Sync.setCfg({ dirty: false }); if (r.pulled) { render(); if (interactive) toast('Diğer cihazdaki değişiklikler alındı.'); } else if (interactive) toast('Eşitlendi.'); }
    } catch (e) { syncState.err = e.message; if (interactive) toast(e.message, 5000); }
    syncState.busy = false; paintSync();
  }
  function scheduleSync() { clearTimeout(syncTimer); if (Sync.tokenValid()) syncTimer = setTimeout(() => doSync(false), 2500); }

  // ---------- yardımcı UI ----------
  function toast(msg, ms = 2600) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms); }
  function sheet(html, onMount) {
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet" role="dialog">${html}</div>`;
    const close = () => { bg.remove(); document.removeEventListener('keydown', key); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
    document.addEventListener('keydown', key);
    document.body.appendChild(bg);
    $$('[data-close]', bg).forEach(b => b.onclick = close);
    if (onMount) onMount($('.sheet', bg), close);
    return close;
  }
  function confirmBox(text, okLabel = 'Evet', danger = true) {
    return new Promise(res => {
      let done = false;
      const close = sheet(`<h3>Emin misiniz?</h3><p>${text}</p><div class="actions"><button class="btn" data-close>Vazgeç</button><button class="btn ${danger ? 'danger' : 'primary'}" id="okb">${esc(okLabel)}</button></div>`,
        (el, cl) => { $('#okb', el).onclick = () => { done = true; cl(); res(true); }; });
      const obs = new MutationObserver(() => { if (!document.body.contains($('#okb'))) { obs.disconnect(); if (!done) res(false); } });
      obs.observe(document.body, { childList: true }); void close;
    });
  }
  const ICON = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    inst: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
    year: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    debt: '<path d="M4 7h16v12H4zM4 7l3-3h10l3 3M9 13h6"/>',
    inc: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    imp: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    cog: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    left: '<path d="M15 18l-6-6 6-6"/>', right: '<path d="M9 18l6-6-6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M18 6L6 18M6 6l12 12"/>', trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'
  };
  const ic = (n) => `<svg viewBox="0 0 24 24">${ICON[n]}</svg>`;

  // ---------- gezinme ----------
  const ROUTES = {
    ozet: { t: 'Özet', icon: 'home', tab: true, fn: viewSummary },
    harcamalar: { t: 'Harcamalar', icon: 'list', tab: true, fn: viewTx },
    taksit: { t: 'Taksitler', icon: 'inst', tab: true, fn: viewInst },
    yillik: { t: 'Yıllık', icon: 'year', tab: true, fn: viewYear },
    daha: { t: 'Daha fazla', icon: 'more', tab: true, fn: viewMore },
    borc: { t: 'Borçlar', icon: 'debt', fn: viewDebts },
    gelir: { t: 'Gelir ve sabit giderler', icon: 'inc', fn: viewMonthly },
    aktar: { t: 'Ekstre içe aktar', icon: 'imp', fn: viewImport },
    ayarlar: { t: 'Ayarlar', icon: 'cog', fn: viewSettings }
  };
  const route = () => { const r = location.hash.slice(1).split('?')[0]; return ROUTES[r] ? r : 'ozet'; };
  function renderTabs() {
    const r = route(); const wide = matchMedia('(min-width:900px)').matches;
    const keys = wide ? ['ozet', 'harcamalar', 'taksit', 'yillik', 'gelir', 'borc', 'aktar', 'ayarlar'] : ['ozet', 'harcamalar', 'taksit', 'yillik', 'daha'];
    const moreActive = !wide && !ROUTES[r].tab;
    $('#tabs').innerHTML = keys.map(k => `<a href="#${k}" class="${k === r || (k === 'daha' && moreActive) ? 'on' : ''}">${ic(ROUTES[k].icon)}<span>${ROUTES[k].tab || wide ? (k === 'gelir' && wide ? 'Gelir & sabitler' : ROUTES[k].t.replace('Ekstre içe aktar', 'İçe aktar')) : ROUTES[k].t}</span></a>`).join('');
  }
  function render() {
    if (!ui.period) ui.period = C.currentPeriod(S.settings);
    const r = route();
    $('#title').textContent = ROUTES[r].t;
    renderTabs();
    const v = $('#view');
    v.innerHTML = '';
    ROUTES[r].fn(v);
    $$('.fab').forEach(f => f.remove());
    if (['ozet', 'harcamalar', 'taksit'].includes(r)) {
      const f = document.createElement('button'); f.className = 'fab'; f.title = 'Harcama ekle'; f.innerHTML = ic('plus'); f.onclick = () => txForm(); document.body.appendChild(f);
    }
    paintSync();
  }
  function periodNav(onChange) {
    const cur = C.currentPeriod(S.settings);
    return `<div class="period-nav"><button class="icon-btn" data-pn="-1" aria-label="Önceki ay">${ic('left')}</button><div class="lbl">${C.periodLabel(ui.period)}</div><button class="icon-btn" data-pn="1" aria-label="Sonraki ay">${ic('right')}</button>${ui.period !== cur ? `<button class="btn sm now" data-pn="0">Bu döneme dön</button>` : ''}</div>`;
  }
  function bindPeriodNav(el) {
    $$('[data-pn]', el).forEach(b => b.onclick = () => { const d = +b.dataset.pn; ui.period = d === 0 ? C.currentPeriod(S.settings) : C.addMonths(ui.period, d); render(); });
  }
  function tipify(el) {
    const tip = $('#tip');
    $$('[data-tip]', el).forEach(n => {
      n.addEventListener('mouseenter', () => { tip.textContent = n.dataset.tip; tip.style.display = 'block'; });
      n.addEventListener('mousemove', (e) => { tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; });
      n.addEventListener('mouseleave', () => tip.style.display = 'none');
      n.addEventListener('touchstart', (e) => { const t = e.touches[0]; tip.textContent = n.dataset.tip; tip.style.display = 'block'; tip.style.left = t.clientX + 'px'; tip.style.top = (t.clientY - 10) + 'px'; clearTimeout(n._t); n._t = setTimeout(() => tip.style.display = 'none', 1800); }, { passive: true });
    });
  }

  // ---------- ÖZET ----------
  function viewSummary(v) {
    if (isEmpty()) return welcome(v);
    const s = C.summary(S, ui.period);
    const catRows = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
    const maxC = Math.max(1, ...catRows.map(x => x[1]));
    const load = C.installmentLoad(S, C.currentPeriod(S.settings), 12);
    const maxL = Math.max(1, ...load.map(x => x.total));
    const maxIdx = load.findIndex(x => x.total === maxL);
    const accRows = Object.entries(s.byAccount).sort((a, b) => b[1] - a[1]);
    const recent = C.live(S.tx).filter(t => (t.inst | 0) <= 1).sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt)).slice(0, 5);
    v.innerHTML = periodNav() + `
    <div class="card">
      <div class="hero"><span class="muted small">Net durum · ${C.periodLabel(ui.period)}</span>
        <span class="big num ${s.net < 0 ? 'neg' : ''}">${tl0(s.net)}</span>
        <span class="small muted">Gelir − harcama − taksit − sabit gider</span></div>
      <div class="kpis">
        <a class="kpi" href="#gelir" style="text-decoration:none;color:inherit"><div class="k">Gelir</div><div class="v num">${tl0(s.income)}</div></a>
        <a class="kpi" href="#harcamalar" style="text-decoration:none;color:inherit"><div class="k">Harcama (peşin)</div><div class="v num">${tl0(s.spend)}</div></a>
        <a class="kpi" href="#taksit" style="text-decoration:none;color:inherit"><div class="k">Taksitler</div><div class="v num">${tl0(s.inst)}</div></a>
        <a class="kpi" href="#gelir" style="text-decoration:none;color:inherit"><div class="k">Yatırım / borç ödeme</div><div class="v num">${tl0(s.outflow)}</div></a>
      </div>
    </div>
    <div class="grid2">
      <div class="card"><h2>Kategoriler<span class="sp"></span><span class="num" style="text-transform:none;letter-spacing:0">${tl0(s.spend + s.inst)}</span></h2>
        ${catRows.length ? `<div class="hbars">${catRows.map(([c, val]) => `<div class="hbar" data-cat="${esc(c)}" data-tip="${esc(c || 'Kategorisiz')}: ${tl(val)} · %${Math.round(val / (s.spend + s.inst) * 100)}"><span class="${c ? '' : 'muted'}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c || 'Kategorisiz')}</span><div class="track"><div class="fill" style="width:${(val / maxC * 100).toFixed(1)}%"></div></div><span class="num small">${tl0(val)}</span></div>`).join('')}</div>` : '<div class="empty">Bu dönemde harcama yok.</div>'}
      </div>
      <div>
        <div class="card"><h2>Ekstreler bu dönem</h2>
          ${accRows.length ? `<div class="list">${accRows.map(([a, val]) => `<div class="item" data-acc="${esc(a)}"><div class="avatar">${esc(accName(a).slice(0, 2).toUpperCase())}</div><div class="grow"><div class="t1">${esc(accName(a))}</div><div class="t2">peşin + taksit</div></div><div class="amt num">${tl(val)}</div></div>`).join('')}</div>` : '<div class="empty">—</div>'}
        </div>
        <div class="card"><h2>Taksit yükü · önümüzdeki 12 ay</h2>
          <div class="cols">${load.map((x, i) => `<div class="col" data-tip="${C.periodLabel(x.period)}: ${tl(x.total)} · ${x.count} taksit">${(i === 0 || i === maxIdx) && x.total ? `<span class="t num" style="bottom:${(x.total / maxL * 100 * 0.78 + 14).toFixed(0)}%">${compact(x.total)}</span>` : ''}<div class="b ${x.total ? '' : 'zero'}" style="height:${(x.total / maxL * 78).toFixed(1)}%"></div><span class="l">${C.AYLAR[+x.period.slice(5) - 1].slice(0, 3)}</span></div>`).join('')}</div>
        </div>
      </div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Son eklenenler<span class="sp"></span><a href="#harcamalar" class="small" style="text-transform:none;letter-spacing:0">Tümü</a></h2>
      <div class="list">${recent.map(t => txItem(t)).join('') || '<div class="empty">Henüz kayıt yok.</div>'}</div></div>`;
    bindPeriodNav(v); tipify(v);
    $$('.hbar', v).forEach(b => b.onclick = () => { ui.filters = { q: '', cat: b.dataset.cat || '__none', acc: '' }; location.hash = '#harcamalar'; });
    $$('[data-acc]', v).forEach(b => b.onclick = () => { ui.filters = { q: '', cat: '', acc: b.dataset.acc }; location.hash = '#harcamalar'; });
    bindTxItems(v);
  }
  function welcome(v) {
    v.innerHTML = `<div class="card welcome"><h2>Hoş geldin 👋</h2>
      <p class="muted">Veriler yalnızca bu cihazda ve (istersen) kendi Google Drive'ındaki tek bir dosyada tutulur. Nasıl başlayalım?</p>
      <div class="opts">
        <button class="opt" id="w1"><b>Başlangıç dosyasını yükle</b><span class="small muted">Excel'den dönüştürülen <code>cuzdan-baslangic.json</code> dosyasını seç.</span></button>
        <button class="opt" id="w2"><b>Drive'dan getir</b><span class="small muted">Başka bir cihazda zaten kullanıyorsan: Ayarlar → Eşitleme.</span></button>
        <button class="opt" id="w3"><b>Boş başla</b><span class="small muted">Kartını ve kesim gününü ayarlayıp ilk harcamanı gir.</span></button>
      </div></div>`;
    $('#w1').onclick = () => pickJson();
    $('#w2').onclick = () => location.hash = '#ayarlar';
    $('#w3').onclick = () => { location.hash = '#ayarlar'; toast('Önce kartlarını ve kesim günlerini kontrol et.'); };
  }

  // ---------- HARCAMALAR ----------
  function txItem(t, inst) {
    const sub = [accName(t.account) + (t.card ? ' ' + cardLabel(t.card) : ''), t.category || 'Kategorisiz'];
    if (inst) sub.unshift(`Taksit ${inst.k}/${inst.n}`);
    else if ((t.inst | 0) > 1) sub.unshift(`${t.inst} taksit`);
    if (t.note && !inst) sub.push(t.note);
    const amt = inst ? inst.amount : t.amount;
    return `<div class="item" data-tx="${t.id}"><div class="avatar">${esc((t.merchant || '?').replace(/^S\//, '').slice(0, 2).toUpperCase())}</div>
      <div class="grow"><div class="t1">${esc(t.merchant || '(açıklamasız)')}${t.src === 'excel-total' ? ' <span class="badge warn">detaysız</span>' : ''}</div><div class="t2">${sub.map(esc).join(' · ')}</div></div>
      <div class="amt num">${tl(amt)}${inst ? `<div class="tiny faint">toplam ${tl0(t.amount)}</div>` : ''}</div></div>`;
  }
  function bindTxItems(el) { $$('[data-tx]', el).forEach(n => n.onclick = () => txForm(S.tx.find(t => t.id === n.dataset.tx))); }
  function viewTx(v) {
    const f = ui.filters, p = ui.period, q = C.trUpper(f.q);
    const match = (t) => (!f.cat || (f.cat === '__none' ? !t.category : t.category === f.cat)) && (!f.acc || t.account === f.acc) && (!q || C.trUpper(t.merchant + ' ' + t.note + ' ' + t.category).includes(q));
    const pes = C.live(S.tx).filter(t => (t.inst | 0) <= 1 && t.period === p && match(t));
    const ins = C.installmentsIn(S, p).filter(i => match(i.tx));
    const total = pes.reduce((a, t) => a + t.amount, 0) + ins.reduce((a, i) => a + i.amount, 0);
    const byDay = {};
    for (const t of pes) (byDay[t.date] = byDay[t.date] || []).push(t);
    const days = Object.keys(byDay).sort().reverse();
    v.innerHTML = periodNav() + `
      <div class="filters">
        <input type="search" id="fq" placeholder="Ara: işyeri, not…" value="${esc(f.q)}">
        <select id="fc"><option value="">Tüm kategoriler</option><option value="__none" ${f.cat === '__none' ? 'selected' : ''}>Kategorisiz</option>${cats().map(c => `<option ${f.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <select id="fa"><option value="">Tüm hesaplar</option>${[...cards(), { id: 'cash', name: 'Nakit' }].map(c => `<option value="${c.id}" ${f.acc === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      </div>
      <div class="card">
        <div class="row" style="margin-bottom:4px"><span class="muted small grow">${pes.length} harcama${ins.length ? ` + ${ins.length} taksit` : ''}</span><b class="num" style="font-size:18px">${tl(total)}</b></div>
        ${ins.length ? `<div class="day"><span>Bu dönemin taksitleri</span><span class="num">${tl(ins.reduce((a, i) => a + i.amount, 0))}</span></div><div class="list">${ins.sort((a, b) => b.amount - a.amount).map(i => txItem(i.tx, i)).join('')}</div>` : ''}
        ${days.map(d => `<div class="day"><span>${fmtDay(d)}</span><span class="num">${tl(byDay[d].reduce((a, t) => a + t.amount, 0))}</span></div><div class="list">${byDay[d].map(t => txItem(t)).join('')}</div>`).join('')}
        ${!pes.length && !ins.length ? '<div class="empty">Bu dönemde kayıt yok.</div>' : ''}
      </div>`;
    bindPeriodNav(v); bindTxItems(v);
    const fq = $('#fq', v); fq.oninput = () => { ui.filters.q = fq.value; clearTimeout(fq._t); fq._t = setTimeout(() => { render(); const n = $('#fq'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
    $('#fc', v).onchange = (e) => { ui.filters.cat = e.target.value; render(); };
    $('#fa', v).onchange = (e) => { ui.filters.acc = e.target.value; render(); };
  }

  // ---------- harcama formu ----------
  function txForm(t) {
    const isNew = !t;
    const accs = [...cards(), { id: 'cash', name: 'Nakit' }];
    const lastAcc = localStorage.getItem('cuzdan.lastAcc');
    t = t ? { ...t } : { id: C.uid(), date: C.todayISO(), merchant: '', amount: 0, account: accs.find(a => a.id === lastAcc) ? lastAcc : accs[0].id, category: '', note: '', inst: 1, src: 'manual' };
    let catTouched = !isNew, periodTouched = !isNew && t.period !== C.periodFor(t.date, t.account, S.settings);
    const idx = C.buildCategoryIndex(S);
    const merchants = [...new Set(C.live(S.tx).sort((a, b) => b.date.localeCompare(a.date)).map(x => x.merchant).filter(Boolean))].slice(0, 300);
    const instOpts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18, 24, 36];
    if (!instOpts.includes(t.inst | 0)) instOpts.push(t.inst | 0);
    sheet(`<h3>${isNew ? 'Harcama ekle' : 'Harcamayı düzenle'}<span class="sp"></span><button class="icon-btn" data-close aria-label="Kapat">${ic('x')}</button></h3>
      <div class="field"><input id="fAmt" class="amount-input num" inputmode="decimal" placeholder="0,00" value="${t.amount ? nf2.format(t.amount) : ''}" autocomplete="off"><div class="tiny muted" id="fInstInfo" style="text-align:center;min-height:16px"></div></div>
      <div class="field"><label for="fMer">İşyeri / açıklama</label><input id="fMer" list="merList" value="${esc(t.merchant)}" autocomplete="off" placeholder="ör. Migros"><datalist id="merList">${merchants.map(m => `<option value="${esc(m)}">`).join('')}</datalist></div>
      <div class="field"><label>Hesap</label><div class="chips" id="fAcc">${accs.map(a => `<button type="button" class="chip ${a.id === t.account ? 'on' : ''}" data-v="${a.id}">${esc(a.name)}</button>`).join('')}</div></div>
      <div class="two">
        <div class="field"><label for="fDate">Tarih</label><input id="fDate" type="date" value="${t.date}"></div>
        <div class="field"><label for="fInst">Taksit</label><select id="fInst">${instOpts.sort((a, b) => a - b).map(n => `<option value="${n}" ${n === (t.inst | 0 || 1) ? 'selected' : ''}>${n === 1 ? 'Peşin' : n + ' taksit'}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Kategori</label><div class="chips" id="fCat">${['', ...cats()].map(c => `<button type="button" class="chip ${c === t.category ? 'on' : ''}" data-v="${esc(c)}">${esc(c || 'Yok')}</button>`).join('')}</div></div>
      <div class="two">
        <div class="field"><label for="fPer">Ekstre dönemi</label><select id="fPer"></select></div>
        <div class="field"><label for="fNote">Not</label><input id="fNote" value="${esc(t.note)}" placeholder="isteğe bağlı"></div>
      </div>
      ${t.trackFrom ? `<div class="notice info small">Excel'den aktarılan taksit: ${C.periodLabel(t.trackFrom)} öncesindeki taksitler özetlerde sayılmıyor (Excel'deki toplamlarla aynı kalsın diye).</div>` : ''}
      <div class="actions">${isNew ? '' : `<button class="btn danger" id="fDel">${ic('trash')} Sil</button>`}<button class="btn primary" id="fSave">Kaydet</button></div>`,
      (el, close) => {
        const amtEl = $('#fAmt', el), merEl = $('#fMer', el), dateEl = $('#fDate', el), instEl = $('#fInst', el), perEl = $('#fPer', el);
        const computed = () => C.periodFor(dateEl.value || C.todayISO(), t.account, S.settings);
        const fillPeriods = () => {
          const base = computed(); if (!periodTouched) t.period = base;
          const opts = []; for (let k = -3; k <= 3; k++) opts.push(C.addMonths(base, k));
          if (t.period && !opts.includes(t.period)) opts.push(t.period);
          perEl.innerHTML = opts.sort().map(p => `<option value="${p}" ${p === t.period ? 'selected' : ''}>${C.periodLabel(p)}${p === base ? ' (otomatik)' : ''}</option>`).join('');
        };
        const instInfo = () => {
          const n = +instEl.value, a = C.parseAmount(amtEl.value);
          $('#fInstInfo', el).textContent = n > 1 && a > 0 ? `Toplam tutar · aylık ≈ ${tl(a / n)} · son taksit ${C.periodLabel(C.addMonths(t.period || computed(), n - 1))}` : '';
        };
        const paintCats = (sug) => $$('#fCat .chip', el).forEach(b => { b.classList.toggle('on', b.dataset.v === t.category); b.classList.toggle('sug', !!sug && b.dataset.v === sug && !catTouched); });
        $$('#fAcc .chip', el).forEach(b => b.onclick = () => { t.account = b.dataset.v; $$('#fAcc .chip', el).forEach(x => x.classList.toggle('on', x === b)); fillPeriods(); instInfo(); });
        $$('#fCat .chip', el).forEach(b => b.onclick = () => { t.category = b.dataset.v; catTouched = true; paintCats(); });
        merEl.oninput = () => { if (catTouched) return; const s = C.suggestCategory(idx, merEl.value); t.category = s; paintCats(s); };
        dateEl.onchange = () => { fillPeriods(); instInfo(); };
        perEl.onchange = () => { t.period = perEl.value; periodTouched = t.period !== computed(); instInfo(); };
        instEl.onchange = instInfo; amtEl.oninput = instInfo;
        fillPeriods(); instInfo();
        if (isNew) setTimeout(() => amtEl.focus(), 50);
        $('#fSave', el).onclick = () => {
          const a = C.parseAmount(amtEl.value);
          if (!(a > 0)) { amtEl.focus(); toast('Tutar girin.'); return; }
          t.amount = C.r2(a); t.merchant = merEl.value.trim(); t.date = dateEl.value || C.todayISO();
          t.inst = +instEl.value; t.note = $('#fNote', el).value.trim(); t.period = perEl.value;
          if (t.inst <= 1) delete t.trackFrom;
          upsert('tx', t); localStorage.setItem('cuzdan.lastAcc', t.account);
          close(); commit(isNew ? 'Eklendi.' : 'Güncellendi.');
        };
        if (!isNew) $('#fDel', el).onclick = async () => { if (await confirmBox(`“${esc(t.merchant)}” (${tl(t.amount)}) silinsin mi?`, 'Sil')) { remove('tx', t.id); close(); commit('Silindi.'); } };
      });
  }

  // ---------- TAKSİTLER ----------
  function viewInst(v) {
    const p = ui.period;
    const plans = C.live(S.tx).filter(t => (t.inst | 0) > 1).map(t => ({ t, st: C.planStatus(t, p) }));
    const active = plans.filter(x => x.st.active);
    const shown = (ui.showDone ? plans : active).sort((a, b) => a.st.lastPeriod.localeCompare(b.st.lastPeriod) || b.st.perAmount - a.st.perAmount);
    const remainingAll = active.reduce((a, x) => a + x.st.remaining, 0);
    const load = C.installmentLoad(S, p, 12);
    const accIds = [...new Set(plans.map(x => x.t.account))];
    v.innerHTML = periodNav() + `
      <div class="card"><div class="kpis" style="margin-top:0">
        <div class="kpi"><div class="k">Bu dönem</div><div class="v num">${tl0(C.summary(S, p).inst)}</div></div>
        <div class="kpi"><div class="k">Kalan toplam borç</div><div class="v num">${tl0(remainingAll)}</div></div>
        <div class="kpi"><div class="k">Aktif plan</div><div class="v num">${active.length}</div></div>
        <div class="kpi"><div class="k">Son taksit</div><div class="v">${active.length ? C.periodShort(active.map(x => x.st.lastPeriod).sort().pop()) : '—'}</div></div>
      </div></div>
      <div class="card"><h2>Taksit planları<span class="sp"></span><label class="small" style="text-transform:none;letter-spacing:0;font-weight:500"><input type="checkbox" id="sd" ${ui.showDone ? 'checked' : ''}> bitenleri de göster</label></h2>
        <div class="list">${shown.map(({ t, st }) => {
          const k = st.cur ? st.cur.k : (t.period > p ? 0 : t.inst);
          return `<div class="item" data-tx="${t.id}"><div class="grow"><div class="row"><div class="t1 grow">${esc(t.merchant)}</div><div class="amt num">${tl(st.perAmount)}<span class="tiny faint"> /ay</span></div></div>
            <div class="row t2"><span class="grow">${esc(accName(t.account))} · ${st.cur ? `<b>${st.cur.k}/${t.inst}</b> bu dönem` : t.period > p ? `başlangıç ${C.periodShort(t.period)}` : 'bitti'} · son ${C.periodShort(st.lastPeriod)}</span><span class="num">kalan ${tl0(st.remaining)}</span></div>
            <div class="progress"><div style="width:${(k / t.inst * 100).toFixed(0)}%"></div></div></div></div>`;
        }).join('') || '<div class="empty">Aktif taksit yok. Harcama eklerken “Taksit” seçeneğini kullan.</div>'}</div></div>
      <div class="card"><h2>Taksit takvimi</h2><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Dönem</th>${accIds.map(a => `<th>${esc(accName(a))}</th>`).join('')}<th>Toplam</th></tr></thead><tbody>
        ${load.map(x => { const items = C.installmentsIn(S, x.period); return `<tr><td>${C.periodLabel(x.period)}</td>${accIds.map(a => `<td class="num">${(s => s ? nf2.format(s) : '<span class="faint">—</span>')(items.filter(i => i.tx.account === a).reduce((q, i) => q + i.amount, 0))}</td>`).join('')}<td class="num"><b>${x.total ? nf2.format(x.total) : '—'}</b></td></tr>`; }).join('')}
      </tbody></table></div></div>`;
    bindPeriodNav(v); bindTxItems(v);
    $('#sd', v).onchange = (e) => { ui.showDone = e.target.checked; render(); };
  }

  // ---------- YILLIK ----------
  function viewYear(v) {
    const years = [...new Set([...C.live(S.tx).map(t => t.period.slice(0, 4)), ...C.live(S.monthly).map(m => m.period.slice(0, 4)), ui.period.slice(0, 4)])].sort();
    const y = ui.yearSel || ui.period.slice(0, 4);
    const tab = C.yearTable(S, +y);
    const cur = C.currentPeriod(S.settings);
    const allCats = [...new Set(tab.flatMap(m => Object.keys(m.byCategory)))].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, 'tr'));
    const sum = (f) => tab.reduce((a, m) => a + f(m), 0);
    const row = (label, f, cls = '', click) => `<tr class="${cls}"><td>${label}</td>${tab.map(m => `<td class="num ${m.period === cur ? 'cur' : ''} ${click ? 'click' : ''}" ${click ? `data-go="${m.period}"` : ''}>${(v => v ? nf0.format(Math.round(v)) : '<span class="faint">—</span>')(f(m))}</td>`).join('')}<td class="num"><b>${nf0.format(Math.round(sum(f)))}</b></td></tr>`;
    v.innerHTML = `<div class="period-nav"><select id="ys" class="btn">${years.map(x => `<option ${x === y ? 'selected' : ''}>${x}</option>`).join('')}</select><span class="muted small" style="margin-left:8px">Tutarlar ₺, ondalıksız. Bir hücreye dokunarak o ayın harcamalarına git.</span></div>
      <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${y}</th>${tab.map(m => `<th class="${m.period === cur ? 'cur' : ''}">${C.AYLAR[+m.period.slice(5) - 1].slice(0, 3)}</th>`).join('')}<th>Toplam</th></tr></thead><tbody>
        ${row('Gelir', m => m.income)}
        ${row('Harcama (peşin)', m => m.spend, '', true)}
        ${row('Taksit', m => m.inst)}
        ${row('Yatırım / borç ödeme', m => m.outflow, 'sep')}
        <tr class="strong sep"><td>Net</td>${tab.map(m => `<td class="num ${m.period === cur ? 'cur' : ''} ${m.net < 0 ? 'neg' : ''}">${nf0.format(Math.round(m.net))}</td>`).join('')}<td class="num ${sum(m => m.net) < 0 ? 'neg' : ''}">${nf0.format(Math.round(sum(m => m.net)))}</td></tr>
        <tr><td colspan="14" class="muted small" style="text-align:left;padding-top:14px">Kategoriler (peşin + taksit)</td></tr>
        ${allCats.map(c => row(esc(c || 'Kategorisiz'), m => m.byCategory[c] || 0)).join('')}
      </tbody></table></div></div>`;
    $('#ys', v).onchange = (e) => { ui.yearSel = e.target.value; render(); };
    $$('[data-go]', v).forEach(n => n.onclick = () => { ui.period = n.dataset.go; ui.filters = { q: '', cat: '', acc: '' }; location.hash = '#harcamalar'; });
  }

  // ---------- DAHA ----------
  function viewMore(v) {
    v.innerHTML = `<div class="more-grid">
      <a href="#gelir"><b>Gelir ve sabitler</b><span>Maaş, ek gelir, aylık yatırım/borç ödemesi</span></a>
      <a href="#borc"><b>Borçlar</b><span>Kime ne kadar, ne kadarı ödendi</span></a>
      <a href="#aktar"><b>Ekstre içe aktar</b><span>Excel/CSV ekstre ya da kopyala-yapıştır</span></a>
      <a href="#ayarlar"><b>Ayarlar</b><span>Kartlar, kategoriler, Drive eşitleme, yedek</span></a></div>`;
  }

  // ---------- GELİR & SABİTLER ----------
  function viewMonthly(v) {
    const p = ui.period;
    const items = C.live(S.monthly).filter(m => m.period === p);
    const inc = items.filter(m => m.kind === 'income'), out = items.filter(m => m.kind !== 'income');
    const block = (title, list, kind) => `<div class="card"><h2>${title}<span class="sp"></span><button class="btn sm" data-add="${kind}">${ic('plus')} Ekle</button></h2>
      <div class="list">${list.map(m => `<div class="item" data-m="${m.id}"><div class="grow t1">${esc(m.name)}</div><div class="amt num">${tl(m.amount)}</div></div>`).join('') || '<div class="empty small">Kayıt yok.</div>'}</div>
      ${list.length ? `<div class="row" style="justify-content:flex-end;margin-top:8px"><b class="num">${tl(list.reduce((a, m) => a + m.amount, 0))}</b></div>` : ''}</div>`;
    v.innerHTML = periodNav() + `<p class="muted small" style="margin-top:-6px">Bu tutarlar Özet ve Yıllık'taki net durumu hesaplar. Yatırım/borç ödemesi gibi her ay sabit çıkanları “Sabit gider” olarak gir.</p>`
      + block('Gelir', inc, 'income') + block('Sabit gider (yatırım, borç ödeme…)', out, 'outflow') +
      `<div class="card"><h2>Hızlı işlemler</h2><div class="row" style="flex-wrap:wrap">
        <button class="btn" id="cpPrev">Önceki aydan kopyala</button>
        <button class="btn" id="cpNext" ${items.length ? '' : 'disabled'}>Bu ayı yıl sonuna kadar uygula</button></div>
        <p class="tiny muted">Kopyalama yalnızca o ayda aynı isimde kaydı olmayan kalemleri ekler.</p></div>`;
    bindPeriodNav(v);
    $$('[data-add]', v).forEach(b => b.onclick = () => monthlyForm({ kind: b.dataset.add }));
    $$('[data-m]', v).forEach(n => n.onclick = () => monthlyForm(S.monthly.find(m => m.id === n.dataset.m)));
    const copy = (from, toList) => { const src = C.live(S.monthly).filter(m => m.period === from); let n = 0;
      for (const to of toList) for (const m of src) if (!C.live(S.monthly).some(x => x.period === to && x.kind === m.kind && x.name === m.name)) { upsert('monthly', { id: C.uid(), period: to, kind: m.kind, name: m.name, amount: m.amount }); n++; }
      return n; };
    $('#cpPrev', v).onclick = () => { const n = copy(C.addMonths(p, -1), [p]); n ? commit(n + ' kalem kopyalandı.') : toast('Kopyalanacak yeni kalem yok.'); };
    $('#cpNext', v).onclick = async () => {
      const ys = []; let q = C.addMonths(p, 1); while (q.slice(0, 4) === p.slice(0, 4)) { ys.push(q); q = C.addMonths(q, 1); }
      if (!ys.length) return toast('Yıl sonu: sonraki ay yok.');
      if (!await confirmBox(`${C.periodLabel(p)} kalemleri ${C.periodLabel(ys[0])} – ${C.periodLabel(ys[ys.length - 1])} arasına kopyalansın mı?`, 'Uygula', false)) return;
      const n = copy(p, ys); n ? commit(n + ' kalem eklendi.') : toast('Eklenecek yeni kalem yok.');
    };
  }
  function monthlyForm(m) {
    const isNew = !m.id; m = { ...m }; if (isNew) { m.id = C.uid(); m.period = ui.period; m.name = ''; m.amount = 0; }
    const names = [...new Set(C.live(S.monthly).filter(x => x.kind === m.kind).map(x => x.name))];
    sheet(`<h3>${m.kind === 'income' ? 'Gelir' : 'Sabit gider'} · ${C.periodLabel(m.period)}<span class="sp"></span><button class="icon-btn" data-close>${ic('x')}</button></h3>
      <div class="field"><label>Ad</label><input id="mN" list="mNl" value="${esc(m.name)}" placeholder="${m.kind === 'income' ? 'ör. Maaş' : 'ör. Altın birikimi'}"><datalist id="mNl">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
      <div class="field"><label>Tutar</label><input id="mA" class="amount-input num" inputmode="decimal" value="${m.amount ? nf2.format(m.amount) : ''}" placeholder="0,00"></div>
      <div class="actions">${isNew ? '' : `<button class="btn danger" id="mD">Sil</button>`}<button class="btn primary" id="mS">Kaydet</button></div>`, (el, close) => {
      $('#mS', el).onclick = () => { const a = C.parseAmount($('#mA', el).value), n = $('#mN', el).value.trim(); if (!n || !(a >= 0)) return toast('Ad ve tutar girin.'); m.name = n; m.amount = C.r2(a); upsert('monthly', m); close(); commit('Kaydedildi.'); };
      if (!isNew) $('#mD', el).onclick = () => { remove('monthly', m.id); close(); commit('Silindi.'); };
      setTimeout(() => $(isNew ? '#mN' : '#mA', el).focus(), 50);
    });
  }

  // ---------- BORÇLAR ----------
  function viewDebts(v) {
    const ds = C.live(S.debts).map(d => ({ d, st: C.debtStatus(S, d) })).sort((a, b) => (a.st.remaining <= 0) - (b.st.remaining <= 0) || b.st.remaining - a.st.remaining);
    const byUnit = {}; for (const x of ds) byUnit[x.d.unit || 'TL'] = (byUnit[x.d.unit || 'TL'] || 0) + Math.max(0, x.st.remaining);
    v.innerHTML = `<div class="card"><h2>Kalan borç<span class="sp"></span><button class="btn sm" id="dAdd">${ic('plus')} Borç ekle</button></h2>
      <div class="row" style="gap:18px;flex-wrap:wrap">${Object.entries(byUnit).map(([u, val]) => `<div><div class="big num" style="font-size:26px;font-weight:750">${nf2.format(val)} ${esc(u)}</div></div>`).join('') || '<span class="muted">Kayıtlı borç yok.</span>'}</div></div>
      <div class="card"><div class="list">${ds.map(({ d, st }) => `<div class="item" data-d="${d.id}"><div class="grow"><div class="row"><div class="t1 grow">${esc(d.name)}${st.remaining <= 0 ? ' <span class="badge acc">bitti</span>' : ''}</div><div class="amt num">${nf2.format(st.remaining)} ${esc(d.unit || 'TL')}</div></div>
        <div class="row t2"><span class="grow">${esc(d.note || '')}</span><span class="num">${nf2.format(st.paid)} / ${nf2.format(d.total)} ödendi</span></div>
        <div class="progress"><div style="width:${Math.min(100, st.paid / (d.total || 1) * 100).toFixed(0)}%"></div></div></div></div>`).join('') || '<div class="empty">Borçlarını (kişilere, kredilere, altın borcu…) buradan takip edebilirsin.</div>'}</div></div>`;
    $('#dAdd', v).onclick = () => debtForm();
    $$('[data-d]', v).forEach(n => n.onclick = () => debtDetail(S.debts.find(d => d.id === n.dataset.d)));
  }
  function debtForm(d) {
    const isNew = !d; d = d ? { ...d } : { id: C.uid(), name: '', total: 0, unit: 'TL', note: '', startDate: C.todayISO() };
    const units = ['TL', 'USD', 'EUR', 'Gram altın', 'Çeyrek altın'];
    sheet(`<h3>${isNew ? 'Borç ekle' : 'Borcu düzenle'}<span class="sp"></span><button class="icon-btn" data-close>${ic('x')}</button></h3>
      <div class="field"><label>Kime / ne</label><input id="dN" value="${esc(d.name)}" placeholder="ör. Ahmet, ihtiyaç kredisi"></div>
      <div class="two"><div class="field"><label>Toplam</label><input id="dT" inputmode="decimal" class="num" value="${d.total ? nf2.format(d.total) : ''}"></div>
      <div class="field"><label>Birim</label><select id="dU">${units.map(u => `<option ${u === d.unit ? 'selected' : ''}>${u}</option>`).join('')}</select></div></div>
      <div class="field"><label>Not</label><input id="dNo" value="${esc(d.note)}" placeholder="ör. vade, faiz"></div>
      <div class="actions">${isNew ? '' : '<button class="btn danger" id="dDel">Sil</button>'}<button class="btn primary" id="dS">Kaydet</button></div>`, (el, close) => {
      $('#dS', el).onclick = () => { const t = C.parseAmount($('#dT', el).value); d.name = $('#dN', el).value.trim(); if (!d.name || !(t > 0)) return toast('Ad ve toplam girin.'); d.total = C.r2(t); d.unit = $('#dU', el).value; d.note = $('#dNo', el).value.trim(); upsert('debts', d); close(); commit('Kaydedildi.'); };
      if (!isNew) $('#dDel', el).onclick = async () => { if (await confirmBox(`“${esc(d.name)}” borcu ve tüm ödemeleri silinsin mi?`, 'Sil')) { remove('debts', d.id); C.live(S.debtPayments).filter(p => p.debtId === d.id).forEach(p => remove('debtPayments', p.id)); close(); commit('Silindi.'); } };
    });
  }
  function debtDetail(d) {
    const st = C.debtStatus(S, d);
    sheet(`<h3>${esc(d.name)}<span class="sp"></span><button class="btn sm" id="ddE">Düzenle</button><button class="icon-btn" data-close>${ic('x')}</button></h3>
      <div class="kpis" style="margin-top:0;grid-template-columns:repeat(3,1fr)"><div class="kpi"><div class="k">Toplam</div><div class="v num" style="font-size:15px">${nf2.format(d.total)}</div></div><div class="kpi"><div class="k">Ödenen</div><div class="v num" style="font-size:15px">${nf2.format(st.paid)}</div></div><div class="kpi"><div class="k">Kalan</div><div class="v num" style="font-size:15px">${nf2.format(st.remaining)}</div></div></div>
      <hr class="s"><div class="two"><div class="field"><label>Ödeme (${esc(d.unit)})</label><input id="pA" inputmode="decimal" class="num"></div><div class="field"><label>Tarih</label><input id="pD" type="date" value="${C.todayISO()}"></div></div>
      <div class="field"><input id="pN" placeholder="Not (isteğe bağlı)"></div><button class="btn primary" id="pS" style="width:100%">Ödeme ekle</button>
      <div class="list" style="margin-top:10px">${st.pays.map(p => `<div class="item" data-p="${p.id}"><div class="grow"><div class="t1">${fmtDate(p.date)}</div><div class="t2">${esc(p.note || '')}</div></div><div class="amt num">${nf2.format(p.amount)}</div><button class="icon-btn" data-pdel="${p.id}" aria-label="Sil">${ic('trash')}</button></div>`).join('')}</div>`, (el, close) => {
      $('#ddE', el).onclick = () => { close(); debtForm(d); };
      $('#pS', el).onclick = () => { const a = C.parseAmount($('#pA', el).value); if (!(a > 0)) return toast('Tutar girin.'); upsert('debtPayments', { id: C.uid(), debtId: d.id, date: $('#pD', el).value || C.todayISO(), amount: C.r2(a), note: $('#pN', el).value.trim() }); close(); commit('Ödeme eklendi.'); debtDetail(d); };
      $$('[data-pdel]', el).forEach(b => b.onclick = (e) => { e.stopPropagation(); remove('debtPayments', b.dataset.pdel); close(); commit('Ödeme silindi.'); debtDetail(d); });
    });
  }

  // ---------- İÇE AKTAR ----------
  function viewImport(v) {
    const imp = ui.imp || (ui.imp = { account: (cards()[0] || {}).id, sheets: null, sheetIdx: 0, map: null, period: null, cands: null, source: '' });
    const accs = cards();
    v.innerHTML = `<div class="card"><h2>1 · Kart ve dosya</h2>
      <div class="field"><label>Hangi kartın ekstresi?</label><div class="chips" id="iAcc">${accs.map(a => `<button class="chip ${a.id === imp.account ? 'on' : ''}" data-v="${a.id}">${esc(a.name)}</button>`).join('')}</div></div>
      <div class="row" style="flex-wrap:wrap"><label class="btn primary">${ic('imp')} Ekstre seç (PDF, Excel, CSV)<input type="file" id="iFile" accept=".pdf,.xlsx,.xls,.csv,.txt,.html,.htm" hidden></label><span class="muted small">${esc(imp.source)}</span></div>
      <details style="margin-top:12px" ${imp.source === 'yapıştırılan metin' ? 'open' : ''}><summary class="small" style="cursor:pointer">…ya da satırları yapıştır (PDF / internet şubesi tablosu)</summary>
        <textarea class="paste field" id="iPaste" style="width:100%;margin-top:8px;border:1px solid var(--line);border-radius:10px;padding:10px;background:var(--bg)" placeholder="05.11.2026  MIGROS KOCAELI  1.234,56&#10;06.11.2026  TRENDYOL 2/6  450,00"></textarea>
        <button class="btn" id="iPasteGo">Yapıştırılanı oku</button></details>
      <p class="tiny muted" style="margin-bottom:0">Dosya bu cihazda okunur, hiçbir yere gönderilmez. Ziraat ve Yapı Kredi PDF ekstreleri doğrudan tanınır: banka, kart, dönem ve taksitler otomatik bulunur; mevcut kayıtların ve taksit planlarının üzerinden geçilip eksikler eklenir, hatalı planlar düzeltilir.</p></div>
      <div id="iStep2"></div>`;
    $$('#iAcc .chip', v).forEach(b => b.onclick = () => { imp.account = b.dataset.v; if (imp.mode === 'stmt') imp.cands = C.statementToCandidates(imp.st, imp.account, S); else { imp.map = loadMap(imp.account) || imp.map; recompute(); } render(); });
    $('#iFile', v).onchange = async (e) => { const f = e.target.files[0]; if (f) openFile(f); };
    $('#iPasteGo', v).onclick = () => { const t = $('#iPaste', v).value; if (!t.trim()) return toast('Önce satırları yapıştırın.'); setRows([IO.readDelimited(t)], 'yapıştırılan metin'); };
    if (imp.mode === 'stmt') stepStmt($('#iStep2', v));
    else if (imp.sheets) step2($('#iStep2', v));
  }
  async function openFile(f, password) {
    const imp = ui.imp;
    try {
      toast('Okunuyor…', 1200);
      const r = await IO.readAnyFile(f, { password });
      if (r.kind === 'pdf') {
        const st = C.parseStatement(r.lines);
        if (st.rows.length && st.period) {
          imp.mode = 'stmt'; imp.st = st; imp.source = f.name;
          imp.account = C.accountForBank(S.settings, st.bank) || imp.account;
          imp.cands = C.statementToCandidates(st, imp.account, S); render(); return;
        }
        toast('Bu PDF tanınan bir ekstre biçiminde değil; sütunları elle seçin.', 4000);
      }
      imp.mode = 'cols'; setRows(r.sheets, f.name);
    } catch (err) {
      if (err.needPassword) {
        sheet(`<h3>PDF parolası</h3><p class="small muted">${esc(err.message)} Bankanın ekstre parolasını girin (genelde e-postada yazar). Parola kaydedilmez.</p><div class="field"><input id="pp" type="password" autocomplete="off"></div><div class="actions"><button class="btn" data-close>Vazgeç</button><button class="btn primary" id="ppGo">Aç</button></div>`,
          (el, close) => { setTimeout(() => $('#pp', el).focus(), 50); $('#ppGo', el).onclick = () => { const p = $('#pp', el).value; close(); openFile(f, p); }; });
      } else toast('Okunamadı: ' + err.message, 6000);
    }
  }
  const BANK_NAMES = { ziraat: 'Ziraat Bankası', yapikredi: 'Yapı Kredi', vakif: 'VakıfBank' };
  const STATUS = {
    new: ['Yeni', 'acc'], duplicate: ['Zaten kayıtlı', ''], 'maybe-duplicate': ['Benzer kayıt var', 'warn'], 'known-plan': ['Plan doğru', ''],
    credit: ['Ödeme / iade', ''], 'plan-fix': ['Planı düzelt', 'warn'], 'plan-missing': ['Ekstrede yok → sil', 'neg'], 'tx-missing': ['Ekstrede yok', 'warn']
  };
  function stepStmt(box) {
    const imp = ui.imp, st = imp.st, cands = imp.cands;
    const ok = st.check && Math.abs(st.check.diff) < 0.01;
    const order = { 'plan-missing': 0, 'tx-missing': 1, 'plan-fix': 2, new: 3, 'maybe-duplicate': 4, 'known-plan': 5, duplicate: 6, credit: 7 };
    const rows = cands.map((c, i) => ({ c, i })).sort((a, b) => (order[a.c.status] - order[b.c.status]) || ((!!b.c.ins) - (!!a.c.ins)) || a.c.date.localeCompare(b.c.date));
    const cnt = (f) => cands.filter(c => c.include && f(c)).length;
    const nNew = cnt(c => c.status !== 'plan-fix' && !/missing/.test(c.status) && !c.ins && !c.trackOnly), nPlan = cnt(c => c.ins && c.status !== 'plan-fix' && !c.trackOnly && !/missing/.test(c.status)),
      nFix = cnt(c => c.status === 'plan-fix' || c.trackOnly), nDel = cnt(c => /missing/.test(c.status));
    const groups = {}; for (const c of cands) groups[c.status] = (groups[c.status] || 0) + 1;
    const tot = C.live(S.tx).find(t => t.src === 'excel-total' && t.period === st.period);
    box.innerHTML = `<div class="card"><h2>2 · Ekstre</h2>
      <div class="row" style="flex-wrap:wrap;gap:6px 14px"><b>${esc(BANK_NAMES[st.bank] || 'Banka tanınmadı')}</b><span class="muted small">Hesap kesim ${fmtDate(st.cut)} → <b>${C.periodLabel(st.period)}</b> dönemi</span>${st.due ? `<span class="muted small">Son ödeme ${fmtDate(st.due)}</span>` : ''}</div>
      <div class="small muted" style="margin:6px 0 10px">Kartlar: ${st.cards.map(c => esc(cardLabel(c))).join(', ') || '—'}</div>
      ${st.check ? `<div class="notice ${ok ? 'info' : 'err'} small">${ok ? '✓ Ekstre tutarlı okundu' : `⚠ ${tl(Math.abs(st.check.diff))} fark var — bazı satırlar okunamamış olabilir, eklemeden önce kontrol edin`}: önceki borç ${tl(st.check.prev)} + harcamalar ${tl(st.check.debit)} − ödemeler ${tl(st.check.credit)} = dönem borcu ${tl(st.check.debt)}</div>` : ''}
      ${imp.account ? '' : '<div class="notice err small">Bu banka için Ayarlar\'da kart bulunamadı. Yukarıdan hangi karta yazılacağını seçin.</div>'}
      ${tot ? `<div class="notice small">${C.periodLabel(st.period)} için Excel'den gelen detaysız toplam (${tl(tot.amount)}) bu ekstrenin tutarı kadar azaltılacak; çift sayılmaz.</div>` : ''}
      <div class="small">${Object.entries(groups).sort((a, b) => order[a[0]] - order[b[0]]).map(([k, n]) => `<span class="badge ${STATUS[k][1]}" style="margin:0 4px 4px 0">${STATUS[k][0]}: ${n}</span>`).join('')}</div></div>
      <div class="card"><h2>3 · Kontrol et</h2>
      <div class="tbl-wrap"><table class="tbl import-tbl"><thead><tr><th></th><th>Tarih</th><th>Açıklama</th><th>Kategori</th><th style="text-align:right">Tutar</th><th>Durum</th></tr></thead><tbody>
      ${rows.map(({ c, i }) => `<tr class="${c.include ? '' : 'off'}"><td><input type="checkbox" data-inc="${i}" ${c.include ? 'checked' : ''} ${c.status === 'known-plan' && !c.trackOnly || c.status === 'credit' ? 'disabled' : ''}></td>
        <td class="num">${c.date ? c.date.split('-').reverse().join('.') : ''}</td>
        <td style="white-space:normal;min-width:190px;max-width:320px" title="${esc(c.desc)}">${esc(c.merchant)}${c.ins ? ` <span class="badge acc">${c.ins.k}/${c.ins.n}</span>` : ''}${c.card ? ` <span class="tiny faint">${esc(cardLabel(c.card))}</span>` : ''}
          ${c.status === 'plan-fix' ? `<div class="tiny muted">plan: ${C.periodShort(c.fixFrom.period)} başlangıç, toplam ${nf2.format(c.fixFrom.amount)} → ${C.periodShort(c.startPeriod)}, ${nf2.format(c.total)}</div>` : c.ins && c.status === 'new' ? `<div class="tiny muted">yeni plan: ${C.periodShort(c.startPeriod)} – ${C.periodShort(C.addMonths(c.startPeriod, c.ins.n - 1))}</div>` : c.status === 'plan-missing' ? '<div class="tiny muted">bu dönemde taksiti olmalıydı ama ekstrede yok</div>' : ''}</td>
        <td>${/missing|credit/.test(c.status) ? esc(c.category || '') : `<select data-cat="${i}"><option value="">—</option>${cats().map(k => `<option ${k === c.category ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>`}</td>
        <td class="r num">${nf2.format(c.amount)}${c.ins && c.total ? `<div class="tiny faint">toplam ${nf0.format(c.total)}</div>` : ''}</td><td><span class="badge ${STATUS[c.status][1]}">${STATUS[c.status][0]}</span></td></tr>`).join('')}
      </tbody></table></div>
      <div class="small muted" style="margin-top:10px">${[nNew && nNew + ' yeni harcama', nPlan && nPlan + ' yeni taksit planı', nFix && nFix + ' plan düzeltmesi', nDel && nDel + ' kayıt silinecek'].filter(Boolean).join(' · ') || 'Yapılacak değişiklik yok — bu ekstre zaten kayıtlı.'}</div>
      <div class="actions"><button class="btn" id="iReset">Vazgeç</button><button class="btn primary" id="iGo" ${nNew + nPlan + nFix + nDel && imp.account ? '' : 'disabled'}>Uygula</button></div>
      <p class="tiny muted">Kategoriler geçmişteki seçimlerinden öğrenilir; burada değiştirdiğin her kategori bir dahaki ekstrede otomatik gelir.</p></div>`;
    $$('[data-inc]', box).forEach(c => c.onchange = () => { cands[+c.dataset.inc].include = c.checked; render(); });
    $$('[data-cat]', box).forEach(s => s.onchange = () => { cands[+s.dataset.cat].category = s.value; });
    $('#iReset', box).onclick = () => { ui.imp = null; render(); };
    $('#iGo', box).onclick = () => {
      const now = Date.now();
      const r = C.applyCandidates(S, cands, now, { period: st.period });
      const card = cards().find(k => k.id === imp.account);
      if (card) { card.cuts = [...new Set([...(card.cuts || []), st.cut, st.nextCut].filter(Boolean))].sort().slice(-24); if (st.cut) card.cutDay = +st.cut.slice(8); touchSettings(); }
      ui.imp = null; ui.period = st.period;
      commit([r.added && r.added + ' kayıt eklendi', r.fixed && r.fixed + ' plan düzeltildi', r.removed && r.removed + ' kayıt silindi'].filter(Boolean).join(', ') || 'Tamam.');
      location.hash = '#harcamalar';
    };
  }
  const loadMap = (acc) => { try { return JSON.parse(localStorage.getItem('cuzdan.map.' + acc)); } catch { return null; } };
  function setRows(sheets, source) {
    const imp = ui.imp;
    sheets = sheets.map(s => s.filter(r => r.some(c => String(c).trim() !== '')));
    let best = 0, bestScore = -1;
    sheets.forEach((s, i) => { const g = C.guessColumns(s); const score = (g.date >= 0) * 2 + (g.amount >= 0) * 2 + (g.header >= 0) + Math.min(s.length, 500) / 1000; if (score > bestScore) { bestScore = score; best = i; } });
    imp.sheets = sheets; imp.sheetIdx = best; imp.source = source;
    const saved = loadMap(imp.account);
    const g = C.guessColumns(sheets[best]);
    imp.map = g.date >= 0 && g.amount >= 0 ? g : (saved || g);
    imp.period = null; imp.mode = 'cols'; recompute(); render();
  }
  function recompute() {
    const imp = ui.imp; if (!imp.sheets) return;
    const rows = imp.sheets[imp.sheetIdx].slice(imp.map.header + 1);
    if (imp.map.date < 0 || imp.map.amount < 0 || imp.map.desc < 0) { imp.cands = []; return; }
    if (!imp.period) {
      const dates = rows.map(r => C.parseDate(r[imp.map.date])).filter(Boolean).sort();
      imp.period = dates.length ? C.periodFor(dates[dates.length - 1], imp.account, S.settings) : C.currentPeriod(S.settings);
    }
    imp.cands = C.statementCandidates(rows, imp.map, { account: imp.account, statementPeriod: imp.period, state: S });
  }
  function step2(box) {
    const imp = ui.imp, rows = imp.sheets[imp.sheetIdx], cols = Math.max(0, ...rows.slice(0, 50).map(r => r.length));
    const colOpts = (sel) => `<option value="-1">—</option>` + Array.from({ length: cols }, (_, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${String.fromCharCode(65 + i)}: ${esc(String((rows[Math.max(0, imp.map.header)] || [])[i] ?? '').slice(0, 22))}</option>`).join('');
    const cands = imp.cands || [];
    const pers = []; for (let k = -3; k <= 2; k++) pers.push(C.addMonths(imp.period, k));
    const sel = cands.filter(c => c.include);
    box.innerHTML = `<div class="card"><h2>2 · Sütunlar</h2>
      ${imp.sheets.length > 1 ? `<div class="field"><label>Sayfa / tablo</label><select id="iSh">${imp.sheets.map((s, i) => `<option value="${i}" ${i === imp.sheetIdx ? 'selected' : ''}>${i + 1}. (${s.length} satır)</option>`).join('')}</select></div>` : ''}
      <div class="two"><div class="field"><label>Tarih sütunu</label><select data-col="date">${colOpts(imp.map.date)}</select></div><div class="field"><label>Tutar sütunu</label><select data-col="amount">${colOpts(imp.map.amount)}</select></div></div>
      <div class="two"><div class="field"><label>Açıklama sütunu</label><select data-col="desc">${colOpts(imp.map.desc)}</select></div><div class="field"><label>Ekstre dönemi</label><select id="iPer">${pers.map(p => `<option value="${p}" ${p === imp.period ? 'selected' : ''}>${C.periodLabel(p)}</option>`).join('')}</select></div></div>
      <p class="tiny muted" style="margin:0">Ekstre dönemi yalnızca taksit satırlarının hangi aya ait olduğunu belirlemek için kullanılır; peşin harcamaların dönemi tarihe ve kesim gününe göre hesaplanır.</p></div>
      <div class="card"><h2>3 · Önizleme<span class="sp"></span><span style="text-transform:none;letter-spacing:0">${sel.length} / ${cands.length} seçili</span></h2>
      ${cands.length ? `<div class="tbl-wrap"><table class="tbl import-tbl"><thead><tr><th><input type="checkbox" id="iAll" ${sel.length === cands.length ? 'checked' : ''}></th><th>Tarih</th><th>Açıklama</th><th>Kategori</th><th style="text-align:right">Tutar</th><th>Durum</th></tr></thead><tbody>
        ${cands.map((c, i) => `<tr class="${c.include ? '' : 'off'}"><td><input type="checkbox" data-inc="${i}" ${c.include ? 'checked' : ''}></td><td class="num">${c.date.split('-').reverse().join('.')}</td>
          <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis" title="${esc(c.desc)}">${esc(c.merchant)}${c.ins ? ` <span class="badge acc">${c.ins.k}/${c.ins.n}</span>` : ''}</td>
          <td><select data-cat="${i}"><option value="">—</option>${cats().map(k => `<option ${k === c.category ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></td>
          <td class="r num">${nf2.format(c.amount)}${c.ins ? `<div class="tiny faint">toplam ${nf0.format(c.total)}</div>` : ''}</td><td><span class="badge ${STATUS[c.status][1]}">${STATUS[c.status][0]}</span></td></tr>`).join('')}
      </tbody></table></div>
      <div class="actions"><button class="btn" id="iReset">Temizle</button><button class="btn primary" id="iGo" ${sel.length ? '' : 'disabled'}>${sel.length} kaydı ekle</button></div>`
      : '<div class="notice">Satır bulunamadı. Sütun seçimlerini kontrol edin; tarih, açıklama ve tutar sütunlarının üçü de seçilmeli.</div>'}
      <p class="tiny muted">“Mevcut taksit”: bu satır zaten takip ettiğin bir taksit planına ait, eklenmez. Taksitli yeni satırlar tek bir plan olarak (toplam tutar = taksit × sayı) eklenir.</p></div>`;
    $$('[data-col]', box).forEach(s => s.onchange = () => { imp.map[s.dataset.col] = +s.value; recompute(); render(); });
    if ($('#iSh', box)) $('#iSh', box).onchange = (e) => { imp.sheetIdx = +e.target.value; imp.map = C.guessColumns(imp.sheets[imp.sheetIdx]); imp.period = null; recompute(); render(); };
    $('#iPer', box).onchange = (e) => { imp.period = e.target.value; recompute(); render(); };
    $$('[data-inc]', box).forEach(c => c.onchange = () => { cands[+c.dataset.inc].include = c.checked; render(); });
    $$('[data-cat]', box).forEach(s => s.onchange = () => { cands[+s.dataset.cat].category = s.value; });
    if ($('#iAll', box)) $('#iAll', box).onchange = (e) => { cands.forEach(c => c.include = e.target.checked); render(); };
    if ($('#iReset', box)) $('#iReset', box).onclick = () => { ui.imp = null; render(); };
    if ($('#iGo', box)) $('#iGo', box).onclick = () => {
      const r = C.applyCandidates(S, cands, Date.now(), { period: imp.period }); const n = r.added + r.fixed;
      localStorage.setItem('cuzdan.map.' + imp.account, JSON.stringify({ header: imp.map.header, date: imp.map.date, desc: imp.map.desc, amount: imp.map.amount }));
      ui.imp = null; ui.period = imp.period; commit(n + ' kayıt eklendi.'); location.hash = '#harcamalar';
    };
  }

  // ---------- AYARLAR ----------
  function viewSettings(v) {
    const c = Sync.cfg();
    v.innerHTML = `
      <div class="card"><h2>Kartlar</h2>
        <p class="small muted" style="margin-top:0">Kesim günü: o günden <i>sonraki</i> harcamalar bir sonraki ayın ekstresine yazılır. (Ör. kesim 13 → 14 Mart'taki harcama Nisan dönemi.)</p>
        <div class="list">${cards().map(k => `<div class="item" style="cursor:default"><input data-cn="${k.id}" value="${esc(k.name)}" class="grow" style="border:1px solid var(--line);border-radius:8px;padding:7px 9px;background:var(--bg)"><label class="small muted">Kesim</label><input data-cd="${k.id}" type="number" min="1" max="31" value="${k.cutDay || ''}" style="width:62px;border:1px solid var(--line);border-radius:8px;padding:7px;background:var(--bg)"><button class="icon-btn" data-cx="${k.id}" aria-label="Kartı sil">${ic('trash')}</button></div>`).join('')}</div>
        <button class="btn sm" id="cAdd" style="margin-top:8px">${ic('plus')} Kart ekle</button>
        ${(() => { const l4 = [...new Set(C.live(S.tx).map(t => t.card).filter(Boolean))].sort(); return l4.length ? `<hr class="s"><div class="small muted" style="margin-bottom:6px">Ekstrelerde görülen kart numaraları — ek kartlara isim verebilirsin (ör. “Eşim”).</div><div class="list">${l4.map(n => `<div class="item" style="cursor:default"><span class="num grow">•••• ${n}</span><input data-cl="${n}" value="${esc((S.settings.cardLabels || {})[n] || '')}" placeholder="isim" style="width:150px;border:1px solid var(--line);border-radius:8px;padding:7px 9px;background:var(--bg)"></div>`).join('')}</div>` : ''; })()}</div>
      <div class="card"><h2>Kategoriler</h2>
        <div class="chips">${cats().map(k => `<span class="chip" style="cursor:default">${esc(k)} <button class="icon-btn" style="padding:0 0 0 4px" data-kr="${esc(k)}" aria-label="Yeniden adlandır">✎</button><button class="icon-btn" style="padding:0 0 0 2px" data-kx="${esc(k)}" aria-label="Sil">×</button></span>`).join('')}</div>
        <div class="row" style="margin-top:10px"><input id="kNew" placeholder="Yeni kategori" class="grow" style="border:1px solid var(--line);border-radius:8px;padding:8px 10px;background:var(--bg)"><button class="btn sm" id="kAdd">Ekle</button></div></div>
      <div class="card"><h2>Google Drive eşitleme</h2>
        <p class="small muted" style="margin-top:0">Veri Drive'ında tek bir dosyada (<code>${Sync.FILE_NAME}</code>) durur. Uygulama yalnızca kendi oluşturduğu bu dosyayı görebilir; diğer Drive dosyalarına erişimi yoktur. Kurulum için KURULUM.md'deki adımları izle.</p>
        <div class="field"><label>Google OAuth Client ID</label><input id="sCid" value="${esc(c.clientId || '')}" placeholder="1234…apps.googleusercontent.com" autocomplete="off"></div>
        <div class="field"><label>Şifreleme parolası (isteğe bağlı)</label><input id="sPass" type="password" value="${esc(c.newPassphrase ?? c.passphrase ?? '')}" placeholder="Boş bırakılırsa şifresiz" autocomplete="new-password"><span class="tiny muted">Doluysa Drive'daki dosya bu parolayla şifrelenir, Google içeriği okuyamaz. Her cihaza aynı parolayı gir. Parolayı unutursan Drive kopyası açılamaz (cihazlardaki veri yine durur).</span></div>
        <div class="row" style="flex-wrap:wrap"><button class="btn primary" id="sGo">${c.connected ? 'Şimdi eşitle' : 'Bağlan ve eşitle'}</button>${c.connected ? '<button class="btn" id="sOff">Bağlantıyı kes</button>' : ''}</div>
        <p class="tiny muted">${c.lastSync ? 'Son eşitleme: ' + new Date(c.lastSync).toLocaleString('tr-TR') : 'Henüz eşitlenmedi.'}${syncState.err ? ` · <span class="neg">${esc(syncState.err)}</span>` : ''}</p></div>
      <div class="card"><h2>Yedek ve dışa aktarma</h2>
        <div class="row" style="flex-wrap:wrap"><button class="btn" id="bX">Excel'e aktar (.xlsx)</button><button class="btn" id="bJ">Yedek indir (.json)</button><button class="btn" id="bL">Yedekten yükle / birleştir</button></div>
        <p class="tiny muted">Yedekten yükleme mevcut verinin üzerine yazmaz, birleştirir.</p></div>
      <div class="card"><h2>Bu cihaz</h2><p class="small muted" style="margin-top:0">${C.live(S.tx).length} harcama · ${C.live(S.monthly).length} gelir/sabit kalem · ${C.live(S.debts).length} borç</p>
        <button class="btn danger" id="bWipe">Bu cihazdaki veriyi sil</button><p class="tiny muted">Drive'daki dosyaya dokunmaz.</p></div>`;
    // kartlar
    $$('[data-cn]', v).forEach(i => i.onchange = () => { const k = cards().find(x => x.id === i.dataset.cn); k.name = i.value.trim() || k.name; touchSettings(); commit(); });
    $$('[data-cd]', v).forEach(i => i.onchange = () => { const k = cards().find(x => x.id === i.dataset.cd); const d = Math.min(31, Math.max(1, +i.value || 31)); k.cutDay = d; touchSettings(); commit('Kesim günü kaydedildi. Mevcut kayıtların dönemi değişmez; yenilerde geçerli.'); });
    $$('[data-cx]', v).forEach(b => b.onclick = async () => {
      const used = C.live(S.tx).filter(t => t.account === b.dataset.cx).length;
      if (used) return toast(`Bu kartta ${used} kayıt var; önce kayıtları başka karta taşıyın veya kartın adını değiştirin.`, 4500);
      if (await confirmBox('Kart silinsin mi?', 'Sil')) { S.settings.cards = cards().filter(x => x.id !== b.dataset.cx); touchSettings(); commit(); }
    });
    $$('[data-cl]', v).forEach(i => i.onchange = () => { S.settings.cardLabels = { ...(S.settings.cardLabels || {}), [i.dataset.cl]: i.value.trim() }; if (!i.value.trim()) delete S.settings.cardLabels[i.dataset.cl]; touchSettings(); commit(); });
    $('#cAdd', v).onclick = () => { S.settings.cards.push({ id: 'k' + C.uid(), name: 'Yeni kart', cutDay: 13 }); touchSettings(); commit(); };
    // kategoriler
    $('#kAdd', v).onclick = () => { const n = C.trUpper($('#kNew', v).value.trim()); if (!n) return; if (cats().includes(n)) return toast('Zaten var.'); S.settings.categories.push(n); touchSettings(); commit(); };
    $$('[data-kx]', v).forEach(b => b.onclick = async () => {
      const k = b.dataset.kx, n = C.live(S.tx).filter(t => t.category === k).length;
      if (await confirmBox(`“${esc(k)}” kategorisi silinsin mi?${n ? ` ${n} kayıt “Kategorisiz” olacak.` : ''}`, 'Sil')) {
        S.settings.categories = cats().filter(x => x !== k); C.live(S.tx).filter(t => t.category === k).forEach(t => { t.category = ''; t.updatedAt = Date.now(); }); touchSettings(); commit();
      }
    });
    $$('[data-kr]', v).forEach(b => b.onclick = () => {
      const k = b.dataset.kr;
      sheet(`<h3>Kategoriyi yeniden adlandır</h3><div class="field"><input id="kR" value="${esc(k)}"></div><div class="actions"><button class="btn" data-close>Vazgeç</button><button class="btn primary" id="kRs">Kaydet</button></div>`, (el, close) => {
        $('#kRs', el).onclick = () => { const n = C.trUpper($('#kR', el).value.trim()); if (!n || n === k) return close(); if (cats().includes(n)) return toast('Bu isimde kategori var.');
          S.settings.categories = cats().map(x => x === k ? n : x); C.live(S.tx).filter(t => t.category === k).forEach(t => { t.category = n; t.updatedAt = Date.now(); }); touchSettings(); close(); commit('Güncellendi.'); };
      });
    });
    // eşitleme
    $('#sCid', v).onchange = (e) => { Sync.setCfg({ clientId: e.target.value.trim(), connected: false, token: null, fileId: null }); paintSync(); };
    $('#sPass', v).onchange = (e) => { const p = e.target.value; const cc = Sync.cfg(); if (!cc.connected && !cc.lastSync) Sync.setCfg({ passphrase: p, newPassphrase: null }); else Sync.setCfg({ newPassphrase: p }); toast('Parola bir sonraki eşitlemede uygulanacak.'); };
    $('#sGo', v).onclick = async () => { Sync.setCfg({ clientId: $('#sCid', v).value.trim() }); await doSync(true); render(); };
    if ($('#sOff', v)) $('#sOff', v).onclick = () => { Sync.disconnect(); render(); toast('Bağlantı kesildi. Veriler bu cihazda duruyor.'); };
    // yedek
    $('#bJ', v).onclick = () => IO.download(new Blob([JSON.stringify(S)], { type: 'application/json' }), `cuzdan-yedek-${C.todayISO()}.json`);
    $('#bL', v).onclick = () => pickJson();
    $('#bX', v).onclick = exportXlsx;
    $('#bWipe', v).onclick = async () => { if (await confirmBox('Bu cihazdaki tüm veri silinecek. Drive\'a eşitlenmemiş değişiklikler kaybolur. Devam edilsin mi?', 'Hepsini sil')) { localStorage.removeItem(LS); Sync.setCfg({ dirty: false, fileId: null }); S = C.emptyState(); ui.period = null; render(); } };
  }
  function pickJson() {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return;
      try {
        let o = JSON.parse(await f.text());
        if (o.cuzdanEncrypted) { const pass = Sync.cfg().passphrase; o = await Sync.decode(JSON.stringify(o), pass); }
        if (!o.settings || !Array.isArray(o.tx)) throw new Error('Bu bir Cüzdan yedeği değil.');
        const wasEmpty = isEmpty();
        S = normalize(C.merge(S, normalize(o)));
        if (wasEmpty && o.settings) { S.settings = o.settings; }
        ui.period = null; commit(`${C.live(o.tx).length} harcama yüklendi.`); location.hash = '#ozet';
      } catch (e) { toast('Yüklenemedi: ' + e.message, 5000); }
    };
    i.click();
  }
  function exportXlsx() {
    const txs = C.live(S.tx).slice().sort((a, b) => a.date.localeCompare(b.date));
    const h = [['Tarih', 'İşyeri', 'Hesap', 'Dönem', 'Kategori', 'Tutar', 'Taksit sayısı', 'Not']].concat(
      txs.filter(t => (t.inst | 0) <= 1).map(t => [t.date, t.merchant, accName(t.account), C.periodLabel(t.period), t.category, t.amount, '', t.note]));
    const ins = [['Dönem', 'İşyeri', 'Hesap', 'Kaçıncı', 'Taksit sayısı', 'Taksit tutarı', 'Toplam', 'Kategori']];
    for (const t of txs.filter(t => (t.inst | 0) > 1)) for (const s of C.schedule(t)) ins.push([C.periodLabel(s.period), t.merchant, accName(t.account), s.k, s.n, s.amount, t.amount, t.category]);
    const years = [...new Set(txs.map(t => +t.period.slice(0, 4)))].sort();
    const sheets = [{ name: 'Harcamalar', rows: h, widths: [12, 34, 14, 14, 14, 13, 8, 30] }, { name: 'Taksitler', rows: ins, widths: [14, 30, 14, 9, 9, 13, 13, 14] }];
    for (const y of years) {
      const tab = C.yearTable(S, y); const allCats = [...new Set(tab.flatMap(m => Object.keys(m.byCategory)))].sort();
      const r = [[String(y), ...tab.map(m => C.periodLabel(m.period)), 'Toplam']];
      const add = (l, f) => r.push([l, ...tab.map(f), C.r2(tab.reduce((a, m) => a + f(m), 0))]);
      add('Gelir', m => m.income); add('Harcama (peşin)', m => m.spend); add('Taksit', m => m.inst); add('Yatırım / borç ödeme', m => m.outflow); add('NET', m => m.net); r.push([]);
      for (const c of allCats) add(c || 'Kategorisiz', m => m.byCategory[c] || 0);
      sheets.push({ name: 'Yıllık ' + y, rows: r, widths: [22, ...Array(13).fill(13)] });
    }
    const d = [['Borç', 'Birim', 'Toplam', 'Ödenen', 'Kalan', 'Not']];
    for (const x of C.live(S.debts)) { const st = C.debtStatus(S, x); d.push([x.name, x.unit, x.total, st.paid, st.remaining, x.note]); }
    sheets.push({ name: 'Borçlar', rows: d, widths: [26, 12, 13, 13, 13, 30] });
    IO.download(IO.writeXlsx(sheets), `cuzdan-${C.todayISO()}.xlsx`);
  }

  // ---------- başlat ----------
  window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
  matchMedia('(min-width:900px)').addEventListener('change', renderTabs);
  $('#syncPill').onclick = () => doSync(true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { paintSync(); if (Sync.tokenValid()) doSync(false); } });
  setInterval(paintSync, 60000);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  render();
  if (Sync.tokenValid()) doSync(false);
  self.__cuzdan = { get S() { return S; }, render, exportXlsx };
})();
