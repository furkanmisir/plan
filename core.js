/* Cüzdan — çekirdek mantık (arayüzden bağımsız, Node'da test edilebilir) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const COLLECTIONS = ['tx', 'monthly', 'debts', 'debtPayments'];
  const DEFAULT_CATEGORIES = ['YEMEK', 'MARKET', 'GİYİM', 'EV İHTİYAÇ', 'HEDİYE', 'TATİL', 'ATIŞTIRMA', 'EĞLENCE',
    'GEREKSİZ', 'FATURA', 'BORÇ', 'SAĞLIK', 'KİŞİSEL', 'EĞİTİM', 'BAĞIŞ', 'BANKA MASRAF'];

  // ---------- yardımcılar ----------
  const uid = () => (Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
  const trUpper = (s) => String(s || '').replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase();

  function emptyState() {
    return {
      version: 1,
      settings: { cards: [{ id: 'kart1', name: 'Kredi kartı', cutDay: 13 }], categories: DEFAULT_CATEGORIES.slice(), updatedAt: 0 },
      tx: [], monthly: [], debts: [], debtPayments: []
    };
  }

  // ---------- dönem (YYYY-MM) ----------
  function addMonths(p, k) {
    let [y, m] = p.split('-').map(Number);
    m += k; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
    return y + '-' + String(m).padStart(2, '0');
  }
  const periodLabel = (p) => { const [y, m] = p.split('-'); return AYLAR[+m - 1] + ' ' + y; };
  const periodShort = (p) => { const [y, m] = p.split('-'); return AYLAR[+m - 1].slice(0, 3) + ' ' + y.slice(2); };
  const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  /** Bir harcamanın düştüğü ekstre dönemi. Kart: kesim gününden sonra → sonraki ay. Nakit: aynı ay. */
  function periodFor(dateISO, account, settings) {
    const [y, m, d] = dateISO.split('-').map(Number);
    const base = y + '-' + String(m).padStart(2, '0');
    if (account === 'cash') return base;
    const card = (settings.cards || []).find(c => c.id === account);
    const cut = card && card.cutDay ? card.cutDay : 31;
    return d > cut ? addMonths(base, 1) : base;
  }
  function currentPeriod(settings) {
    // Kartlı bir kullanıcı için "bu dönem" = ilk kartın bugünkü ekstre dönemi
    const c = (settings.cards || [])[0];
    return periodFor(todayISO(), c ? c.id : 'cash', settings);
  }

  // ---------- taksit ----------
  const live = (arr) => (arr || []).filter(x => !x.deleted);

  /** Taksitli işlemin tüm taksitleri: [{k, n, period, amount}] */
  function schedule(t) {
    const n = Math.max(1, t.inst | 0);
    const per = r2(t.amount / n);
    const out = [];
    for (let k = 1; k <= n; k++) {
      const amount = k < n ? per : r2(t.amount - per * (n - 1));
      out.push({ k, n, period: addMonths(t.period, k - 1), amount });
    }
    return out;
  }
  /** Bir dönemde ödenen taksitler (trackFrom'dan önceki taksitler sayılmaz: Excel'den gelen geçmiş). */
  function installmentsIn(state, p) {
    const res = [];
    for (const t of live(state.tx)) {
      if ((t.inst | 0) <= 1) continue;
      if (t.trackFrom && p < t.trackFrom) continue;
      for (const s of schedule(t)) if (s.period === p) res.push({ tx: t, ...s });
    }
    return res;
  }
  function planStatus(t, p) {
    const sch = schedule(t);
    const paid = sch.filter(s => s.period < p);
    const cur = sch.find(s => s.period === p);
    const left = sch.filter(s => s.period >= p);
    return {
      sch, cur, lastPeriod: sch[sch.length - 1].period,
      remaining: r2(left.reduce((a, s) => a + s.amount, 0)),
      paidCount: paid.length, active: left.length > 0, perAmount: sch[0].amount
    };
  }

  // ---------- özet ----------
  function summary(state, p) {
    const s = { period: p, income: 0, outflow: 0, spend: 0, inst: 0, byAccount: {}, byCategory: {}, incomeItems: [], outflowItems: [] };
    const acc = (a, v) => { s.byAccount[a] = r2((s.byAccount[a] || 0) + v); };
    const cat = (c, v) => { const k = c || ''; s.byCategory[k] = r2((s.byCategory[k] || 0) + v); };
    for (const t of live(state.tx)) {
      if ((t.inst | 0) > 1 || t.period !== p) continue;
      s.spend += t.amount; acc(t.account, t.amount); cat(t.category, t.amount);
    }
    for (const i of installmentsIn(state, p)) { s.inst += i.amount; acc(i.tx.account, i.amount); cat(i.tx.category, i.amount); }
    for (const m of live(state.monthly)) {
      if (m.period !== p) continue;
      if (m.kind === 'income') { s.income += m.amount; s.incomeItems.push(m); } else { s.outflow += m.amount; s.outflowItems.push(m); }
    }
    s.spend = r2(s.spend); s.inst = r2(s.inst); s.income = r2(s.income); s.outflow = r2(s.outflow);
    s.net = r2(s.income - s.spend - s.inst - s.outflow);
    return s;
  }
  function yearTable(state, year) {
    const months = Array.from({ length: 12 }, (_, i) => year + '-' + String(i + 1).padStart(2, '0'));
    return months.map(p => summary(state, p));
  }
  /** Önümüzdeki n dönemin taksit yükü (bugünden itibaren). */
  function installmentLoad(state, fromP, n) {
    return Array.from({ length: n }, (_, i) => {
      const p = addMonths(fromP, i);
      const items = installmentsIn(state, p);
      return { period: p, total: r2(items.reduce((a, x) => a + x.amount, 0)), count: items.length };
    });
  }

  // ---------- borç ----------
  function debtStatus(state, d) {
    const pays = live(state.debtPayments).filter(x => x.debtId === d.id);
    const paid = r2(pays.reduce((a, x) => a + x.amount, 0));
    return { paid, remaining: r2(d.total - paid), pays: pays.sort((a, b) => b.date.localeCompare(a.date)) };
  }

  // ---------- birleştirme (eşitleme) ----------
  /** İki durumu kayıt bazında birleştirir: aynı id → updatedAt büyük olan kazanır; silinmeler mezar taşıyla korunur. */
  function merge(a, b) {
    const out = { version: 1 };
    const sa = a.settings || {}, sb = b.settings || {};
    out.settings = (sb.updatedAt || 0) > (sa.updatedAt || 0) ? sb : sa;
    for (const c of COLLECTIONS) {
      const map = new Map();
      for (const x of (a[c] || [])) map.set(x.id, x);
      for (const y of (b[c] || [])) {
        const x = map.get(y.id);
        if (!x || (y.updatedAt || 0) > (x.updatedAt || 0) || ((y.updatedAt || 0) === (x.updatedAt || 0) && y.deleted && !x.deleted)) map.set(y.id, y);
      }
      out[c] = [...map.values()];
    }
    return out;
  }
  /** İçerik özeti: iki durum aynı mı? */
  function fingerprint(s) {
    const parts = [String((s.settings || {}).updatedAt || 0)];
    for (const c of COLLECTIONS) for (const x of (s[c] || []).slice().sort((p, q) => p.id < q.id ? -1 : 1)) parts.push(x.id + ':' + (x.updatedAt || 0) + (x.deleted ? 'd' : ''));
    let h = 2166136261; const str = parts.join('|');
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16) + ':' + parts.length;
  }
  /** 90 günden eski mezar taşlarını temizle. */
  function compact(s, now) {
    const lim = (now || Date.now()) - 90 * 864e5;
    for (const c of COLLECTIONS) s[c] = (s[c] || []).filter(x => !(x.deleted && (x.updatedAt || 0) < lim));
    return s;
  }

  // ---------- kategori önerisi ----------
  function normMerchant(m) {
    let s = trUpper(m).replace(/^S\//, '').replace(/[^A-ZÇĞİÖŞÜ0-9 ]+/g, ' ');
    s = s.replace(/\b(TRTR|TR|TURKEY|İSTANBUL|ISTANBUL|KOCAELİ|KOCAELI|İZMİT|IZMIT|GÖLCÜK|GOLCUK|ANKARA|İZMİR|AŞ|A Ş|LTD|ŞTİ|STI|TİC|SAN)\b/g, ' ');
    return s.replace(/\s+/g, ' ').trim().split(' ').slice(0, 2).join(' ');
  }
  const KEYWORDS = [
    [/MİGROS|MIGROS|A101|BİM\b|BIM\b|ŞOK|SOK MARKET|CARREFOUR|MARKET|MANAV|KASAP|PAZAR|FIRIN|GETİR|GETIR/, 'MARKET'],
    [/YEMEK|RESTORAN|RESTAURANT|KEBAP|DÖNER|DONER|PİDE|BURGER|PIZZA|PİZZA|CAFE|KAFE|KAHVE|STARBUCKS|LOKANTA/, 'YEMEK'],
    [/ECZANE|ECZ|HASTANE|KLİNİK|KLINIK|DİŞ|DOKTOR|SAĞLIK|SAGLIK|LAB/, 'SAĞLIK'],
    [/TURKCELL|TÜRKCELL|VODAFONE|TÜRK TELEKOM|TURK TELEKOM|TTNET|İSU|ISU|İZGAZ|IZGAZ|SEDAŞ|ELEKTRİK|ELEKTRIK|DOĞALGAZ|NETFLIX|SPOTIFY|YOUTUBE|APPLE\.COM|GOOGLE/, 'FATURA'],
    [/FAİZ|FAIZ|BSMV|KKDF|KART ÜCRET|AİDAT/, 'BANKA MASRAF'],
    [/LCW|LC WAİKİKİ|LCWAİKİKİ|DEFACTO|KOTON|ZARA|H&M|MAVİ|BEYMEN|BOYNER|FLO\b|GİYİM/, 'GİYİM'],
    [/İKEA|IKEA|KOÇTAŞ|KOCTAS|BAUHAUS|ENGLISH HOME|MADAME COCO|TEKNOSA|MEDIAMARKT/, 'EV İHTİYAÇ'],
    [/AKARYAKIT|OPET|SHELL|PETROL|BP\b|TOTAL|OTOPARK|HGS|OGS/, 'KİŞİSEL']
  ];
  function buildCategoryIndex(state) {
    const idx = new Map();
    const txs = live(state.tx).filter(t => t.category).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    for (const t of txs) idx.set(normMerchant(t.merchant), t.category);
    return idx;
  }
  function suggestCategory(idx, merchant) {
    const k = normMerchant(merchant);
    if (k && idx.has(k)) return idx.get(k);
    const first = k.split(' ')[0];
    if (first && first.length > 3) for (const [key, v] of idx) if (key.split(' ')[0] === first) return v;
    const U = trUpper(merchant);
    for (const [re, c] of KEYWORDS) if (re.test(U)) return c;
    return '';
  }

  // ---------- sayı / tarih ayrıştırma (ekstre için) ----------
  function parseAmount(v) {
    if (typeof v === 'number') return v;
    let s = String(v || '').replace(/\s|TL|TRY|₺/gi, '');
    if (!s) return NaN;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/[-−]$/.test(s)) { neg = true; s = s.slice(0, -1); }
    if (/^[-−]/.test(s)) { neg = true; s = s.slice(1); }
    if (/^\+/.test(s)) s = s.slice(1);
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');      // 1.234,56
    else if (/\.\d{1,2}$/.test(s) && /,/.test(s)) s = s.replace(/,/g, '');      // 1,234.56
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');           // 1.234
    else s = s.replace(',', '.');
    const n = parseFloat(s);
    return isNaN(n) ? NaN : (neg ? -n : n);
  }
  function parseDate(v) {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === 'number' && v > 20000 && v < 80000) { // Excel seri tarih
      const d = new Date(Date.UTC(1899, 11, 30) + v * 864e5); return d.toISOString().slice(0, 10);
    }
    const s = String(v || '').trim();
    let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    if (m) { let y = +m[3]; if (y < 100) y += 2000; return y + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[1]).padStart(2, '0'); }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    return null;
  }
  /** Açıklamada "2/6", "TAKSİT 2/6", "6 TAKSİTİN 2." gibi kalıpları yakalar → {k, n} */
  function detectInstallment(desc) {
    const s = trUpper(desc);
    let m = s.match(/(?:^|[^0-9/])(\d{1,2})\s*\/\s*(\d{1,2})(?![0-9/])/);
    if (m) { const k = +m[1], n = +m[2]; if (n >= 2 && n <= 48 && k >= 1 && k <= n) return { k, n }; }
    m = s.match(/(\d{1,2})\s*TAKS[İI]T[İI]N\s*(\d{1,2})/);
    if (m) { const n = +m[1], k = +m[2]; if (n >= 2 && k >= 1 && k <= n) return { k, n }; }
    return null;
  }
  function cleanMerchant(desc) {
    return String(desc || '').replace(/(?:TAKS[İI]T\s*)?\d{1,2}\s*\/\s*\d{1,2}\s*(?:TAKS[İI]T|TKS)?/gi, ' ').replace(/\s+/g, ' ').trim();
  }
  const PAYMENT_RE = /ÖDEME(N[İI]Z)?\b|ODEME|TEŞEKKÜR|TESEKKUR|HESAPTAN|OTOMATİK ÖDEME|İADE|IADE|BORÇ ÖDE/i;

  /**
   * Ekstre satırlarını içe aktarma adaylarına çevirir.
   * rows: [[...hücre]], map: {date, desc, amount} sütun indeksleri, opts: {account, statementPeriod, state}
   */
  function statementCandidates(rows, map, opts) {
    const { account, statementPeriod, state } = opts;
    const idx = buildCategoryIndex(state);
    const existing = live(state.tx);
    const out = [];
    for (const row of rows) {
      const date = parseDate(row[map.date]);
      let amount = parseAmount(row[map.amount]);
      const desc = String(row[map.desc] == null ? '' : row[map.desc]).trim();
      if (!date || isNaN(amount) || !desc) continue;
      const credit = amount < 0 || PAYMENT_RE.test(trUpper(desc));
      amount = Math.abs(amount);
      if (!amount) continue;
      const ins = detectInstallment(desc);
      const merchant = cleanMerchant(desc) || desc;
      const c = { date, desc, merchant, amount: r2(amount), account, category: suggestCategory(idx, merchant), credit, ins: null, status: 'new', include: !credit };
      if (ins) {
        // Ekstrede taksit satırı = taksit tutarı. Plan başlangıcı = ekstre dönemi - (k-1)
        c.ins = ins;
        c.startPeriod = addMonths(statementPeriod, -(ins.k - 1));
        c.total = r2(amount * ins.n);
        const match = existing.find(t => (t.inst | 0) === ins.n && t.account === account &&
          Math.abs(t.amount / ins.n - amount) < 1.5 && Math.abs(monthDiff(t.period, c.startPeriod)) <= 1);
        if (match) { c.status = 'known-plan'; c.include = false; c.matchId = match.id; }
      } else {
        c.period = periodFor(date, account, state.settings);
        const nm = normMerchant(merchant);
        const dup = existing.find(t => (t.inst | 0) <= 1 && t.date === date && Math.abs(t.amount - c.amount) < 0.01 &&
          (normMerchant(t.merchant) === nm || nm.split(' ')[0] === normMerchant(t.merchant).split(' ')[0]));
        const dupAmt = !dup && existing.find(t => (t.inst | 0) <= 1 && t.date === date && Math.abs(t.amount - c.amount) < 0.01);
        if (dup) { c.status = 'duplicate'; c.include = false; }
        else if (dupAmt) { c.status = 'maybe-duplicate'; c.include = false; }
      }
      if (credit) c.status = 'credit';
      out.push(c);
    }
    return out;
  }
  function monthDiff(a, b) { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y1 - y2) * 12 + (m1 - m2); }
  function candidateToTx(c, now) {
    const base = { id: uid(), merchant: c.merchant, account: c.account, category: c.category || '', note: '', src: 'import', updatedAt: now || Date.now() };
    if (c.ins) return { ...base, date: c.date, amount: c.total, inst: c.ins.n, period: c.startPeriod, note: 'Ekstreden: ' + c.desc };
    return { ...base, date: c.date, amount: c.amount, inst: 1, period: c.period };
  }

  /** Sütun eşleşmesini başlık satırından tahmin et. */
  function guessColumns(rows) {
    for (let r = 0; r < Math.min(rows.length, 40); r++) {
      const h = rows[r].map(x => trUpper(x));
      const find = (re) => h.findIndex(x => re.test(x));
      const date = find(/TAR[İI]H/), desc = find(/AÇIKLAMA|ACIKLAMA|İŞLEM|ISLEM|İŞYERİ|ISYERI|HAREKET/), amount = find(/TUTAR|MİKTAR|MIKTAR/);
      if (date >= 0 && amount >= 0) return { header: r, date, desc: desc >= 0 && desc !== date ? desc : (date + 1), amount };
    }
    // başlık yoksa içerikten: tarih gibi görünen, sayı gibi görünen, en uzun metin
    const sample = rows.slice(0, 30); const cols = Math.max(0, ...sample.map(r => r.length));
    let date = -1, amount = -1, desc = -1, best = 0;
    for (let c = 0; c < cols; c++) {
      const vals = sample.map(r => r[c]).filter(v => v !== '' && v != null);
      if (date < 0 && vals.filter(v => parseDate(v)).length > vals.length / 2) { date = c; continue; }
      if (vals.filter(v => !isNaN(parseAmount(v))).length > vals.length / 2) { amount = c; continue; }
      const len = vals.reduce((a, v) => a + String(v).length, 0);
      if (len > best) { best = len; desc = c; }
    }
    return { header: -1, date, desc, amount };
  }

  return {
    AYLAR, DEFAULT_CATEGORIES, uid, r2, trUpper, emptyState, addMonths, periodLabel, periodShort, todayISO, periodFor, currentPeriod,
    live, schedule, installmentsIn, planStatus, summary, yearTable, installmentLoad, debtStatus,
    merge, fingerprint, compact, normMerchant, buildCategoryIndex, suggestCategory,
    parseAmount, parseDate, detectInstallment, cleanMerchant, statementCandidates, candidateToTx, guessColumns, monthDiff
  };
});
