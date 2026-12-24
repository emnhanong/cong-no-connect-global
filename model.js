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
    snapshot(ids) { const o = {}; for (const id of ids) o[id] = this.sheets[id] ? JSON.stringify(this.sheets[id].d) : null; return o; }   // null = tab chua co luc chup
    restore(snap) {
      for (const id of Object.keys(snap)) {
        if (snap[id] !== null) this.sheets[id] = new Sheet(JSON.parse(snap[id]));
        else if (this.sheets[id]) { const d = this.sheets[id].d; this.sheets[id] = new Sheet(Object.assign({}, d, { cells: {}, rows: [], merges: [], maxRow: 0 })); }   // tab tao moi bi hoan tac: de trong (Firestore khong xoa duoc tab)
      }
    }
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

  // ===== LICH SU THANH TOAN dang TAB =====
  // Tab tom tat 'lich_su' (ten "LỊCH SỬ THANH TOÁN": Thu - Chi - Rong tung thang) + moi thang 1 tab 'ls_YYYYMM' (ten "LS T12-2026").
  // Giong het tools/lich_su_layout.py ben Excel. Tab thang duoc dung lai tu danh sach giao dich cua thang do; tab tom tat dung lai tu cac tab thang.
  // Mau dinh dang (style) lay tu chinh cac tab lich su (moi loai dong lay 1 dong mau) nen khong phai khai bao lai o day.
  const LS_NOTE_CPL = 70, LS_COLS = 10, LS_LINE_PX = 20, LS_SUM_ROW = 5;
  const LS_RE = /^ls_(\d{4})(\d{2})$/;
  const LS_HEAD = ['Ngày TT', 'Loại', 'Đối tác', 'Kỳ', 'Số tiền (VNĐ)', 'Số tiền (USD)', 'Phương thức', 'Ngân hàng', 'Số CT', 'Ghi chú'];
  OPS.isLsMonthId = (id) => LS_RE.test(id);
  OPS.lsMonthId = (serial) => { const d = U.serialToDate(serial); return 'ls_' + d.getUTCFullYear() + ('0' + (d.getUTCMonth() + 1)).slice(-2); };
  OPS.lsMonthName = (id) => { const m = LS_RE.exec(id); return m ? 'LS T' + (+m[2]) + '-' + m[1] : id; };
  // cac tab thang dang co du lieu, thang moi nhat truoc
  OPS.lsMonthIds = (book) => Object.keys(book.sheets).filter((id) => LS_RE.test(id) && book.sheets[id].d.maxRow > 0).sort().reverse();
  // doc danh sach giao dich (dong co A = ngay, B = AR/AP) tu tat ca tab thang (thang cu truoc, giong thu tu doc cua Excel)
  OPS.lichSuRows = (book) => {
    const out = [];
    for (const id of OPS.lsMonthIds(book).slice().reverse()) {
      const ls = book.sheets[id];
      for (let r = 1; r <= ls.d.maxRow; r++) {
        const a = ls.value('A' + r), t = ls.str('B' + r);
        if (typeof a !== 'number' || (t !== 'AR' && t !== 'AP')) continue;
        out.push({ date: a, type: t, partner: ls.value('C' + r), ky: ls.value('D' + r), vnd: ls.value('E' + r), usd: ls.value('F' + r), method: ls.value('G' + r), bank: ls.value('H' + r), doc: ls.value('I' + r), note: ls.value('J' + r) });
      }
    }
    return out;
  };
  // lay mau dinh dang theo loai dong tu cac tab (tab dau tien co dong do thang). Luu doi tuong style (id style la rieng tung tab)
  const lsHarvest = (sheets) => {
    const T = {};
    for (const ls of sheets) {
      for (let r = 1; r <= ls.d.maxRow; r++) {
        const A = ls.value('A' + r), s = typeof A === 'string' ? A : '';
        let k = null;
        if (r === 1) k = 'title'; else if (r === 2) k = 'sub';
        else if (s.indexOf('▌') === 0) k = 'sec';
        else if (s === 'Tháng') k = 'sumhdr'; else if (s.indexOf('Tháng ') === 0) k = 'summ';
        else if (s === 'Ngày TT') k = 'head';
        else if (s.indexOf('▸ THU') === 0) k = 'arsub'; else if (s.indexOf('▸ TRẢ') === 0) k = 'apsub';
        else if (s.indexOf('Cộng THU') === 0) k = 'artot'; else if (s.indexOf('Cộng CHI') === 0) k = 'aptot';
        else if (typeof A === 'number') k = ls.str('B' + r) === 'AR' ? 'ar' : 'ap';
        else if (!s && A === null && ls.value('B' + r) === null && r > 2) k = 'gapA';        // dong trong ngan cach (Excel to kieu mac dinh)
        if (!k || T[k]) continue;
        T[k] = { h: ls.d.rows[r - 1], o: [] };
        for (let c = 1; c <= LS_COLS; c++) T[k].o.push(ls.styleObj(U.ref(c, r)) || null);
      }
    }
    return T;
  };
  const lsNeed = (T, kinds) => { for (const k of kinds) if (!T[k]) throw new Error('LICH SU thieu dong mau "' + k + '"'); };
  // bo ghi o cho 1 tab: begin(row, kind) to mau theo dong mau; val / fml / mg
  const lsWriter = (sh, T, maxRow) => {
    const cells = {}, heights = new Array(maxRow).fill(LS_LINE_PX), merges = [];
    const ids = {};
    const idsOf = (k) => ids[k] || (ids[k] = T[k].o.map((o) => (o ? sh.styleId(o) : undefined)));
    return {
      cells, heights, merges,
      begin(row, kind, h) { const si = idsOf(kind); for (let c = 1; c <= LS_COLS; c++) cells[U.ref(c, row)] = si[c - 1] === undefined ? {} : { s: si[c - 1] }; heights[row - 1] = h === undefined ? T[kind].h : h; },
      val(row, c, v) { if (v === null || v === undefined || v === '') return; cells[U.ref(c, row)].v = v; },
      fml(row, c, f) { cells[U.ref(c, row)].f = f; },
      mg(row, c1, c2) { merges.push(U.ref(c1, row) + ':' + U.ref(c2, row)); },
      commit(maxR) { const d = sh.d; d.cells = cells; d.rows = heights; d.merges = merges.sort(); d.maxRow = maxR; sh.recalc(); }
    };
  };
  const lsTextF = (col, row) => '=IF(' + col + row + '>0,"▲ Thu nhiều hơn chi",IF(' + col + row + '<0,"▼ Chi nhiều hơn thu","= Cân bằng"))';
  const lsSumHeader = (w, row) => {
    w.begin(row, 'sumhdr'); w.mg(row, 1, 4); w.mg(row, 9, 10);
    [[1, 'Tháng'], [5, 'THU từ khách (AR)'], [6, 'CHI cho supplier (AP)'], [7, 'THU RÒNG\n(Thu − Chi)'], [8, 'Số GD'], [9, 'Dòng tiền']].forEach((p) => w.val(row, p[0], p[1]));
  };
  // e / f / h: so (gia tri) hoac chuoi bat dau bang '=' (cong thuc)
  const lsSumRow = (w, row, label, e, f, h) => {
    w.begin(row, 'summ'); w.mg(row, 1, 4); w.mg(row, 9, 10); w.val(row, 1, label);
    [[5, e], [6, f], [8, h]].forEach((p) => { if (typeof p[1] === 'string') w.fml(row, p[0], p[1]); else w.val(row, p[0], p[1]); });
    w.fml(row, 7, '=E' + row + '-F' + row); w.fml(row, 9, lsTextF('G', row));
  };
  const lsSubMonth = (u) => '  Cập nhật: ' + u + '   •   Tính theo NGÀY THANH TOÁN (tiền thực thu/chi), ngày mới nhất ở trên   •   AR: Thu tiền từ khách hàng (nền xanh dương)   •   AP: Thanh toán cho supplier (nền cam)   •   Đã đối chiếu đầy đủ với PHẢI THU/PHẢI TRẢ';
  const lsSubSummary = (u) => '  Cập nhật: ' + u + '   •   Tính theo NGÀY THANH TOÁN (tiền thực thu/chi)   •   Mỗi tháng một tab «LS T…» ngay bên cạnh, tháng mới nhất ở trước   •   Đã đối chiếu đầy đủ với PHẢI THU/PHẢI TRẢ';

  // Dung lai 1 tab thang (id 'ls_YYYYMM') tu danh sach giao dich CUA THANG DO. Tab chua co thi tao moi (mau lay tu tab thang gan nhat).
  // Tra ve Map(giao dich -> so dong). updatedStr: 'dd/mm/yyyy'
  OPS.rebuildLsMonth = (book, id, rows, updatedStr) => {
    const mm = LS_RE.exec(id); if (!mm) throw new Error('Ten tab thang khong hop le: ' + id);
    const ml = (+mm[2]) + '/' + mm[1];
    const srcIds = OPS.lsMonthIds(book);
    const T = lsHarvest(srcIds.map((i) => book.sheets[i]).concat(book.sheets.lich_su ? [book.sheets.lich_su] : []));
    lsNeed(T, ['title', 'sub', 'sec', 'sumhdr', 'summ', 'gapA', 'head', 'arsub', 'apsub', 'ar', 'ap', 'artot', 'aptot']);
    let sh = book.sheets[id];
    if (!sh) {
      const tpl = book.sheets[srcIds[0]];
      if (!tpl) throw new Error('Chua co tab thang mau de tao ' + OPS.lsMonthName(id));
      sh = new Sheet(JSON.parse(JSON.stringify({ id, name: OPS.lsMonthName(id), maxRow: 0, maxCol: tpl.d.maxCol, cols: tpl.d.cols, rows: [], merges: [], freeze: tpl.d.freeze, cells: {}, styles: tpl.d.styles })));
      book.sheets[id] = sh;
    }
    const grp = { AR: [], AP: [] };
    rows.forEach((x, i) => grp[x.type].push({ x, i }));
    for (const t of ['AR', 'AP']) grp[t].sort((p, q) => (q.x.date - p.x.date) || (p.i - q.i));
    // ---- vi tri dong (giong lich_su_layout.py)
    const m = { sec1: 3, sumhdr: 4, summ: LS_SUM_ROW, sec2: 7, head: 8 };
    let r = 9;
    m.ar_sub = r++; m.ar_first = r; r += grp.AR.length; m.ar_last = r - 1; m.ar_tot = r++;
    m.ap_sub = r++; m.ap_first = r; r += grp.AP.length; m.ap_last = r - 1; m.ap_tot = r;
    const maxRow = r;
    const w = lsWriter(sh, T, maxRow), placed = new Map();
    w.begin(1, 'title'); w.val(1, 1, '📋  LỊCH SỬ THANH TOÁN  |  THÁNG ' + ml + '  |  CONNECT GLOBAL COMPANY LIMITED'); w.mg(1, 1, LS_COLS);
    w.begin(2, 'sub'); w.val(2, 1, lsSubMonth(updatedStr)); w.mg(2, 1, LS_COLS);
    w.begin(m.sec1, 'sec'); w.val(m.sec1, 1, '▌ TỔNG KẾT THÁNG ' + ml + '  (VNĐ, theo ngày thanh toán)'); w.mg(m.sec1, 1, LS_COLS);
    lsSumHeader(w, m.sumhdr);
    w.begin(6, 'gapA');
    lsSumRow(w, m.summ, 'Tháng ' + ml, '=E' + m.ar_tot, '=E' + m.ap_tot, '=COUNTIF(A' + m.ar_sub + ':A' + m.ar_last + ',">0")+COUNTIF(A' + m.ap_sub + ':A' + m.ap_last + ',">0")');
    w.begin(m.sec2, 'sec'); w.val(m.sec2, 1, '▌ CHI TIẾT GIAO DỊCH THÁNG ' + ml + '  (mới nhất ở trên · THU và CHI tách riêng)'); w.mg(m.sec2, 1, LS_COLS);
    w.begin(m.head, 'head'); LS_HEAD.forEach((t, i) => w.val(m.head, i + 1, t));
    for (const t of ['AR', 'AP']) {
      const sub = t === 'AR' ? m.ar_sub : m.ap_sub, first = t === 'AR' ? m.ar_first : m.ap_first, last = t === 'AR' ? m.ar_last : m.ap_last, tot = t === 'AR' ? m.ar_tot : m.ap_tot;
      w.begin(sub, t === 'AR' ? 'arsub' : 'apsub'); w.val(sub, 1, t === 'AR' ? '▸ THU TỪ KHÁCH HÀNG (AR)' : '▸ TRẢ CHO SUPPLIER (AP)'); w.mg(sub, 1, LS_COLS);
      grp[t].forEach((p, off) => {
        const row = first + off, x = p.x; placed.set(x, row);
        const lines = Math.max(1, Math.min(4, Math.ceil([...String(x.note || '')].length / LS_NOTE_CPL)));
        w.begin(row, t === 'AR' ? 'ar' : 'ap', LS_LINE_PX * lines);
        [x.date, x.type, x.partner, x.ky, x.vnd, x.usd, x.method, x.bank, x.doc, x.note].forEach((v, i) => w.val(row, i + 1, v));
      });
      w.begin(tot, t === 'AR' ? 'artot' : 'aptot'); w.mg(tot, 1, 4); w.mg(tot, 6, 10);
      w.val(tot, 1, 'Cộng ' + (t === 'AR' ? 'THU' : 'CHI') + ' tháng ' + ml); w.fml(tot, 5, '=SUM(E' + sub + ':E' + last + ')');
    }
    w.commit(maxRow);
    return placed;
  };

  // Dung lai tab tom tat 'lich_su' tu cac tab thang (E/F/H = gia tri doc tu tab thang; web khong tinh duoc cong thuc lien tab)
  OPS.rebuildLsSummary = (book, updatedStr) => {
    const ls = book.sheets.lich_su; if (!ls) throw new Error('Thieu tab LỊCH SỬ THANH TOÁN');
    const ids = OPS.lsMonthIds(book);
    const T = lsHarvest(ids.map((i) => book.sheets[i]).concat([ls]));
    lsNeed(T, ['title', 'sub', 'sec', 'sumhdr', 'summ', 'gapA']);
    const maxRow = 5 + ids.length + 1;
    const w = lsWriter(ls, T, maxRow);
    w.begin(1, 'title'); w.val(1, 1, '📋  LỊCH SỬ THANH TOÁN  |  CONNECT GLOBAL COMPANY LIMITED'); w.mg(1, 1, LS_COLS);
    w.begin(2, 'sub'); w.val(2, 1, lsSubSummary(updatedStr)); w.mg(2, 1, LS_COLS);
    w.begin(3, 'sec'); w.val(3, 1, '▌ TÓM TẮT THU – CHI THEO THÁNG  (VNĐ, theo ngày thanh toán)'); w.mg(3, 1, LS_COLS);
    lsSumHeader(w, 4);
    ids.forEach((id, i) => { const mm = LS_RE.exec(id), sh = book.sheets[id]; lsSumRow(w, 5 + i, 'Tháng ' + (+mm[2]) + '/' + mm[1], sh.num('E' + LS_SUM_ROW), sh.num('F' + LS_SUM_ROW), sh.num('H' + LS_SUM_ROW)); });
    w.begin(maxRow - 1, 'gapA');
    w.begin(maxRow, 'sec'); w.val(maxRow, 1, '▌ CHI TIẾT TỪNG THÁNG: xem các tab «LS T…» bên cạnh (mỗi tháng một tab · THU và CHI tách riêng)'); w.mg(maxRow, 1, LS_COLS);
    w.commit(maxRow);
  };

  // Danh dau thanh toan: cap nhat PHAI THU/PHAI TRA + TONG HOP + LICH SU THANH TOAN
  // o = {sheetId:'phai_thu'|'phai_tra', row, date:serial, amount, method, bank, doc, note}
  OPS.markPaid = (book, o) => {
    const sh = book.sheets[o.sheetId], th = book.sheets.tong_hop, ls = book.sheets.lich_su;
    if (!sh || !th || !ls) throw new Error('Thieu du lieu cac tab can thiet');
    if (!OPS.lsMonthIds(book).length) throw new Error('Tab LỊCH SỬ chưa theo dạng tab từng tháng — hãy bấm "Đồng bộ từ Excel" với file Excel mới nhất trước.');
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

    // 3) LICH SU THANH TOAN: them giao dich vao TAB THANG tuong ung (thang moi tu duoc tao tab moi), roi dung lai tab tom tat
    const loai = isAR ? 'AR' : 'AP';
    const note = o.note || (partner + (full ? ' thanh toán đủ ' : ' thanh toán một phần ') + kyLabel);
    const lsId = OPS.lsMonthId(o.date);
    const nrow = { date: o.date, type: loai, partner, ky: kyLabel, vnd: amt, usd: full && sh.num('F' + r) ? sh.num('F' + r) : null, method: o.method || 'Chuyển khoản', bank: o.bank || null, doc: o.doc || null, note };
    const monthRows = OPS.lichSuRows(book).filter((x) => OPS.lsMonthId(x.date) === lsId);
    monthRows.push(nrow);
    const upd = U.fmtDate(U.todaySerial());
    const nr = OPS.rebuildLsMonth(book, lsId, monthRows, upd).get(nrow);
    OPS.rebuildLsSummary(book, upd);
    return { full, tongHopRow: thRow, lichSuId: lsId, lichSuRow: nr, changed: ['lich_su', lsId, o.sheetId].concat(full && thRow ? ['tong_hop'] : []) };
  };
})(globalThis);
