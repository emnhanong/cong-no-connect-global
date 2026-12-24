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

    // 3) LICH SU THANH TOAN (chen dung thu tu ngay, to mau theo AR/AP)
    const last = lastHistoryRow(ls);
    let at = last + 1;
    for (let q = 4; q <= last; q++) { const dv = ls.value('A' + q); if (typeof dv === 'number' && dv > o.date) { at = q; break; } }
    const loai = isAR ? 'AR' : 'AP';
    let tpl = null; for (let q = last; q >= 4; q--) if (ls.str('B' + q) === loai) { tpl = q; break; }
    if (!tpl) tpl = last;
    ls.insertRow(at, { cloneFrom: tpl, extendEnd: at === last + 1 });
    const nr = at;
    ls.setValue('A' + nr, o.date); ls.setValue('B' + nr, loai); ls.setValue('C' + nr, partner); ls.setValue('D' + nr, kyLabel);
    ls.setValue('E' + nr, amt);
    if (full && sh.num('F' + r)) ls.setValue('F' + nr, sh.num('F' + r));
    ls.setValue('G' + nr, o.method || 'Chuyển khoản');
    if (o.bank) ls.setValue('H' + nr, o.bank);
    if (o.doc) ls.setValue('I' + nr, o.doc);
    ls.setValue('J' + nr, o.note || (partner + (full ? ' thanh toán đủ ' : ' thanh toán một phần ') + kyLabel));
    const a2 = ls.str('A2');
    if (a2) ls.setValue('A2', a2.replace(/Cập nhật:\s*\d{2}\/\d{2}\/\d{4}/, 'Cập nhật: ' + U.fmtDate(U.todaySerial())));
    ls.recalc();
    return { full, tongHopRow: thRow, lichSuRow: nr, changed: ['lich_su', o.sheetId].concat(full && thRow ? ['tong_hop'] : []) };
  };
})(globalThis);
