/* Tien ich: tham chieu o, ngay Excel, dinh dang so, doc du lieu nhap */
(function (g) {
  'use strict';
  const CN = (g.CN = g.CN || {});
  const U = (CN.util = {});

  U.colToNum = (s) => { let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64); return n; };
  U.numToCol = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  U.parseRef = (ref) => { const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref); return m ? { c: U.colToNum(m[1]), r: +m[2] } : null; };
  U.ref = (c, r) => U.numToCol(c) + r;
  U.parseRange = (s) => {
    const p = s.split(':'); const a = U.parseRef(p[0]); const b = U.parseRef(p[1] || p[0]);
    return { c1: Math.min(a.c, b.c), r1: Math.min(a.r, b.r), c2: Math.max(a.c, b.c), r2: Math.max(a.r, b.r) };
  };
  U.rangeStr = (g2) => (g2.c1 === g2.c2 && g2.r1 === g2.r2) ? U.ref(g2.c1, g2.r1) : U.ref(g2.c1, g2.r1) + ':' + U.ref(g2.c2, g2.r2);

  // ---- ngay (so serial kieu Excel) ----
  const EPOCH = Date.UTC(1899, 11, 30);
  U.serialToDate = (n) => new Date(EPOCH + Math.round(n * 86400000));
  U.dateToSerial = (d) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - EPOCH) / 86400000);
  U.todaySerial = () => U.dateToSerial(new Date());
  const p2 = (n) => (n < 10 ? '0' : '') + n;
  U.fmtDate = (n) => { const d = U.serialToDate(n); return p2(d.getUTCDate()) + '/' + p2(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear(); };
  U.monthOf = (n) => U.serialToDate(n).getUTCMonth() + 1;
  U.isDateNf = (nf) => !!nf && /(^|[^a-z])(d{1,2}|m{1,2}|y{2,4})[\/\-.](d{1,2}|m{1,2}|y{2,4})/i.test(nf);

  // ---- dinh dang so ----
  U.group = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  U.fmtNumber = (v, nf) => {
    if (typeof v !== 'number' || !isFinite(v)) return String(v);
    if (!nf || nf === 'General') {
      const r = Math.round(v * 1e9) / 1e9;
      return String(r);
    }
    if (U.isDateNf(nf)) return U.fmtDate(v);
    if (nf.indexOf('%') >= 0) {                                   // vd 0% / 0.0%: hien so x100 kem dau %
      const pm = /0(?:\.(0+))?/.exec(nf); const pd = pm && pm[1] ? pm[1].length : 0;
      const ps = (Math.abs(v) * 100).toFixed(pd);
      return (v < 0 && Number(ps) !== 0 ? '-' : '') + ps + '%';
    }
    const m = /0(?:\.(0+))?/.exec(nf);
    const dec = m && m[1] ? m[1].length : 0;
    let s = Math.abs(v).toFixed(dec);
    if (nf.indexOf(',') >= 0) { const parts = s.split('.'); parts[0] = U.group(parts[0]); s = parts.join('.'); }
    return (v < 0 && Number(s.replace(/,/g, '')) !== 0 ? '-' : '') + s;
  };
  // so tien kieu Viet (dau cham ngan cach) dung trong ghi chu
  U.vnMoney = (n) => U.group(String(Math.round(n))).replace(/,/g, '.');

  // ---- doc du lieu admin nhap ----
  // cur: {numeric:boolean, date:boolean} cho biet o dang chua kieu gi
  U.parseInput = (text, cur) => {
    const t = String(text == null ? '' : text).trim();
    if (t === '') return { v: null };
    if (t[0] === '=') return { f: t };
    cur = cur || {};
    if (cur.date) {
      const m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(t);
      if (m) {
        let y = +m[3]; if (y < 100) y += 2000;
        const d = new Date(y, +m[2] - 1, +m[1]);
        if (d.getFullYear() === y && d.getMonth() === +m[2] - 1 && d.getDate() === +m[1]) return { v: U.dateToSerial(d) };
      }
    }
    if (cur.numeric || cur.date) {
      let s = t.replace(/\s/g, '');
      if (cur.pct) {                                               // o dinh dang %: '20%' / '20' -> 0.2 ; '0.2' -> 0.2
        const pm = /^(-?\d*\.?\d+)%?$/.exec(s.replace(/,/g, '.'));
        if (pm) { const n = parseFloat(pm[1]); return { v: /%$/.test(s) || Math.abs(n) > 1 ? n / 100 : n }; }
      }
      if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');   // 1.234.567
      s = s.replace(/,/g, '');
      if (/^-?\d*\.?\d+$/.test(s)) return { v: parseFloat(s) };
    }
    return { v: t };
  };

  U.isHttpUrl = (s) => /^https?:\/\//i.test(String(s || ''));
  U.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
})(globalThis);
