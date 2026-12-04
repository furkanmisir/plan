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
    if (card && card.cuts && card.cuts.length) {
      const c = card.cuts.slice().sort().find(x => x >= dateISO);
      if (c && monthDiff(c.slice(0, 7), base) <= 1) return c.slice(0, 7);
    }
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
    const floorFirst = t.instRule === 'floorFirst';   // Ziraat: taksitler aşağı yuvarlanır, kalan kuruş ilk taksitte
    const per = floorFirst ? Math.floor(t.amount / n * 100 + 1e-6) / 100 : r2(t.amount / n);
    const out = [];
    for (let k = 1; k <= n; k++) {
      const rest = r2(t.amount - per * (n - 1));
      const amount = floorFirst ? (k === 1 ? rest : per) : (k < n ? per : rest);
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
  const STOP = new Set(['TRTR', 'TR', 'TURKEY', 'İSTANBUL', 'ISTANBUL', 'İSTANB', 'KOCAELİ', 'KOCAELI', 'KOCAEL', 'İZMİT', 'IZMIT', 'GÖLCÜK', 'GOLCUK', 'BAŞİSKELE', 'BASISKELE',
    'ANKARA', 'İZMİR', 'IZMIR', 'BURSA', 'SAKARYA', 'LONDON', 'AŞ', 'A', 'Ş', 'S', 'LTD', 'ŞTİ', 'STI', 'TİC', 'TIC', 'SAN', 'VE', 'ÖDEAL']);
  function normMerchant(m) {
    const words = trUpper(m).replace(/^S\//, '').replace(/[^A-ZÇĞİÖŞÜ0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w) && !/^\d+$/.test(w));
    return words.slice(0, 2).join(' ');
  }
  // güçlü işaretler: geçmişteki benzer isimden önce gelir
  const STRONG = [
    [/FA[İI]Z|KKDF|BSMV|KART [ÜU]CRET|YILLIK KART|AİDAT/, 'BANKA MASRAF'],
    [/(^| )KYK( |$)|KRED[İI] [ÖO]DEME|KRED[İI] TAKS[İI]T/, 'BORÇ'],
    [/FATURA|TURKCELL|VODAFONE|TÜRK TELEKOM|TURK TELEKOM|TT ?NET|SUPERONLINE|POWERNET|İSU( |$)|ISU( |$)|İZGAZ|IZGAZ|SEPAŞ|SEPAS|SEDAŞ|ENERJ[İI]|DOĞALGAZ|DOGALGAZ|NETFLIX|SPOTIFY|YOUTUBE|DISNEY|BLUTV|EXXEN/, 'FATURA'],
    [/ECZANE|ECZ\.|POL[İI]KL[İI]N|HASTANE|KL[İI]N[İI]K|D[İI]Ş HEK|LABORATUVAR|TIP MERKEZ/, 'SAĞLIK']
  ];
  const WEAK = [
    [/M[İI]GROS|A101|(^| )B[İI]M( |$|\/| A)|ŞOK MARKET|SOK MARKET|CARREFOUR|MARKET|MANAV|KASAP|KASABI|PAZAR|FIRIN|GETİR|GETIR|MEYVE|SEBZE|KURUYEM|BAHARAT|TARIM|GIDA/, 'MARKET'],
    [/YEMEK|RESTORAN|RESTAURANT|KEBAP|DÖNER|DONER|PİDE|PIDE|BURGER|PIZZA|PİZZA|KÖFTE|KOFTE|PİLAV|PILAV|LOKANTA|CAFE|KAFE|KAHVE|STARBUCKS/, 'YEMEK'],
    [/S[İI]M[İI]T|PASTANE|BÖREK|BOREK|BAKLAVA|DONDURMA/, 'ATIŞTIRMA'],
    [/LCW|LC WA[İI]K[İI]K[İI]|DEFACTO|KOTON|ZARA|H&M|MAV[İI]( |$)|BEYMEN|BOYNER|FLO( |$)|G[İI]Y[İI]M|TEKST[İI]L|DOLAP/, 'GİYİM'],
    [/İKEA|IKEA|KOÇTAŞ|KOCTAS|BAUHAUS|ENGLISH HOME|MADAME COCO|TEKNOSA|MEDIAMARKT|TRENDYOL|HEPS[İI]BURADA|HEPS[İI]PAY|AMAZON/, 'EV İHTİYAÇ'],
    [/AKARYAKIT|OPET|SHELL|PETROL|PETRO( |$)|(^| )BP( |$)|TOTAL|OTOPARK|HGS|OGS/, 'KİŞİSEL']
  ];
  function buildCategoryIndex(state) {
    // aynı işyeri için en sık kullanılan kategori (eşitlikte en yenisi)
    const tally = new Map();
    const txs = live(state.tx).filter(t => t.category).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    for (const t of txs) {
      const k = normMerchant(t.merchant); if (!k) continue;
      const m = tally.get(k) || new Map(); m.set(t.category, (m.get(t.category) || 0) + 1 + (t.date || '') / 1e12); tally.set(k, m);
    }
    const idx = new Map();
    for (const [k, m] of tally) idx.set(k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);
    return idx;
  }
  function suggestCategory(idx, merchant) {
    const k = normMerchant(merchant), U = trUpper(merchant);
    if (k && idx.has(k)) return idx.get(k);
    for (const [re, c] of STRONG) if (re.test(U)) return c;
    const first = k.split(' ')[0];
    if (first && first.length >= 4) for (const [key, v] of idx) if (key.split(' ')[0] === first) return v;
    for (const [re, c] of WEAK) if (re.test(U)) return c;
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
    if (c.ins) return { ...base, date: c.date, amount: c.total, inst: c.ins.n, period: c.startPeriod, note: c.desc !== c.merchant ? 'Ekstreden: ' + c.desc : '' };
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

  // ---------- PDF ekstre ayrıştırma ----------
  /** pdf.js metin parçalarını satırlara çevirir. pages: [[{s,x,y,w}]] → [{page,y,cells:[str]}] */
  function itemsToLines(pages) {
    const out = [];
    pages.forEach((items, pi) => {
      const its = items.filter(i => i.s && i.s.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const it of its) { let L = lines.find(l => Math.abs(l.y - it.y) < 2.5); if (!L) { L = { y: it.y, items: [] }; lines.push(L); } L.items.push(it); }
      lines.sort((a, b) => b.y - a.y);
      for (const L of lines) {
        L.items.sort((a, b) => a.x - b.x);
        const cells = []; let cur = '', end = null;
        for (const it of L.items) {
          if (end !== null) { const gap = it.x - end; if (gap > 8) { cells.push(cur.trim()); cur = ''; } else if (gap > 1 && !cur.endsWith(' ')) cur += ' '; }
          cur += it.s; end = it.x + it.w;
        }
        cells.push(cur.trim());
        out.push({ page: pi + 1, y: L.y, cells: cells.map(c => c.replace(/­/g, '').replace(/\s+/g, ' ')).filter(Boolean) });
      }
    });
    return out;
  }
  const AYLAR_UP = AYLAR.map(a => trUpper(a));
  function parseStmtDate(s) {
    s = String(s || '').trim();
    let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    m = s.match(/^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})$/);
    if (m) { const k = AYLAR_UP.indexOf(trUpper(m[2])); if (k >= 0) return m[3] + '-' + String(k + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
    return null;
  }
  const AMT_CELL = /^([+-]?)\s*(\d{1,3}(?:\.\d{3})*,\d{2})\s*([+-]?)(?:\s*TL)?$/;
  const trNum = (s) => parseFloat(String(s).replace(/\./g, '').replace(',', '.'));
  /** "66500.00" (Ziraat) ya da "5.610,90" (Yapı Kredi) */
  const anyNum = (s) => /,\d{2}$/.test(s) ? trNum(s) : parseFloat(String(s).replace(/,/g, ''));
  const INS_RES = [
    /\(?\s*([\d.,]+)\s*TL\s*[İI]şlemin\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*Taksidi\s*\)?/i,   // Ziraat
    /([\d.,]+)\s*TL'?l[iı]k\s*i[şs]lemin\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*taksidi/i       // Yapı Kredi
  ];
  function findIns(text) { for (const re of INS_RES) { const m = text.match(re); if (m) return { total: r2(anyNum(m[1])), k: +m[2], n: +m[3] }; } return null; }
  function cleanStmtDesc(d) {
    return String(d || '')
      .replace(/^\d{2}\/\d{2}\s+/, '')            // Ziraat: asıl işlem günü/ay
      .replace(/^\d{6,}\s+/, '')                  // fatura abone no
      .replace(/^Sonradan Taksit\s+/i, '')
      .replace(/\s+\d{1,2}\.\s*Tak(sit)?\b/gi, ' ')
      .replace(/\s+TR$/, '')
      .replace(/\s+/g, ' ').trim();
  }
  const FEE_RE = /FA[İI]Z|KKDF|BSMV|KART [ÜU]CRET|YILLIK KART|[ÜU]YEL[İI]K [ÜU]CRET|GEC[İI]KME/i;
  const SKIP_RE = /^(ÖNCEKİ|ONCEKI|DEVREDEN|TOPLAM|GENEL TOPLAM)/i;

  /** Ekstre satırlarından banka, kesim tarihi, kartlar ve işlemler. Tanınmazsa rows boş döner. */
  function parseStatement(lines) {
    const all = lines.map(l => l.cells.join(' | ')).join('\n');
    const U = trUpper(all);
    const bank = /WORLDPUAN|YAPI VE KRED[İI]/.test(U) ? 'yapikredi' : /BANKKART|Z[İI]RAAT/.test(U) ? 'ziraat' : /VAKIFBANK|VAKIF KATILIM|T\. ?VAKIFLAR|VAKIFLAR BANKASI|WORLDCARD.*VAKIF/.test(U) ? 'vakif' : null;
    const val = (re) => { for (const l of lines) { const t = l.cells.join(' '); const m = t.match(re); if (m) return m[1]; } return null; };
    const dateRe = '(\\d{1,2}\\.\\d{1,2}\\.\\d{4}|\\d{1,2}\\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\\s+\\d{4})';
    const cut = parseStmtDate(val(new RegExp('(?<!Sonraki(?: Ay)? )Hesap Kesim Tarihi\\s*:?\\s*' + dateRe, 'i')));
    const due = parseStmtDate(val(new RegExp('(?<!Sonraki(?: Ay)? )Son [ÖO]deme Tarihi\\s*:?\\s*' + dateRe, 'i')));
    const debtS = val(/D[öo]nem Borcu(?: TL)?\s*:?\s*([\d.]+,\d{2})/i);
    const nextCut = parseStmtDate(val(new RegExp('Sonraki(?: Ay)? Hesap Kesim Tarihi\\s*:?\\s*' + dateRe, 'i')));
    const rows = []; let card = null, prev = 0, lastRow = null;
    for (const l of lines) {
      const text = l.cells.join(' ');
      const cm = text.match(/Kart (?:Numaras[ıi]|No)\s*:?\s*[\d*#\- ]*?(\d{4})\b(?!.*\d{4}\b)/i);
      if (cm && !parseStmtDate(l.cells[0])) { card = cm[1]; continue; }
      if (/[ÖO]NCEK[İI] (D[ÖO]NEM HESAP [ÖO]ZET[İI] BORCU|AYDAN DEV[İI]R)|DEVREDEN BAK[İI]YE/i.test(text)) {
        const a = l.cells.map(c => c.match(AMT_CELL)).find(Boolean); if (a) prev = r2(prev + trNum(a[2])); continue;
      }
      const date = parseStmtDate(l.cells[0]);
      if (!date) {
        // Yapı Kredi: taksit bilgisi bir alt satırda
        const ins = findIns(text);
        if (ins && lastRow && !lastRow.ins) lastRow.ins = ins;
        continue;
      }
      let descParts = [], amount = null, sign = '', ins = null;
      for (const c of l.cells.slice(1)) {
        const am = c.match(AMT_CELL);
        if (am && amount === null) { amount = trNum(am[2]); sign = am[1] || am[3]; continue; }
        if (amount !== null) continue;
        const i2 = findIns(c); if (i2) { ins = i2; continue; }
        descParts.push(c);
      }
      const desc = descParts.join(' ').trim();
      if (amount === null || !desc || SKIP_RE.test(desc)) continue;
      if (!ins) ins = findIns(desc);
      const row = { date, desc, merchant: cleanStmtDesc(desc), amount: r2(amount), credit: sign === '+' || sign === '-', ins, card, fee: FEE_RE.test(trUpper(desc)), page: l.page, y: l.y };
      // sayfa sonunda tekrar basılan satırı ayıkla
      if (lastRow && lastRow.page !== row.page && lastRow.date === row.date && lastRow.desc === row.desc && lastRow.amount === row.amount && lastRow.card === row.card) continue;
      if (row.amount === 0) { lastRow = row; continue; }
      rows.push(row); lastRow = row;
    }
    const debit = r2(rows.filter(r => !r.credit).reduce((a, r) => a + r.amount, 0));
    const credit = r2(rows.filter(r => r.credit).reduce((a, r) => a + r.amount, 0));
    const debt = debtS ? trNum(debtS) : null;
    const check = debt === null ? null : { prev, debit, credit, debt, diff: r2(prev + debit - credit - debt) };
    return { bank, cut, nextCut, due, period: cut ? cut.slice(0, 7) : null, rows, check, cards: [...new Set(rows.map(r => r.card).filter(Boolean))] };
  }
  /** Bu cihazdaki ilk kartlardan banka adına uyan hesabı bul */
  function accountForBank(settings, bank) {
    const key = { ziraat: /Z[İI]RAAT/, yapikredi: /YAPI|YKB|WORLD/, vakif: /VAKIF/ }[bank];
    if (!key) return null;
    const c = (settings.cards || []).find(c => c.id === bank) || (settings.cards || []).find(c => key.test(trUpper(c.name)));
    return c ? c.id : null;
  }
  /** Ayrıştırılmış ekstreyi içe aktarma adaylarına çevir (taksit planı eşleştirme + düzeltme önerisi dahil). */
  function statementToCandidates(st, account, state) {
    const idx = buildCategoryIndex(state);
    const existing = live(state.tx).filter(t => !account || t.account === account);
    const used = new Set();
    const instRule = st.bank === 'ziraat' ? 'floorFirst' : undefined;
    const out = [];
    for (const r of st.rows) {
      const c = { stPeriod: st.period, date: r.date, desc: r.desc, merchant: r.merchant, amount: r.amount, account, card: r.card, credit: r.credit, ins: null, status: 'new', include: !r.credit };
      c.category = r.fee ? 'BANKA MASRAF' : suggestCategory(idx, r.merchant);
      if (r.ins && r.ins.n > 1 && !r.credit) {
        c.ins = { k: r.ins.k, n: r.ins.n }; c.instRule = instRule;
        c.startPeriod = addMonths(st.period, -(r.ins.k - 1));
        c.total = r.ins.total || r2(r.amount * r.ins.n);
        const score = (t) => {
          if ((t.inst | 0) !== r.ins.n || used.has(t.id)) return -1;
          const amtOk = Math.abs(t.amount / t.inst - r.amount) < 1.5 || Math.abs(t.amount - c.total) < 2;
          if (!amtOk) return -1;
          const d = Math.abs(monthDiff(t.period, c.startPeriod));
          const nameOk = normMerchant(t.merchant).split(' ')[0].slice(0, 4) === normMerchant(c.merchant).split(' ')[0].slice(0, 4);
          return (d === 0 ? 4 : d <= 2 ? 2 : 0) + (nameOk ? 2 : 0);
        };
        let best = null, bs = 0;
        for (const t of existing) { const sc = score(t); if (sc > bs) { bs = sc; best = t; } }
        if (best && bs >= 3) {
          used.add(best.id); c.matchId = best.id; c.category = best.category || c.category;
          const mine = schedule({ ...best, instRule: best.instRule || instRule }).find(x => x.k === r.ins.k);
          const same = best.period === c.startPeriod && Math.abs(best.amount - c.total) < 0.005 && (best.instRule || null) === (instRule || null) && mine && Math.abs(mine.amount - r.amount) < 0.005;
          const tfLower = best.trackFrom && st.period < best.trackFrom;
          if (same && !tfLower) { c.status = 'known-plan'; c.include = false; }
          else if (same) { c.status = 'known-plan'; c.include = true; c.trackOnly = true; }
          else { c.status = 'plan-fix'; c.include = true; c.fixFrom = { period: best.period, amount: best.amount, perAmount: mine ? mine.amount : null }; }
        }
      } else if (!r.credit) {
        c.period = st.period;
        const nm = normMerchant(c.merchant);
        const near = existing.filter(t => (t.inst | 0) <= 1 && t.date === c.date && Math.abs(t.amount - c.amount) < 0.01 && !used.has(t.id));
        const dup = near.find(t => normMerchant(t.merchant).split(' ')[0] === nm.split(' ')[0] || t.src === 'import');
        if (dup) { used.add(dup.id); c.status = 'duplicate'; c.include = false; c.matchId = dup.id; }
        else if (near.length) { used.add(near[0].id); c.status = 'maybe-duplicate'; c.include = false; c.matchId = near[0].id; }
      }
      if (c.credit) { c.status = 'credit'; c.include = false; }
      out.push(c);
    }
    // ekstrede karşılığı olmayan mevcut kayıtlar (bu kart, bu dönem)
    const verified = st.check && Math.abs(st.check.diff) < 0.01;
    if (st.period) {
      for (const t of existing) {
        if (used.has(t.id) || t.src === 'excel-total') continue;
        if ((t.inst | 0) > 1) {
          if (t.trackFrom && st.period < t.trackFrom) continue;
          const s = schedule(t).find(x => x.period === st.period);
          if (s) out.push({ status: 'plan-missing', matchId: t.id, date: t.date, merchant: t.merchant, desc: t.merchant, amount: s.amount, ins: { k: s.k, n: s.n }, total: t.amount, account, category: t.category, include: !!verified });
        } else if (t.period === st.period) {
          out.push({ status: 'tx-missing', matchId: t.id, date: t.date, merchant: t.merchant, desc: t.merchant, amount: t.amount, account, category: t.category, include: false });
        }
      }
    }
    return out;
  }
  /** Adayları uygula: yeni kayıt ekle, mevcut planı düzelt; ekstre dönemindeki detaysız Excel toplamını ekstre kadar azalt. */
  function applyCandidates(state, cands, now, opts) {
    let added = 0, fixed = 0, reduced = 0;
    let removed = 0;
    for (const c of cands) {
      if (!c.include) continue;
      if (c.status === 'plan-missing' || c.status === 'tx-missing') {
        const t = state.tx.find(x => x.id === c.matchId); if (t) { t.deleted = true; t.updatedAt = now; removed++; } continue;
      }
      if (c.status === 'known-plan' && !c.trackOnly) continue;   // zaten doğru
      // 'duplicate' / 'maybe-duplicate' işaretlendiyse kullanıcı yine de eklemek istiyor → yeni kayıt
      if ((c.status === 'plan-fix' || c.trackOnly) && c.matchId) {
        const t = state.tx.find(x => x.id === c.matchId);
        if (t) {
          if (!c.trackOnly) { t.period = c.startPeriod; t.amount = c.total; if (c.instRule) t.instRule = c.instRule; else delete t.instRule; }
          if (c.account) t.account = c.account; if (c.card) t.card = c.card;
          if (t.trackFrom && c.stPeriod && c.stPeriod < t.trackFrom) t.trackFrom = c.stPeriod > t.period ? c.stPeriod : undefined;
          if (!t.trackFrom) delete t.trackFrom;
          t.updatedAt = now; fixed++; continue;
        }
      }
      const t = candidateToTx(c, now);
      if (c.card) t.card = c.card;
      if (c.ins && c.instRule) t.instRule = c.instRule;
      // ekstrede k. taksit görünüyorsa önceki taksitler eski ekstrelerdeydi: bu ekstreden itibaren say
      if (c.ins && c.ins.k > 1 && c.stPeriod) t.trackFrom = c.stPeriod;
      t.category = c.category || '';
      state.tx.push(t); added++;
    }
    if (opts && opts.period) {
      const debit = cands.filter(c => !c.credit && !/missing|credit/.test(c.status)).reduce((a, c) => a + c.amount, 0);
      const tot = live(state.tx).find(t => t.src === 'excel-total' && t.period === opts.period);
      if (tot && debit > 0) { const nv = r2(Math.max(0, tot.amount - debit)); reduced = r2(tot.amount - nv); tot.amount = nv; if (!nv) tot.deleted = true; tot.updatedAt = now; }
    }
    return { added, fixed, reduced, removed };
  }

  return {
    AYLAR, DEFAULT_CATEGORIES, uid, r2, trUpper, emptyState, addMonths, periodLabel, periodShort, todayISO, periodFor, currentPeriod,
    live, schedule, installmentsIn, planStatus, summary, yearTable, installmentLoad, debtStatus,
    merge, fingerprint, compact, normMerchant, buildCategoryIndex, suggestCategory,
    parseAmount, parseDate, detectInstallment, cleanMerchant, statementCandidates, candidateToTx, guessColumns, monthDiff,
    itemsToLines, parseStmtDate, parseStatement, accountForBank, statementToCandidates, applyCandidates, cleanStmtDesc
  };
});
