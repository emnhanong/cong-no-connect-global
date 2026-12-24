/* Lich su sua doi: so sanh 2 phien ban cua 1 sheet -> danh sach thay doi theo o (ngay gio, ai sua, noi dung sua).
   Khong phu thuoc DOM/Firebase -> chay duoc ca trong node de kiem thu. */
(function (g) {
  'use strict';
  const CN = (g.CN = g.CN || {});
  const U = CN.util;
  const H = (CN.history = {});

  const MAX_DIRECT = 400, MAX_DERIVED = 150, MAX_DETAIL = 420000;   // gioi han kich thuoc 1 ban ghi (Firestore <1MB)
  const isStt = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v < 5000;

  // ---- hien thi gia tri o (ngay / tien / chu) ----
  function fmtVal(sh, ref, v) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number') {
      const cell = sh.d.cells[ref]; const st = cell && cell.s !== undefined ? sh.d.styles[cell.s] : null;
      if (st && st.nf && U.isDateNf(st.nf)) return U.fmtDate(v);
      return Number.isInteger(v) ? U.vnMoney(v) : String(Math.round(v * 100) / 100).replace('.', ',');
    }
    return String(v).replace(/\s+/g, ' ').trim().slice(0, 500);
  }
  // bo so dong trong tham chieu o: "=SUM(F5:F12)" va "=SUM(F5:F13)" cung khung -> chi la cong thuc tu dieu chinh khi chen/xoa dong
  const skel = (f) => String(f === undefined || f === null ? '' : f).replace(/(\$?[A-Z]{1,3}\$?)\d+/g, '$1#');

  // ---- chuan hoa cong thuc ve dang tuong doi theo dong (de chen/xoa dong khong bi tinh la "doi cong thuc") ----
  function relF(f, row) {
    if (f === undefined || f === null) return '';
    return String(f).replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)/g, (m, d1, c, d2, r) => (d2 ? m : d1 + c + '[' + (parseInt(r, 10) - row) + ']'));
  }

  // ---- doc 1 sheet thanh mang dong ----
  function rowsOf(d) {
    const rows = new Map();
    for (const ref of Object.keys(d.cells)) {
      const p = U.parseRef(ref); const cell = d.cells[ref];
      const empty = (cell.v === undefined || cell.v === null || cell.v === '') && cell.f === undefined && cell.l === undefined;
      let arr = rows.get(p.r); if (!arr) { arr = []; rows.set(p.r, arr); }
      arr.push({ c: p.c, ref, v: cell.v, f: cell.f, l: cell.l, s: cell.s, empty });
    }
    const out = [];
    const keys = Array.from(rows.keys()).sort((a, b) => a - b);
    for (const r of keys) {
      const cells = rows.get(r).sort((a, b) => a.c - b.c);
      const m = new Map(); for (const x of cells) m.set(x.c, x);
      const content = cells.filter((x) => !x.empty);
      out.push({ r, cells: m, content, hasContent: content.length > 0 });
    }
    return out;
  }
  const valKey = (x) => (x.v === undefined || x.v === null ? '' : String(x.v));
  // chu ky dong dung de can hang 2 phien ban (khong tinh cot STT dang so)
  function sig(row) {
    return row.content.map((x) => x.c + ':' + (x.c === 1 && isStt(x.v) ? '#' : valKey(x))).join('|');
  }
  // do giong nhau giua 2 dong (so o cung cot co cung gia tri / so o co noi dung)
  function similar(a, b) {
    let same = 0, tot = 0;
    const cols = new Set(); for (const x of a.content) cols.add(x.c); for (const x of b.content) cols.add(x.c);
    for (const c of cols) {
      const x = a.cells.get(c), y = b.cells.get(c);
      if (c === 1 && x && y && isStt(x.v) && isStt(y.v)) continue;       // STT thay doi khi chen/xoa dong: khong tinh
      tot++;
      if (x && y && valKey(x) === valKey(y) && !x.empty) same++;
      else if (x && y && x.f !== undefined && y.f !== undefined && skel(x.f) === skel(y.f)) same++;   // cung cong thuc, chi khac ket qua (do o khac doi)
    }
    return tot ? same / tot : 0;
  }

  // ---- LCS tren 2 day khoa ----
  function lcs(A, B, eq) {
    const n = A.length, m = B.length;
    const dp = []; for (let i = 0; i <= n; i++) dp.push(new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = eq(A[i], B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const pairs = []; let i = 0, j = 0;
    while (i < n && j < m) {
      if (eq(A[i], B[j])) { pairs.push([i, j]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
    }
    return pairs;
  }

  // ghep dong cu <-> dong moi: pass 1 giong het (tru STT), pass 2 giong >= 50% trong tung khoang con lai
  function align(oldRows, newRows) {
    const O = oldRows.filter((x) => x.hasContent), N = newRows.filter((x) => x.hasContent);
    const so = O.map(sig), sn = N.map(sig);
    const exact = lcs(so, sn, (a, b) => a === b);
    const out = []; let i0 = 0, j0 = 0;
    const bounds = exact.concat([[O.length, N.length]]);
    for (const b of bounds) {
      const gapO = [], gapN = [];
      for (let i = i0; i < b[0]; i++) gapO.push(i);
      for (let j = j0; j < b[1]; j++) gapN.push(j);
      if (gapO.length && gapN.length) {
        const sub = lcs(gapO, gapN, (i, j) => similar(O[i], N[j]) >= 0.5);
        const m = sub.map((p) => [gapO[p[0]], gapN[p[1]]]);
        let iO = i0, iN = j0;
        for (const p of m) {
          while (iO < p[0]) { out.push([iO, -1]); iO++; }
          while (iN < p[1]) { out.push([-1, iN]); iN++; }
          out.push([p[0], p[1]]); iO = p[0] + 1; iN = p[1] + 1;
        }
        while (iO < b[0]) { out.push([iO, -1]); iO++; }
        while (iN < b[1]) { out.push([-1, iN]); iN++; }
      } else {
        for (const i of gapO) out.push([i, -1]);
        for (const j of gapN) out.push([-1, j]);
      }
      if (b[0] < O.length) out.push([b[0], b[1]]);
      i0 = b[0] + 1; j0 = b[1] + 1;
    }
    return { O, N, seq: out };
  }

  // tim hang cot ("Đã thanh toán", "Trạng thái"...) cua tab: dong co o A = 'STT' hoac dong tieu de bang
  function headerOf(d) {
    const hdr = {}; let found = 0;
    for (const ref of Object.keys(d.cells)) {
      const p = U.parseRef(ref); if (p.r > 12) continue;
      const v = d.cells[ref].v;
      if (p.c === 1 && typeof v === 'string' && /^(STT|Ngày TT|Tháng)$/i.test(v.trim())) found = p.r;
    }
    if (found) for (let c = 1; c <= d.maxCol; c++) { const x = d.cells[U.ref(c, found)]; if (x && x.v !== undefined) hdr[c] = String(x.v).replace(/\s+/g, ' ').trim(); }
    return hdr;
  }

  // nhan dong: vd "DCP · KỲ 1" (2-3 o chu dau tien khong phai so/ngay)
  function labelOf(sh, row) {
    if (!row) return '';
    const parts = [];
    for (const x of row.content) {
      if (x.c > 4) break;
      if (typeof x.v === 'string' && x.v.trim() && x.v.length <= 40 && !/^[=⏳✅▌]/.test(x.v.trim())) { parts.push(x.v.replace(/\s+/g, ' ').trim()); if (parts.length >= 3) break; }
    }
    return parts.join(' · ');
  }
  function rowText(sh, row) {   // noi dung dong (dung cho dong them / xoa)
    const parts = [];
    for (const x of row.content) {
      if (x.c === 1 && isStt(x.v)) continue;
      const t = fmtVal(sh, x.ref, x.v);
      if (t) parts.push(t);
      if (parts.length >= 6) break;
    }
    return parts.join(' | ').slice(0, 240);
  }

  /* So sanh 1 tab. a, b = chuoi JSON (hoac object) cua sheet truoc / sau.
     Tra ve { items:[...], nDirect, nDerived, nAdd, nDel, nFmt, nStt } */
  function diffSheet(sid, name, a, b) {
    const da = typeof a === 'string' ? JSON.parse(a) : a, db = typeof b === 'string' ? JSON.parse(b) : b;
    const res = { items: [], nDirect: 0, nDerived: 0, nAdd: 0, nDel: 0, nFmt: 0, nStt: 0 };
    if (!da || !db) return res;
    if (!da.styles) da.styles = []; if (!db.styles) db.styles = [];
    const A = { d: da }, B = { d: db };
    const hdr = headerOf(db), hdrA = headerOf(da);
    const al = align(rowsOf(da), rowsOf(db));
    const colName = (c) => hdr[c] || hdrA[c] || '';
    let rowShift = 0;
    for (const [i, j] of al.seq) {
      const ro = i >= 0 ? al.O[i] : null, rn = j >= 0 ? al.N[j] : null;
      if (ro && !rn) {
        res.nDel++; res.items.push({ k: 'del', t: sid, r: ro.r, l: labelOf(A, ro), v: rowText(A, ro) }); continue;
      }
      if (!ro && rn) {
        res.nAdd++; res.items.push({ k: 'add', t: sid, r: rn.r, l: labelOf(B, rn), v: rowText(B, rn) }); continue;
      }
      // dong da ghep: so tung o
      const cols = new Set(); for (const c of ro.cells.keys()) cols.add(c); for (const c of rn.cells.keys()) cols.add(c);
      let valueChanged = false, fmtChanged = false; const lab = labelOf(B, rn);
      for (const c of Array.from(cols).sort((x, y) => x - y)) {
        const x = ro.cells.get(c), y = rn.cells.get(c);
        const vx = x && !x.empty ? x.v : undefined, vy = y && !y.empty ? y.v : undefined;
        const fx = x ? relF(x.f, ro.r) : '', fy = y ? relF(y.f, rn.r) : '';
        const lx = x ? x.l : undefined, ly = y ? y.l : undefined;
        const sameV = (vx === undefined || vx === null || vx === '') ? (vy === undefined || vy === null || vy === '') : (vx === vy);
        if (c === 1 && isStt(vx) && isStt(vy)) { if (vx !== vy) res.nStt++; continue; }   // danh lai STT: chi dem
        if (!sameV || fx !== fy || lx !== ly) {
          valueChanged = true;
          const ref = y ? y.ref : x.ref;
          // o tu tinh lai: cong thuc giu nguyen (ket qua doi vi o khac doi) hoac chi doi so dong do chen/xoa dong
          const derived = lx === ly && fx !== '' && (fx === fy ? sameV === false : (x.f !== undefined && y.f !== undefined && skel(x.f) === skel(y.f)));
          const it = { k: 'cell', t: sid, r: rn.r, c: ref.replace(/\d+$/, ''), h: colName(c), l: lab };
          if (lx !== ly) { it.kind = 'link'; it.o = lx || ''; it.n = ly || ''; }
          else if (fx !== fy) { it.kind = 'f'; it.o = x && x.f !== undefined ? x.f + (vx !== undefined ? '  → ' + fmtVal(A, x.ref, vx) : '') : fmtVal(A, x ? x.ref : ref, vx); it.n = y && y.f !== undefined ? y.f + (vy !== undefined ? '  → ' + fmtVal(B, ref, vy) : '') : fmtVal(B, ref, vy); }
          else { it.o = fmtVal(A, x ? x.ref : ref, vx); it.n = fmtVal(B, ref, vy); }
          if (derived) { it.d = 1; res.nDerived++; } else res.nDirect++;
          res.items.push(it);
        } else if (x && y && x.s !== y.s) {
          // style id khac: so sanh noi dung style that su (id co the khac nhau giua 2 phien ban)
          const sa = JSON.stringify(A.d.styles[x.s] || null), sb = JSON.stringify(B.d.styles[y.s] || null);
          if (sa !== sb) fmtChanged = true;
        }
      }
      if (fmtChanged && !valueChanged) { res.nFmt++; res.items.push({ k: 'fmt', t: sid, r: rn.r, l: lab }); }
    }
    return res;
  }

  const TABNAME = { phai_thu: 'PHẢI THU', phai_tra: 'PHẢI TRẢ', tong_hop: 'TỔNG HỢP', lich_su: 'LỊCH SỬ THANH TOÁN', chi_phi: 'Chi phí doanh nghiệp' };
  // ten tab theo id (tab thang cua Lich su: ls_202612 -> 'LS T12-2026')
  const tabName = (id) => { if (TABNAME[id]) return TABNAME[id]; const m = /^ls_(\d{4})(\d{2})$/.exec(id); return m ? 'LS T' + (+m[2]) + '-' + m[1] : id; };

  /* Dung 1 ban ghi lich su.
     before / after: {sheetId: JSONstring}. ids: cac tab thuc su duoc luu. Tra ve null neu khong co gi doi. */
  H.makeEntry = function (o) {
    const tabs = []; const items = []; let nDirect = 0, nDerived = 0, nAdd = 0, nDel = 0, nFmt = 0, nStt = 0, differ = false;
    for (const sid of o.ids) {
      const a = o.before[sid], b = o.after[sid];
      if (a === b) continue;
      differ = true;
      const r = a ? diffSheet(sid, (o.names && o.names[sid]) || tabName(sid), a, b)
        : { items: [], nDirect: 0, nDerived: 0, nAdd: rowsOf(JSON.parse(b)).filter((x) => x.hasContent).length, nDel: 0, nFmt: 0, nStt: 0 };   // tab moi hoan toan (nhap lan dau): chi dem so dong
      tabs.push(sid);
      nDirect += r.nDirect; nDerived += r.nDerived; nAdd += r.nAdd; nDel += r.nDel; nFmt += r.nFmt; nStt += r.nStt;
      for (const it of r.items) items.push(it);
    }
    if (!differ) return null;
    // cat bot neu qua lon: uu tien o sua truc tiep, roi them/xoa dong, cuoi cung o tu tinh lai
    const prio = (it) => (it.d ? 3 : it.k === 'cell' ? 0 : it.k === 'add' || it.k === 'del' ? 1 : 2);
    let kept = items.map((it, i) => ({ it, i })).sort((x, y) => prio(x.it) - prio(y.it) || x.i - y.i);
    let cD = 0, cV = 0; const keep = [];
    for (const x of kept) {
      if (x.it.d) { if (cV >= MAX_DERIVED) continue; cV++; } else { if (cD >= MAX_DIRECT) continue; cD++; }
      keep.push(x);
    }
    keep.sort((x, y) => x.i - y.i);
    let detailItems = keep.map((x) => x.it);
    let truncated = detailItems.length < items.length;
    if (nStt) detailItems.push({ k: 'note', v: 'Đánh lại số thứ tự (STT) cho ' + nStt + ' dòng' });
    let detail = JSON.stringify(detailItems);
    while (detail.length > MAX_DETAIL && detailItems.length > 5) { detailItems = detailItems.slice(0, Math.floor(detailItems.length * 0.7)); detail = JSON.stringify(detailItems); truncated = true; }
    return {
      action: String(o.label || 'Chỉnh sửa').slice(0, 150),
      summary: summarize({ items: items, nDirect, nDerived, nAdd, nDel, nFmt, nStt, tabs }).slice(0, 1500),
      n: nDirect + nAdd + nDel + nFmt, nd: nDerived,
      tabs, detail, truncated
    };
  };

  const cut = (s, n) => { s = s === '' || s === undefined || s === null ? '(trống)' : String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  function oneLine(it) {
    const where = tabName(it.t) + (it.l ? ' · ' + it.l : '') + ' · dòng ' + it.r;
    if (it.k === 'cell') return where + ' · ' + (it.h || it.c + it.r) + ': ' + cut(it.o, 70) + ' → ' + cut(it.n, 70);
    if (it.k === 'add') return 'Thêm dòng ' + it.r + ' — ' + tabName(it.t) + (it.l ? ' · ' + it.l : '');
    if (it.k === 'del') return 'Xóa dòng — ' + tabName(it.t) + (it.l ? ' · ' + it.l : '');
    if (it.k === 'fmt') return 'Đổi màu/định dạng — ' + where;
    return it.v || '';
  }
  H.oneLine = oneLine;

  function summarize(r) {
    const direct = r.items.filter((x) => !x.d && x.k === 'cell');
    if (r.nDirect === 1 && !r.nAdd && !r.nDel && direct.length === 1) return oneLine(direct[0]);
    const bits = [];
    if (r.nDirect) bits.push(r.nDirect + ' ô sửa');
    if (r.nAdd) bits.push(r.nAdd + ' dòng thêm');
    if (r.nDel) bits.push(r.nDel + ' dòng xóa');
    if (r.nFmt) bits.push(r.nFmt + ' dòng đổi màu');
    const tabs = r.tabs.map(tabName).join(', ');
    let s = (bits.join(', ') || 'Thay đổi định dạng/cấu trúc') + (tabs ? ' (' + tabs + ')' : '');
    const first = r.items.filter((x) => !x.d && (x.k === 'cell' || x.k === 'add' || x.k === 'del')).slice(0, 2).map(oneLine);
    if (first.length) s += '. Ví dụ: ' + first.join(' ; ');
    return s;
  }

  H.diffBooks = function (before, after, ids) {
    return H.makeEntry({ before, after, ids, label: 'So sánh' });
  };
  H.parseDetail = function (s) { try { const a = JSON.parse(s); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  H.TABNAME = TABNAME;
  H.tabName = tabName;
})(globalThis);
