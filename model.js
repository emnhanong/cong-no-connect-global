/* Mo hinh du lieu: Sheet (o, cong thuc, chen/xoa dong) + nghiep vu danh dau da thanh toan */
(function (g) {
  'use strict';
  const CN = (g.CN = g.CN || {});
  const U = CN.util, F = CN.formula;
  const M = (CN.model = {});

  const canon = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((a, x) => ((a[x] = v[x]), a), {}) : v));

  class Sheet {
    constructor(data) {
      this.d = data;
      if (!this.d.styles) this.d.styles = [];
      this._sidx = null;
      this.recalc();
    }
    get id() { return this.d.id; }
    get name() { return this.d.name; }
    cell(ref) { return this.d.cells[ref] || null; }
    value(ref) { const x = this.d.cells[ref]; return x && x.v !== undefined ? x.v : null; }
    num(ref) { const v = this.value(ref); return typeof v === 'number' ? v : 0; }
    str(ref) { const v = this.value(ref); return v === null || v === undefined ? '' : String(v); }
    styleObj(ref) { const x = this.d.cells[ref]; return x && x.s !== undefined ? this.d.styles[x.s] : null; }
    styleId(obj) {
      if (!this._sidx) { this._sidx = new Map(); this.d.styles.forEach((s, i) => this._sidx.set(canon(s), i)); }
      const k = canon(obj);
      if (!this._sidx.has(k)) { this._sidx.set(k, this.d.styles.length); this.d.styles.push(JSON.parse(k)); }
      return this._sidx.get(k);
    }
    ensure(ref) { return this.d.cells[ref] || (this.d.cells[ref] = {}); }
    cleanup(ref) { const x = this.d.cells[ref]; if (x && x.v === undefined && x.f === undefined && x.s === undefined && x.l === undefined) delete this.d.cells[ref]; }

    // gan gia tri / cong thuc tu chuoi admin nhap
    setInput(ref, text) {
      const cell = this.ensure(ref);
      const st = this.styleObj(ref);
      const nf = st && st.nf;
      const cur = { numeric: typeof cell.v === 'number' || (!!nf && !U.isDateNf(nf)), date: U.isDateNf(nf), pct: !!nf && nf.indexOf('%') >= 0 };
      const p = U.parseInput(text, cur);
      if (p.f !== undefined) {
        const err = F.check(p.f);
        if (err) { this.cleanup(ref); throw new Error('Cong thuc loi: ' + err); }
        cell.f = p.f; delete cell.v;
      } else {
        delete cell.f;
        if (p.v === null) delete cell.v; else cell.v = p.v;
      }
      this.cleanup(ref);
      this.recalc();
    }
    setValue(ref, v) { const c = this.ensure(ref); delete c.f; if (v === null || v === undefined || v === '') delete c.v; else c.v = v; this.cleanup(ref); }
    setStyleId(ref, sid) { const c = this.ensure(ref); if (sid === undefined || sid === null) delete c.s; else c.s = sid; this.cleanup(ref); }

    recalc() {
      const cells = this.d.cells; const cache = new Map(); const stack = new Set();
      const get = (c, r) => {
        const ref = U.ref(c, r); const cell = cells[ref];
        if (!cell) return null;
        if (cell.f === undefined) return cell.v === undefined ? null : cell.v;
        if (cache.has(ref)) return cache.get(ref);
        if (stack.has(ref)) return new F.FErr('#CYCLE!');
        stack.add(ref);
        const v = F.evaluate(cell.f, { get });
        stack.delete(ref); cache.set(ref, v);
        return v;
      };
      for (const ref of Object.keys(cells)) {
        const cell = cells[ref];
        if (cell.f === undefined) continue;
        const p = U.parseRef(ref); const v = get(p.c, p.r);
        cell.v = v instanceof F.FErr ? v.code : v;
      }
    }

    rowRefs(r) { const out = []; for (const ref of Object.keys(this.d.cells)) { if (U.parseRef(ref).r === r) out.push(ref); } return out; }

    // Chen n dong tai dong `at`. o.cloneFrom: dong (truoc khi chen) de sao chep dinh dang + cong thuc
    insertRow(at, o) {
      o = o || {}; const n = o.n || 1; const d = this.d;
      const cells = {};
      for (const ref of Object.keys(d.cells)) {
        const cell = d.cells[ref]; const p = U.parseRef(ref);
        if (cell.f !== undefined) cell.f = F.insertRows(cell.f, { at, n, extendEnd: o.extendEnd, extendStart: o.extendStart });
        cells[U.ref(p.c, p.r >= at ? p.r + n : p.r)] = cell;
      }
      d.cells = cells;
      const h = o.cloneFrom ? d.rows[o.cloneFrom - 1] : 20;
      d.rows.splice(at - 1, 0, ...new Array(n).fill(h));
      d.merges = d.merges.map((m) => { const q = U.parseRange(m); if (q.r1 >= at) { q.r1 += n; q.r2 += n; } else if (q.r2 >= at) q.r2 += n; return U.rangeStr(q); });
      d.maxRow += n;
      if (d.freeze && d.freeze[0] >= at) d.freeze[0] += n;
      if (o.cloneFrom) {
        const src = o.cloneFrom >= at ? o.cloneFrom + n : o.cloneFrom;
        for (const ref of Object.keys(d.cells)) {
          const p = U.parseRef(ref); if (p.r !== src) continue;
          const cell = d.cells[ref];
          for (let i = 0; i < n; i++) {
            const nr = at + i; const nc = {};
            if (cell.s !== undefined) nc.s = cell.s;
            if (cell.f !== undefined) nc.f = F.translateRow(cell.f, src, nr);
            d.cells[U.ref(p.c, nr)] = nc;
          }
        }
      }
      this.recalc();
    }

    deleteRow(at, n) {
      n = n || 1; const d = this.d; const end = at + n - 1;
      const cells = {};
      for (const ref of Object.keys(d.cells)) {
        const cell = d.cells[ref]; const p = U.parseRef(ref);
        if (p.r >= at && p.r <= end) continue;
        if (cell.f !== undefined) cell.f = F.deleteRows(cell.f, { at, n });
        cells[U.ref(p.c, p.r > end ? p.r - n : p.r)] = cell;
      }
      d.cells = cells;
      d.rows.splice(at - 1, n);
      const ms = [];
      for (const m of d.merges) {
        const q = U.parseRange(m);
        const r1 = q.r1 < at ? q.r1 : q.r1 > end ? q.r1 - n : at;
        const r2 = q.r2 < at ? q.r2 : q.r2 > end ? q.r2 - n : at - 1;
        if (r1 <= r2) ms.push(U.rangeStr({ c1: q.c1, c2: q.c2, r1, r2 }));
      }
      d.merges = ms; d.maxRow -= n;
      if (d.freeze && d.freeze[0] > at) d.freeze[0] = Math.max(0, d.freeze[0] - Math.min(n, d.freeze[0] - at + 1));
      this.recalc();
    }

    copyRowStyle(fromRow, toRow) {
      for (let c = 1; c <= this.d.maxCol; c++) {
        const s = this.d.cells[U.ref(c, fromRow)]; const sid = s && s.s;
        this.setStyleId(U.ref(c, toRow), sid);
      }
    }
    toJSON() { return this.d; }
  }
  M.Sheet = Sheet;

  // ---------------------------------------------------------------- Book
  class Book {
    constructor() { this.sheets = {}; }
    static fromSeed(seed) {
      const b = new Book();
      for (const id of Object.keys(seed.sheets)) {
        const d = JSON.parse(JSON.stringify(seed.sheets[id]));
        if (!d.styles) d.styles = JSON.parse(JSON.stringify(seed.styles || []));   // file seed dung chung styles; ban sao luu moi sheet tu mang styles
        b.sheets[id] = new Sheet(d);
      }
      return b;
    }
    // ban sao luu: moi sheet mang theo styles rieng -> nhap lai duoc bang fromSeed
    toBackup() { const s = { version: 1, exportedAt: new Date().toISOString(), source: 'web-backup', sheets: {} }; for (const id of Object.keys(this.sheets)) s.sheets[id] = this.sheets[id].d; return s; }
    static fromData(map) { const b = new Book(); for (const id of Object.keys(map)) b.sheets[id] = new Sheet(map[id]); return b; }
    snapshot(ids) { const o = {}; for (const id of ids) o[id] = JSON.stringify(this.sheets[id].d); return o; }
    restore(snap) { for (const id of Object.keys(snap)) this.sheets[id] = new Sheet(JSON.parse(snap[id])); }
  }
  M.Book = Book;

  // ---------------------------------------------------------------- nghiep vu
  const OPS = (M.ops = {});
  const PAID = '✅ Đã TT', UNPAID = '⏳ Chưa TT';
  OPS.PAID = PAID; OPS.UNPAID = UNPAID;
  const isDataRow = (sh, r) => typeof sh.value('A' + r) === 'number' && sh.str('B' + r) !== '';
  const isStt = (v) => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 5000;

  // dong gan nhat co trang thai `status` (cot K) de lay mau
  function templateRow(sh, row, status) {
    let best = null, bd = 1e9;
    for (let r = 1; r <= sh.d.maxRow; r++) {
      if (r === row || !isDataRow(sh, r) || sh.str('K' + r) !== status) continue;
      const dd = Math.abs(r - row); if (dd < bd) { bd = dd; best = r; }
    }
    return best;
  }
  // to lai dong theo trang thai (K) giong cach lam tren Excel: copy style tu dong mau
  OPS.restyleByStatus = (sh, row) => {
    const status = sh.str('K' + row);
    if (status !== PAID && status !== UNPAID) return false;
    const t = templateRow(sh, row, status);
    if (!t) return false;
    sh.copyRowStyle(t, row);
    return true;
  };

  // Tim tieu de ky (dong bat dau bang ▌) phia tren dong `row` -> {ky:1|2, thang:11, nam:2026}
  OPS.periodOf = (sh, row) => {
    for (let r = row; r >= 1; r--) {
      const t = sh.str('A' + r);
      if (t.indexOf('▌') >= 0) {
        const k = /K[ỲY]\s*(\d)/i.exec(t); const m = /\/\s*(\d{1,2})\s*\/\s*(\d{4})/.exec(t);
        return { ky: k ? +k[1] : null, thang: m ? +m[1] : null, nam: m ? +m[2] : null };
      }
    }
    return { ky: null, thang: null, nam: null };
  };

  // Danh so lai STT cac dong lien sau dong vua chen/xoa
  OPS.shiftStt = (sh, fromRow, expected, delta) => {
    let exp = expected;
    for (let r = fromRow; r <= sh.d.maxRow; r++) {
      const v = sh.value('A' + r);
      if (typeof v !== 'number' || v !== exp || sh.str('B' + r) === '') break;
      sh.setValue('A' + r, v + delta); exp++;
    }
  };
  // chen dong phia duoi / phia tren dong `row` (sao chep dinh dang tu dong do)
  OPS.insertRowBelow = (sh, row) => {
    const stt = sh.value('A' + row);
    sh.insertRow(row + 1, { cloneFrom: row, extendEnd: true });
    if (isStt(stt)) { sh.setValue('A' + (row + 1), stt + 1); OPS.shiftStt(sh, row + 2, stt + 1, 1); }
    return row + 1;
  };
  OPS.insertRowAbove = (sh, row) => {
    const stt = sh.value('A' + row);
    sh.insertRow(row, { cloneFrom: row, extendStart: true });
    if (isStt(stt)) { sh.setValue('A' + row, stt); OPS.shiftStt(sh, row + 1, stt, 1); }
    return row;
  };
  OPS.deleteRow = (sh, row) => {
    const stt = sh.value('A' + row);
    sh.deleteRow(row);
    if (isStt(stt)) OPS.shiftStt(sh, row, stt + 1, -1);
  };

  const lastHistoryRow = (sh) => { let last = 3; for (let r = 4; r <= sh.d.maxRow; r++) { if (typeof sh.value('A' + r) === 'number') last = r; else if (r > 4 && last < r - 1) break; } return last; };

  // ===== LICH SU THANH TOAN: bo cuc Quy -> Thang, tach Thu (AR) / Chi (AP), tom tat dau tab =====
  // Dung lai TOAN BO tab tu danh sach giao dich (giong het tools/lich_su_layout.py ben Excel).
  // Mau dinh dang (style) lay tu chinh sheet (moi loai dong lay 1 dong mau) nen khong phai khai bao lai o day.
  const LS_NOTE_CPL = 70, LS_COLS = 10, LS_LINE_PX = 20;
  const lsIsGrouped = (ls) => { for (let r = 1; r <= Math.min(ls.d.maxRow, 40); r++) { const v = ls.value('A' + r); if (typeof v === 'string' && v.indexOf('▌ B.') === 0) return true; } return false; };
  // doc danh sach giao dich (dong co A = ngay, B = AR/AP)
  OPS.lichSuRows = (ls) => {
    const out = [];
    for (let r = 1; r <= ls.d.maxRow; r++) {
      const a = ls.value('A' + r), t = ls.str('B' + r);
      if (typeof a !== 'number' || (t !== 'AR' && t !== 'AP')) continue;
      out.push({ date: a, type: t, partner: ls.value('C' + r), ky: ls.value('D' + r), vnd: ls.value('E' + r), usd: ls.value('F' + r), method: ls.value('G' + r), bank: ls.value('H' + r), doc: ls.value('I' + r), note: ls.value('J' + r) });
    }
    return out;
  };
  // lay mau dinh dang theo loai dong
  const lsHarvest = (ls) => {
    const T = {}; let sec = '';
    for (let r = 1; r <= ls.d.maxRow; r++) {
      const A = ls.value('A' + r), s = typeof A === 'string' ? A : '';
      let k = null;
      if (r === 1) k = 'title'; else if (r === 2) k = 'sub';
      else if (s.indexOf('▌') === 0) { k = 'sec'; sec = s.indexOf('A.') >= 0 ? 'A' : 'B'; }
      else if (sec === 'A') {
        if (s === 'Kỳ tổng kết') k = 'sumhdr'; else if (s.indexOf('CẢ NĂM') === 0) k = 'sumyear'; else if (s.indexOf('QUÝ ') === 0) k = 'sumq';
        else if (s.indexOf('Tháng ') === 0) k = 'summ'; else if (!s && !ls.value('B' + r)) k = 'gapA';
      } else if (sec === 'B') {
        if (s.indexOf('QUÝ ') === 0) k = 'qband'; else if (s.indexOf('THÁNG ') === 0) k = 'mband'; else if (s === 'Ngày TT') k = 'head';
        else if (s.indexOf('▸ THU') === 0) k = 'arsub'; else if (s.indexOf('▸ TRẢ') === 0) k = 'apsub';
        else if (s.indexOf('Cộng THU') === 0) k = 'artot'; else if (s.indexOf('Cộng CHI') === 0) k = 'aptot'; else if (s.indexOf('THU RÒNG') === 0) k = 'net';
        else if (typeof A === 'number') k = ls.str('B' + r) === 'AR' ? 'ar' : 'ap';
        else if (!s && !ls.value('B' + r)) k = 'gap';
      }
      if (!k || T[k]) continue;
      T[k] = { h: ls.d.rows[r - 1], s: [] };
      for (let c = 1; c <= LS_COLS; c++) { const x = ls.d.cells[U.ref(c, r)]; T[k].s.push(x && x.s !== undefined ? x.s : undefined); }
    }
    return T;
  };
  // rows: danh sach giao dich {date,type,partner,ky,vnd,usd,method,bank,doc,note}. Tra ve Map(giao dich -> so dong)
  OPS.rebuildLichSu = (ls, rows, updatedStr) => {
    const T = lsHarvest(ls);
    for (const k of ['title', 'sub', 'sec', 'sumhdr', 'sumyear', 'sumq', 'summ', 'gapA', 'qband', 'mband', 'head', 'arsub', 'apsub', 'ar', 'ap', 'artot', 'aptot', 'net', 'gap']) if (!T[k]) throw new Error('LICH SU thieu dong mau "' + k + '"');
    const a1 = ls.value('A1'); let a2 = ls.str('A2');
    if (updatedStr) a2 = a2.replace(/Cập nhật:\s*\d{2}\/\d{2}\/\d{4}/, 'Cập nhật: ' + updatedStr);

    const ymOf = (n) => { const d = U.serialToDate(n); return d.getUTCFullYear() * 100 + d.getUTCMonth() + 1; };
    const months = new Map();
    rows.forEach((x, i) => { const key = ymOf(x.date); if (!months.has(key)) months.set(key, { AR: [], AP: [] }); months.get(key)[x.type].push({ x, i }); });
    for (const g of months.values()) for (const t of ['AR', 'AP']) g[t].sort((p, q) => (q.x.date - p.x.date) || (p.i - q.i));
    const mkeys = [...months.keys()].sort((a, b) => b - a);
    const qOf = (k) => Math.floor(k / 100) * 10 + Math.floor(((k % 100) - 1) / 3) + 1;      // 20264 = quy 4/2026
    const quarters = []; for (const k of mkeys) if (quarters.indexOf(qOf(k)) < 0) quarters.push(qOf(k));
    const years = []; for (const k of mkeys) { const y = Math.floor(k / 100); if (years.indexOf(y) < 0) years.push(y); }
    const monthsOfQ = (q) => mkeys.filter((k) => qOf(k) === q);
    const span = (ks) => { const ms = ks.map((k) => k % 100).sort((a, b) => a - b); return ms.length === 1 ? 'T' + ms[0] : 'T' + ms[0] + '–T' + ms[ms.length - 1]; };

    // ---- vi tri dong (giong lich_su_layout.py)
    let r = 3; const pos = { secA: r++, sumhdr: r++ };
    const sumrows = []; const sumpos = {};
    for (const y of years) {
      sumrows.push(['year', y]);
      for (const q of quarters.filter((q) => Math.floor(q / 10) === y)) { sumrows.push(['quarter', q]); for (const k of monthsOfQ(q)) sumrows.push(['month', k]); }
    }
    for (const [kind, key] of sumrows) sumpos[kind + key] = r++;
    pos.gapA = r++; pos.secB = r++;
    const det = {};
    for (const q of quarters) {
      det['q' + q] = r++;
      for (const k of monthsOfQ(q)) {
        const g = months.get(k), m = {};
        m.band = r++; m.head = r++; m.ar_sub = r++; m.ar_first = r; r += g.AR.length; m.ar_last = r - 1; m.ar_tot = r++;
        m.ap_sub = r++; m.ap_first = r; r += g.AP.length; m.ap_last = r - 1; m.ap_tot = r++; m.net = r++; m.gap = r++;
        det['m' + k] = m;
      }
    }
    const maxRow = r - 1;

    // ---- ghi o
    const cells = {}, heights = new Array(maxRow).fill(LS_LINE_PX), merges = []; const placed = new Map();
    const begin = (row, kind, h) => {
      for (let c = 1; c <= LS_COLS; c++) { const sid = T[kind].s[c - 1]; cells[U.ref(c, row)] = sid === undefined ? {} : { s: sid }; }
      heights[row - 1] = h === undefined ? T[kind].h : h;
    };
    const val = (row, c, v) => { if (v === null || v === undefined || v === '') return; cells[U.ref(c, row)].v = v; };
    const fml = (row, c, f) => { cells[U.ref(c, row)].f = f; };
    const mg = (row, c1, c2) => merges.push(U.ref(c1, row) + ':' + U.ref(c2, row));
    const textF = (col, row) => '=IF(' + col + row + '>0,"▲ Thu nhiều hơn chi",IF(' + col + row + '<0,"▼ Chi nhiều hơn thu","= Cân bằng"))';
    const cnt = (m) => '=COUNTIF(A' + m.ar_sub + ':A' + m.ar_last + ',">0")+COUNTIF(A' + m.ap_sub + ':A' + m.ap_last + ',">0")';

    begin(1, 'title'); val(1, 1, a1); mg(1, 1, LS_COLS);
    begin(2, 'sub'); val(2, 1, a2); mg(2, 1, LS_COLS);
    begin(pos.secA, 'sec'); val(pos.secA, 1, '▌ A.  TÓM TẮT THU – CHI THEO THÁNG, QUÝ, NĂM  (VNĐ, theo ngày thanh toán)'); mg(pos.secA, 1, LS_COLS);
    begin(pos.sumhdr, 'sumhdr'); mg(pos.sumhdr, 1, 4); mg(pos.sumhdr, 9, 10);
    [[1, 'Kỳ tổng kết'], [5, 'THU từ khách (AR)'], [6, 'CHI cho supplier (AP)'], [7, 'THU RÒNG\n(Thu − Chi)'], [8, 'Số GD'], [9, 'Dòng tiền']].forEach((p) => val(pos.sumhdr, p[0], p[1]));
    for (const [kind, key] of sumrows) {
      const rr = sumpos[kind + key];
      begin(rr, kind === 'month' ? 'summ' : kind === 'quarter' ? 'sumq' : 'sumyear'); mg(rr, 1, 4); mg(rr, 9, 10);
      if (kind === 'month') {
        const m = det['m' + key];
        val(rr, 1, 'Tháng ' + (key % 100) + '/' + Math.floor(key / 100));
        fml(rr, 5, '=E' + m.ar_tot); fml(rr, 6, '=E' + m.ap_tot); fml(rr, 8, cnt(m));
      } else if (kind === 'quarter') {
        const ks = monthsOfQ(key), f = sumpos['month' + ks[0]], l = sumpos['month' + ks[ks.length - 1]];
        val(rr, 1, 'QUÝ ' + (key % 10) + '/' + Math.floor(key / 10) + ' (' + span(ks) + ')');
        [[5, 'E'], [6, 'F'], [8, 'H']].forEach((p) => fml(rr, p[0], '=SUM(' + p[1] + f + ':' + p[1] + l + ')'));
      } else {
        const qs = quarters.filter((q) => Math.floor(q / 10) === key);
        val(rr, 1, 'CẢ NĂM ' + key + ' (' + span(mkeys.filter((k) => Math.floor(k / 100) === key)) + ')');
        [[5, 'E'], [6, 'F'], [8, 'H']].forEach((p) => fml(rr, p[0], '=' + qs.map((q) => p[1] + sumpos['quarter' + q]).join('+')));
      }
      fml(rr, 7, '=E' + rr + '-F' + rr); fml(rr, 9, textF('G', rr));
    }
    begin(pos.gapA, 'gapA');
    begin(pos.secB, 'sec'); val(pos.secB, 1, '▌ B.  CHI TIẾT THEO QUÝ → THÁNG  (mới nhất ở trên · THU và CHI tách riêng)'); mg(pos.secB, 1, LS_COLS);

    for (const q of quarters) {
      const rq = det['q' + q];
      begin(rq, 'qband'); val(rq, 1, 'QUÝ ' + (q % 10) + '/' + Math.floor(q / 10) + '  (' + span(monthsOfQ(q)) + ')'); mg(rq, 1, LS_COLS);
      for (const k of monthsOfQ(q)) {
        const m = det['m' + k], g = months.get(k), ml = (k % 100) + '/' + Math.floor(k / 100);
        begin(m.band, 'mband'); val(m.band, 1, 'THÁNG ' + ml); mg(m.band, 1, LS_COLS);
        begin(m.head, 'head');
        ['Ngày TT', 'Loại', 'Đối tác', 'Kỳ', 'Số tiền (VNĐ)', 'Số tiền (USD)', 'Phương thức', 'Ngân hàng', 'Số CT', 'Ghi chú'].forEach((t, i) => val(m.head, i + 1, t));
        for (const t of ['AR', 'AP']) {
          const sub = t === 'AR' ? m.ar_sub : m.ap_sub, first = t === 'AR' ? m.ar_first : m.ap_first, last = t === 'AR' ? m.ar_last : m.ap_last, tot = t === 'AR' ? m.ar_tot : m.ap_tot;
          begin(sub, t === 'AR' ? 'arsub' : 'apsub'); val(sub, 1, t === 'AR' ? '▸ THU TỪ KHÁCH HÀNG (AR)' : '▸ TRẢ CHO SUPPLIER (AP)'); mg(sub, 1, LS_COLS);
          g[t].forEach((p, off) => {
            const row = first + off, x = p.x; placed.set(x, row);
            const lines = Math.max(1, Math.min(4, Math.ceil([...String(x.note || '')].length / LS_NOTE_CPL)));
            begin(row, t === 'AR' ? 'ar' : 'ap', LS_LINE_PX * lines);
            [x.date, x.type, x.partner, x.ky, x.vnd, x.usd, x.method, x.bank, x.doc, x.note].forEach((v, i) => val(row, i + 1, v));
          });
          begin(tot, t === 'AR' ? 'artot' : 'aptot'); mg(tot, 1, 4); mg(tot, 6, 10);
          val(tot, 1, 'Cộng ' + (t === 'AR' ? 'THU' : 'CHI') + ' tháng ' + ml); fml(tot, 5, '=SUM(E' + sub + ':E' + last + ')');
        }
        begin(m.net, 'net'); mg(m.net, 1, 4); mg(m.net, 6, 10);
        val(m.net, 1, 'THU RÒNG THÁNG ' + ml + '  (Thu − Chi)'); fml(m.net, 5, '=E' + m.ar_tot + '-E' + m.ap_tot); fml(m.net, 6, textF('E', m.net));
        begin(m.gap, 'gap');
      }
    }
    const d = ls.d;
    d.cells = cells; d.rows = heights; d.merges = merges.sort(); d.maxRow = maxRow;
    ls.recalc();
    return placed;
  };

  // Danh dau thanh toan: cap nhat PHAI THU/PHAI TRA + TONG HOP + LICH SU THANH TOAN
  // o = {sheetId:'phai_thu'|'phai_tra', row, date:serial, amount, method, bank, doc, note}
  OPS.markPaid = (book, o) => {
    const sh = book.sheets[o.sheetId], th = book.sheets.tong_hop, ls = book.sheets.lich_su;
    if (!sh || !th || !ls) throw new Error('Thieu du lieu cac tab can thiet');
    const isAR = o.sheetId === 'phai_thu', r = o.row;
    if (!isDataRow(sh, r)) throw new Error('Dong ' + r + ' khong phai dong cong no');
    const partner = sh.str('B' + r);
    const total = sh.num('G' + r), paid0 = sh.num('H' + r), amt = Number(o.amount);
    if (!(amt > 0)) throw new Error('So tien phai lon hon 0');
    if (amt > total - paid0 + 1) throw new Error('So tien lon hon so con lai (' + U.vnMoney(total - paid0) + ')');
    const paid1 = paid0 + amt, full = Math.abs(total - paid1) < 1;
    const per = OPS.periodOf(sh, r);
    const kyLabel = (per.ky ? 'KỲ ' + per.ky : sh.str('D' + r)) + (per.thang ? ' (T' + per.thang + ')' : '');
    const ds = U.fmtDate(o.date);

    // 1) dong cong no
    sh.setValue('H' + r, full ? total : paid1);
    sh.setValue('J' + r, o.date);
    const tag = full ? '✅ Đã TT ' + ds + ' (' + partner + ' ' + (isAR ? 'thanh toán' : 'được thanh toán') + ' đủ ' + U.vnMoney(total) + 'đ)'
      : '💰 TT một phần ' + ds + ': ' + U.vnMoney(amt) + 'đ, còn lại ' + U.vnMoney(total - paid1) + 'đ';
    sh.setValue('L' + r, (sh.str('L' + r) ? sh.str('L' + r) + ' — ' : '') + tag);
    if (full) { sh.setValue('K' + r, PAID); OPS.restyleByStatus(sh, r); }
    sh.recalc();

    // 2) TONG HOP (chi to mau khi da thanh toan du)
    let thRow = null;
    if (full) {
      const eSerial = sh.value('E' + r), usd = sh.num('F' + r);
      const loai = isAR ? 'AR' : 'AP', kyTH = per.ky ? 'KỲ ' + per.ky : sh.str('D' + r);
      const cand = [];
      for (let q = 1; q <= th.d.maxRow; q++) if (th.str('B' + q) === loai && th.str('C' + q) === partner && th.str('D' + q) === kyTH) cand.push(q);
      let hit = cand.filter((q) => th.value('E' + q) === eSerial);
      if (hit.length !== 1) hit = cand.filter((q) => Math.abs(th.num('F' + q) - usd) < 0.01);
      if (hit.length === 1) {
        thRow = hit[0];
        for (const col of ['A', 'C', 'D', 'E', 'F', 'G']) {
          const st = th.styleObj(col + thRow);
          if (st) th.setStyleId(col + thRow, th.styleId(Object.assign({}, st, { bg: '#E2EFDA' })));
        }
      }
    }

    // 3) LICH SU THANH TOAN
    const loai = isAR ? 'AR' : 'AP';
    const note = o.note || (partner + (full ? ' thanh toán đủ ' : ' thanh toán một phần ') + kyLabel);
    let nr;
    if (lsIsGrouped(ls)) {
      // bo cuc Quy -> Thang: them giao dich roi dung lai ca tab (khoi thang moi tu duoc tao neu chua co)
      const rows = OPS.lichSuRows(ls);
      const nrow = { date: o.date, type: loai, partner, ky: kyLabel, vnd: amt, usd: full && sh.num('F' + r) ? sh.num('F' + r) : null, method: o.method || 'Chuyển khoản', bank: o.bank || null, doc: o.doc || null, note };
      rows.push(nrow);
      nr = OPS.rebuildLichSu(ls, rows, U.fmtDate(U.todaySerial())).get(nrow);
    } else {
      // bo cuc cu (danh sach phang theo ngay): chen dung thu tu ngay, to mau theo AR/AP
      const last = lastHistoryRow(ls);
      let at = last + 1;
      for (let q = 4; q <= last; q++) { const dv = ls.value('A' + q); if (typeof dv === 'number' && dv > o.date) { at = q; break; } }
      let tpl = null; for (let q = last; q >= 4; q--) if (ls.str('B' + q) === loai) { tpl = q; break; }
      if (!tpl) tpl = last;
      ls.insertRow(at, { cloneFrom: tpl, extendEnd: at === last + 1 });
      nr = at;
      ls.setValue('A' + nr, o.date); ls.setValue('B' + nr, loai); ls.setValue('C' + nr, partner); ls.setValue('D' + nr, kyLabel);
      ls.setValue('E' + nr, amt);
      if (full && sh.num('F' + r)) ls.setValue('F' + nr, sh.num('F' + r));
      ls.setValue('G' + nr, o.method || 'Chuyển khoản');
      if (o.bank) ls.setValue('H' + nr, o.bank);
      if (o.doc) ls.setValue('I' + nr, o.doc);
      ls.setValue('J' + nr, note);
      const a2 = ls.str('A2');
      if (a2) ls.setValue('A2', a2.replace(/Cập nhật:\s*\d{2}\/\d{2}\/\d{4}/, 'Cập nhật: ' + U.fmtDate(U.todaySerial())));
      ls.recalc();
    }
    return { full, tongHopRow: thRow, lichSuRow: nr, changed: ['lich_su', o.sheetId].concat(full && thRow ? ['tong_hop'] : []) };
  };
})(globalThis);
