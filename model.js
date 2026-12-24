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

  // ===== LICH SU THANH TOAN: 1 tab 'lich_su' co hang THE THANG o dau =====
  // Bo cuc (giong het tools/lich_su_layout.py ben Excel): dong 1 tieu de, dong 2 ghi chu, dong 3.. hang the [TÓM TẮT][T12/2026]... (dong bang),
  // roi bang tom tat Thu-Chi-Rong theo thang, roi moi thang 1 khoi (THU va CHI tach rieng, dong cong, dong THU RONG). Khong co dong quy / nam.
  // Moi the la 1 o co lien ket noi bo '#m:202612' (nhay toi khoi thang) hoac '#sum'. Mau dinh dang lay tu chinh tab (moi loai dong lay 1 dong mau).
  const LS_NOTE_CPL = 70, LS_COLS = 10, LS_LINE_PX = 20;
  const LS_CHIP_SLOTS = [[1, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9]];
  const LS_HEAD = ['Ngày TT', 'Loại', 'Đối tác', 'Kỳ', 'Số tiền (VNĐ)', 'Số tiền (USD)', 'Phương thức', 'Ngân hàng', 'Số CT', 'Ghi chú'];
  const LS_HINT = '◂ Bấm vào thẻ để chuyển tới tháng đó';
  const LS_KINDS = ['title', 'sub', 'chip', 'sec', 'sumhdr', 'summ', 'gapA', 'mband', 'head', 'arsub', 'apsub', 'ar', 'ap', 'artot', 'aptot', 'net'];
  // khoa thang cua 1 ngay (so serial): 'm:202612'
  OPS.lsKey = (serial) => { const d = U.serialToDate(serial); return 'm:' + d.getUTCFullYear() + ('0' + (d.getUTCMonth() + 1)).slice(-2); };
  OPS.lsKeyLabel = (key) => { const m = /^m:(\d{4})(\d{2})$/.exec(key); return m ? (+m[2]) + '/' + m[1] : ''; };
  // doc danh sach giao dich (dong co A = ngay, B = AR/AP), tu tren xuong duoi
  OPS.lichSuRows = (book) => {
    const out = [], ls = book.sheets.lich_su; if (!ls) return out;
    for (let r = 1; r <= ls.d.maxRow; r++) {
      const a = ls.value('A' + r), t = ls.str('B' + r);
      if (typeof a !== 'number' || (t !== 'AR' && t !== 'AP')) continue;
      out.push({ date: a, type: t, partner: ls.value('C' + r), ky: ls.value('D' + r), vnd: ls.value('E' + r), usd: ls.value('F' + r), method: ls.value('G' + r), bank: ls.value('H' + r), doc: ls.value('I' + r), note: ls.value('J' + r) });
    }
    return out;
  };
  // cac khoi cua tab: [{key:'sum'|'m:202612', r:dong dau, to:dong cuoi}] theo thu tu tren tab (dung de chi hien 1 khoi khi bam the)
  OPS.lsBlocks = (sh) => {
    const st = [];
    for (let r = 1; r <= sh.d.maxRow; r++) {
      const a = sh.value('A' + r); if (typeof a !== 'string') continue;
      const m = /^▌ THÁNG (\d{1,2})\/(\d{4})/.exec(a);
      if (a.indexOf('▌ TÓM TẮT') === 0) st.push({ key: 'sum', r }); else if (m) st.push({ key: 'm:' + m[2] + ('0' + m[1]).slice(-2), r });
    }
    st.forEach((s, i) => { s.to = i + 1 < st.length ? st[i + 1].r - 1 : sh.d.maxRow; });
    return st;
  };
  // Cac khoi ky cua tab PHAI THU / PHAI TRA / TONG HOP: moi dong tieu de ky "▌  KỲ 1 — 01–15 / 12 / 2026 ..." bat dau 1 khoi,
  // key = thang cua ky ('m:202612'); KỲ 1 va KỲ 2 cua cung thang co chung key (hang the thang chi hien cac khoi cung key).
  OPS.kyBlocks = (sh) => {
    const st = [];
    for (let r = 1; r <= sh.d.maxRow; r++) {
      const a = sh.value('A' + r); if (typeof a !== 'string' || a.indexOf('▌') < 0) continue;
      const m = /^\s*▌\s*K[ỲY]\s*\d\s*[—–-]+.*?\/\s*(\d{1,2})\s*\/\s*(\d{4})/.exec(a); if (!m) continue;
      st.push({ key: 'm:' + m[2] + ('0' + m[1]).slice(-2), r });
    }
    st.forEach((s, i) => { s.to = i + 1 < st.length ? st[i + 1].r - 1 : sh.d.maxRow; });
    return st;
  };
  // lay mau dinh dang theo loai dong tu chinh tab (dong dau tien thuoc loai do). Luu doi tuong style (id style la rieng tung tab)
  const lsHarvest = (ls) => {
    const T = {};
    for (let r = 1; r <= ls.d.maxRow; r++) {
      const A = ls.value('A' + r), s = typeof A === 'string' ? A : '';
      let k = null;
      if (r === 1) k = 'title'; else if (r === 2) k = 'sub'; else if (r === 3) k = 'chip';
      else if (s.indexOf('▌ THÁNG') === 0) k = 'mband';
      else if (s.indexOf('▌') === 0) k = 'sec';
      else if (s === 'Tháng') k = 'sumhdr'; else if (s.indexOf('Tháng ') === 0) k = 'summ';
      else if (s === 'Ngày TT') k = 'head';
      else if (s.indexOf('▸ THU') === 0) k = 'arsub'; else if (s.indexOf('▸ TRẢ') === 0) k = 'apsub';
      else if (s.indexOf('Cộng THU') === 0) k = 'artot'; else if (s.indexOf('Cộng CHI') === 0) k = 'aptot';
      else if (s.indexOf('THU RÒNG THÁNG') === 0) k = 'net';
      else if (typeof A === 'number') k = ls.str('B' + r) === 'AR' ? 'ar' : 'ap';
      else if (!s && A === null && ls.value('B' + r) === null && r > 3) k = 'gapA';        // dong trong ngan cach (Excel to kieu mac dinh)
      if (!k || T[k]) continue;
      T[k] = { h: ls.d.rows[r - 1], o: [] };
      for (let c = 1; c <= LS_COLS; c++) T[k].o.push(ls.styleObj(U.ref(c, r)) || null);
    }
    return T;
  };
  const lsMissing = (T) => LS_KINDS.filter((k) => !T[k]);
  // tab da theo bo cuc moi (co du dong mau) -> dung lai duoc
  OPS.lsReady = (book) => { const ls = book.sheets.lich_su; return !!ls && ls.d.maxRow > 0 && !lsMissing(lsHarvest(ls)).length; };
  // bo ghi o cho tab: begin(row, kind) to mau theo dong mau; val / fml / mg / link / sty
  const lsWriter = (sh, T, maxRow) => {
    const cells = {}, heights = new Array(maxRow).fill(LS_LINE_PX), merges = [];
    const ids = {};
    const idsOf = (k) => ids[k] || (ids[k] = T[k].o.map((o) => (o ? sh.styleId(o) : undefined)));
    return {
      cells, heights, merges,
      begin(row, kind, h) { const si = idsOf(kind); for (let c = 1; c <= LS_COLS; c++) cells[U.ref(c, row)] = si[c - 1] === undefined ? {} : { s: si[c - 1] }; heights[row - 1] = h === undefined ? T[kind].h : h; },
      // dat lai style cua o (row, c) theo cot idx (0-based) cua dong mau `kind`
      sty(row, c, kind, idx) { const s = idsOf(kind)[idx]; const x = cells[U.ref(c, row)]; if (s === undefined) delete x.s; else x.s = s; },
      styObj(row, c, o) { cells[U.ref(c, row)].s = sh.styleId(o); },
      val(row, c, v) { if (v === null || v === undefined || v === '') return; cells[U.ref(c, row)].v = v; },
      fml(row, c, f) { cells[U.ref(c, row)].f = f; },
      link(row, c, l) { cells[U.ref(c, row)].l = l; },
      mg(row, c1, c2) { merges.push(U.ref(c1, row) + ':' + U.ref(c2, row)); },
      commit(maxR) { const d = sh.d; d.cells = cells; d.rows = heights; d.merges = merges.sort(); d.maxRow = maxR; sh.recalc(); }
    };
  };
  const lsTextF = (col, row) => '=IF(' + col + row + '>0,"▲ Thu nhiều hơn chi",IF(' + col + row + '<0,"▼ Chi nhiều hơn thu","= Cân bằng"))';
  const lsSub = (u) => '  Cập nhật: ' + u + '   •   Tính theo NGÀY THANH TOÁN (tiền thực thu/chi), ngày mới nhất ở trên   •   Bấm thẻ tháng ở hàng bên dưới để nhảy tới tháng đó   •   AR: Thu tiền từ khách hàng (nền xanh dương)   •   AP: Thanh toán cho supplier (nền cam)   •   Đã đối chiếu đầy đủ với PHẢI THU/PHẢI TRẢ';

  // Dung lai TOAN BO tab 'lich_su' tu danh sach giao dich `rows` (moi dong {date, type:'AR'|'AP', partner, ky, vnd, usd, method, bank, doc, note}).
  // Tra ve Map(giao dich -> so dong). updatedStr: 'dd/mm/yyyy'
  OPS.rebuildLichSu = (book, rows, updatedStr) => {
    const ls = book.sheets.lich_su; if (!ls) throw new Error('Thieu tab LỊCH SỬ THANH TOÁN');
    const T = lsHarvest(ls); const miss = lsMissing(T);
    if (miss.length) throw new Error('LICH SU thieu dong mau: ' + miss.join(', '));
    // ---- gom theo thang, moi nhat truoc; trong thang: ngay moi nhat truoc, cung ngay giu thu tu goc
    const months = new Map();
    rows.forEach((x, i) => { const k = OPS.lsKey(x.date); if (!months.has(k)) months.set(k, { AR: [], AP: [] }); months.get(k)[x.type].push({ x, i }); });
    const keys = Array.from(months.keys()).sort().reverse();
    for (const k of keys) for (const t of ['AR', 'AP']) months.get(k)[t].sort((p, q) => (q.x.date - p.x.date) || (p.i - q.i));
    // ---- vi tri dong (giong lich_su_layout.py: layout)
    const K = Math.max(1, Math.ceil((1 + keys.length) / LS_CHIP_SLOTS.length));
    const L = { chipFirst: 3, chipLast: 2 + K, freeze: 2 + K, blocks: {} };
    let r = 3 + K; L.sumBand = r; L.sumHdr = r + 1; L.sumFirst = r + 2; r = L.sumFirst + keys.length; L.sumGap = r; r++;
    for (const k of keys) {
      const g = months.get(k), b = { band: r, head: r + 1, arSub: r + 2, arFirst: r + 3 };
      b.arLast = b.arFirst + g.AR.length - 1; b.arTot = b.arLast + 1; b.apSub = b.arTot + 1; b.apFirst = b.apSub + 1;
      b.apLast = b.apFirst + g.AP.length - 1; b.apTot = b.apLast + 1; b.net = b.apTot + 1; b.gap = b.net + 1;
      L.blocks[k] = b; r = b.gap + 1;
    }
    const maxRow = keys.length ? r - 2 : L.sumGap;
    const w = lsWriter(ls, T, maxRow), placed = new Map();
    // ---- tieu de + ghi chu
    w.begin(1, 'title'); w.val(1, 1, '📋  LỊCH SỬ THANH TOÁN  |  CONNECT GLOBAL COMPANY LIMITED'); w.mg(1, 1, LS_COLS);
    w.begin(2, 'sub'); w.val(2, 1, lsSub(updatedStr)); w.mg(2, 1, LS_COLS);
    // ---- hang the thang
    const chips = [{ label: 'TÓM TẮT', link: '#sum', sum: true }].concat(keys.map((k) => ({ label: 'T' + OPS.lsKeyLabel(k), link: '#' + k })));
    for (let ri = L.chipFirst; ri <= L.chipLast; ri++) {
      w.begin(ri, 'chip');
      const base = (ri - L.chipFirst) * LS_CHIP_SLOTS.length;
      LS_CHIP_SLOTS.forEach((sl, si) => {
        const chip = chips[base + si];
        for (let c = sl[0]; c <= sl[1]; c++) {
          if (!chip) w.sty(ri, c, 'chip', 9);                                   // o trong: nen nhat nhu loi nhac
          else if (chip.sum) w.sty(ri, c, 'chip', c - 1);                       // the TOM TAT: dung mau dong mau (cot A, B)
          else if (sl[0] === 1) { if (c === 1) w.styObj(ri, c, Object.assign({}, T.chip.o[0], { bg: (T.chip.o[2] || {}).bg })); else w.sty(ri, c, 'chip', c - 1); }   // the thang o cot A:B: o A = mau the TOM TAT nhung nen the thang; o B (gop) giu nguyen
          else w.sty(ri, c, 'chip', 2);                                         // the thang: mau o the thang cua dong mau (cot C)
        }
        if (!chip) return;
        if (sl[1] > sl[0]) w.mg(ri, sl[0], sl[1]);
        w.val(ri, sl[0], chip.label); w.link(ri, sl[0], chip.link);
      });
      w.sty(ri, LS_COLS, 'chip', 9);
      if (ri === L.chipFirst) w.val(ri, LS_COLS, LS_HINT);
    }
    // ---- tom tat theo thang
    w.begin(L.sumBand, 'sec'); w.val(L.sumBand, 1, '▌ TÓM TẮT THU – CHI THEO THÁNG  (VNĐ, theo ngày thanh toán)'); w.mg(L.sumBand, 1, LS_COLS);
    w.begin(L.sumHdr, 'sumhdr'); w.mg(L.sumHdr, 1, 4); w.mg(L.sumHdr, 9, 10);
    [[1, 'Tháng'], [5, 'THU từ khách (AR)'], [6, 'CHI cho supplier (AP)'], [7, 'THU RÒNG\n(Thu − Chi)'], [8, 'Số GD'], [9, 'Dòng tiền']].forEach((p) => w.val(L.sumHdr, p[0], p[1]));
    keys.forEach((k, i) => {
      const b = L.blocks[k], row = L.sumFirst + i;
      w.begin(row, 'summ'); w.mg(row, 1, 4); w.mg(row, 9, 10); w.val(row, 1, 'Tháng ' + OPS.lsKeyLabel(k));
      w.fml(row, 5, '=E' + b.arTot); w.fml(row, 6, '=E' + b.apTot);
      w.fml(row, 8, '=COUNTIF(A' + b.arSub + ':A' + b.arLast + ',">0")+COUNTIF(A' + b.apSub + ':A' + b.apLast + ',">0")');
      w.fml(row, 7, '=E' + row + '-F' + row); w.fml(row, 9, lsTextF('G', row));
    });
    w.begin(L.sumGap, 'gapA');
    // ---- cac khoi thang
    for (const k of keys) {
      const b = L.blocks[k], g = months.get(k), ml = OPS.lsKeyLabel(k);
      w.begin(b.band, 'mband'); w.val(b.band, 1, '▌ THÁNG ' + ml + '  (mới nhất ở trên · THU và CHI tách riêng)'); w.mg(b.band, 1, LS_COLS);
      w.begin(b.head, 'head'); LS_HEAD.forEach((t, i) => w.val(b.head, i + 1, t));
      for (const t of ['AR', 'AP']) {
        const ar = t === 'AR', sub = ar ? b.arSub : b.apSub, first = ar ? b.arFirst : b.apFirst, last = ar ? b.arLast : b.apLast, tot = ar ? b.arTot : b.apTot;
        w.begin(sub, ar ? 'arsub' : 'apsub'); w.val(sub, 1, ar ? '▸ THU TỪ KHÁCH HÀNG (AR)' : '▸ TRẢ CHO SUPPLIER (AP)'); w.mg(sub, 1, LS_COLS);
        g[t].forEach((p, off) => {
          const row = first + off, x = p.x; placed.set(x, row);
          const lines = Math.max(1, Math.min(4, Math.ceil([...String(x.note || '')].length / LS_NOTE_CPL)));
          w.begin(row, ar ? 'ar' : 'ap', LS_LINE_PX * lines);
          [x.date, x.type, x.partner, x.ky, x.vnd, x.usd, x.method, x.bank, x.doc, x.note].forEach((v, i) => w.val(row, i + 1, v));
        });
        w.begin(tot, ar ? 'artot' : 'aptot'); w.mg(tot, 1, 4); w.mg(tot, 6, 10);
        w.val(tot, 1, 'Cộng ' + (ar ? 'THU' : 'CHI') + ' tháng ' + ml); w.fml(tot, 5, '=SUM(E' + sub + ':E' + last + ')');
      }
      w.begin(b.net, 'net'); w.mg(b.net, 1, 4); w.mg(b.net, 6, 10);
      w.val(b.net, 1, 'THU RÒNG THÁNG ' + ml + '  (Thu − Chi)'); w.fml(b.net, 5, '=E' + b.arTot + '-E' + b.apTot); w.fml(b.net, 6, lsTextF('E', b.net));
      if (b.gap <= maxRow) w.begin(b.gap, 'gapA');
    }
    ls.d.freeze = [L.freeze, ls.d.freeze ? ls.d.freeze[1] : 0];
    w.commit(maxRow);
    return placed;
  };

  // Danh dau thanh toan: cap nhat PHAI THU/PHAI TRA + TONG HOP + LICH SU THANH TOAN
  // o = {sheetId:'phai_thu'|'phai_tra', row, date:serial, amount, method, bank, doc, note}
  OPS.markPaid = (book, o) => {
    const sh = book.sheets[o.sheetId], th = book.sheets.tong_hop, ls = book.sheets.lich_su;
    if (!sh || !th || !ls) throw new Error('Thieu du lieu cac tab can thiet');
    if (!OPS.lsReady(book)) throw new Error('Tab LỊCH SỬ chưa theo bố cục thẻ tháng — hãy bấm "Đồng bộ từ Excel" với file Excel mới nhất trước.');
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

    // 3) LICH SU THANH TOAN: them giao dich vao khoi thang tuong ung (thang moi tu co khoi + the moi), dung lai ca tab
    const loai = isAR ? 'AR' : 'AP';
    const note = o.note || (partner + (full ? ' thanh toán đủ ' : ' thanh toán một phần ') + kyLabel);
    const nrow = { date: o.date, type: loai, partner, ky: kyLabel, vnd: amt, usd: full && sh.num('F' + r) ? sh.num('F' + r) : null, method: o.method || 'Chuyển khoản', bank: o.bank || null, doc: o.doc || null, note };
    const allRows = OPS.lichSuRows(book);
    allRows.push(nrow);
    const nr = OPS.rebuildLichSu(book, allRows, U.fmtDate(U.todaySerial())).get(nrow);
    return { full, tongHopRow: thRow, lichSuView: OPS.lsKey(o.date), lichSuRow: nr, changed: ['lich_su', o.sheetId].concat(full && thRow ? ['tong_hop'] : []) };
  };
})(globalThis);
