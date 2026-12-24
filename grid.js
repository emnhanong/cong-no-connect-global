/* Ve bang giong Excel: merge, vien, mau, dong bang (sticky), link, sua tai cho (admin) */
(function (g) {
  'use strict';
  const CN = (g.CN = g.CN || {});
  const U = CN.util;

  const bdCss = (b) => {
    const kind = b[1] === 'double' ? 'double' : b[1];
    const w = kind === 'double' ? Math.max(3, b[0]) : b[0];
    return w + 'px ' + kind + ' ' + b[2];
  };

  class Grid {
    // opt: { onSelect(ref), onCommit(ref,text), onContext(ref,x,y), onDblClick(ref), canEdit():bool }
    constructor(host, opt) {
      this.host = host; this.opt = opt || {};
      this.sheet = null; this.sel = null; this.zoom = 1; this.editing = null; this.query = '';
      this.rowFilter = null;   // (r) => bool: chi ve cac dong thoa (dong bang luon hien) — dung cho the thang cua LICH SU
      this.activeGo = null;    // ma the dang chon ('sum' | 'all' | 'm:202612') de to dam o co lien ket '#<ma>'
      this.scroller = document.createElement('div');
      this.scroller.className = 'xl-scroll';
      this.zoomer = document.createElement('div');
      this.zoomer.className = 'xl-zoom';
      this.scroller.appendChild(this.zoomer);
      host.innerHTML = ''; host.appendChild(this.scroller);
      this.zoomer.addEventListener('click', (e) => this._click(e));
      this.zoomer.addEventListener('dblclick', (e) => this._dbl(e));
      this.zoomer.addEventListener('contextmenu', (e) => this._ctx(e));
      this.scroller.tabIndex = 0;
      this.scroller.addEventListener('keydown', (e) => this._key(e));
    }

    setSheet(sheet, keepScroll) {
      const st = keepScroll ? [this.scroller.scrollLeft, this.scroller.scrollTop] : [0, 0];
      this.sheet = sheet; this.render();
      this.scroller.scrollLeft = st[0]; this.scroller.scrollTop = st[1];
    }
    setZoom(z) { this.zoom = z; this.zoomer.style.zoom = String(z); }

    _stickyRows(d) {
      let n = 0;
      const lim = (d.freeze && d.freeze[0]) || 0;
      for (let r = 1; r <= lim; r++) {
        const a = d.cells['A' + r];
        if (a && typeof a.v === 'string' && a.v.indexOf('▌') >= 0) break;   // tieu de ky khong dinh co dinh
        n = r;
      }
      return n;
    }

    render() {
      const sh = this.sheet; if (!sh) { this.zoomer.innerHTML = ''; return; }
      const d = sh.d, U_ = U;
      const sticky = this._stickyRows(d);
      const tops = []; let acc = 0; for (let r = 1; r <= sticky; r++) { tops[r] = acc; acc += d.rows[r - 1]; }
      const owner = {}, cover = new Set(), spans = {};
      for (const m of d.merges) {
        const q = U_.parseRange(m); const o = U_.ref(q.c1, q.r1);
        spans[o] = { cs: q.c2 - q.c1 + 1, rs: q.r2 - q.r1 + 1, q };
        for (let r = q.r1; r <= q.r2; r++) for (let c = q.c1; c <= q.c2; c++) { const k = U_.ref(c, r); if (k !== o) cover.add(k); }
      }
      const bd = (c, r, k) => { const s = sh.styleObj(U_.ref(c, r)); return (s && s.bd && s.bd[k]) || null; };
      const totalW = d.cols.reduce((a, b) => a + b, 0);
      const table = document.createElement('table');
      table.className = 'xl'; table.style.width = totalW + 'px';
      const cg = document.createElement('colgroup');
      d.cols.forEach((w) => { const c = document.createElement('col'); c.style.width = w + 'px'; cg.appendChild(c); });
      table.appendChild(cg);
      const q = (this.query || '').toLowerCase();
      for (let r = 1; r <= d.maxRow; r++) {
        if (this.rowFilter && r > sticky && !this.rowFilter(r)) continue;
        const tr = document.createElement('tr'); tr.style.height = d.rows[r - 1] + 'px';
        for (let c = 1; c <= d.maxCol; c++) {
          const ref = U_.ref(c, r);
          if (cover.has(ref)) continue;
          const cell = d.cells[ref] || null; const st = sh.styleObj(ref) || {};
          const sp = spans[ref];
          const v = cell && cell.v !== undefined && cell.v !== null ? cell.v : null;
          const isNum = typeof v === 'number';
          const ha = st.ha && st.ha !== 'general' ? st.ha : (isNum ? 'right' : 'left');
          const text = v === null ? '' : (isNum ? U_.fmtNumber(v, st.nf) : String(v));
          const px = (st.sz || 11) * 96 / 72;
          // chu dai hon o: tran sang cac o trong ben phai (giong Excel)
          let spill = 1, fscale = 1;
          if (!isNum && text && !st.wr && text.indexOf('\n') < 0 && (sp || ha === 'left' || ha === 'center')) {
            const wText = this._measure(text, (st.i ? 'italic ' : '') + (st.b ? 'bold ' : '') + px.toFixed(1) + 'px "' + (st.fn || 'Times New Roman') + '", "Times New Roman", serif');
            let avail = 0;
            if (sp) { for (let k = sp.q.c1; k <= sp.q.c2; k++) avail += d.cols[k - 1]; avail -= 10; } else avail = d.cols[c - 1] - 10;
            if (!sp && ha === 'left') {
              while (wText > avail && c + spill <= d.maxCol) {
                const nref = U_.ref(c + spill, r); const nc = d.cells[nref];
                if (cover.has(nref) || spans[nref] || (nc && nc.v !== undefined && nc.v !== null && nc.v !== '')) break;
                avail += d.cols[c + spill - 1]; cover.add(nref); spill++;
              }
            }
            // o co nen mau + chu tran: keo dai nen den het cac o trong lien tiep (nhu o gop)
            if (st.bg && spill > 1) {
              while (c + spill <= d.maxCol) {
                const nref = U_.ref(c + spill, r); const nc = d.cells[nref]; const ns = sh.styleObj(nref);
                if (cover.has(nref) || spans[nref] || (nc && nc.v !== undefined && nc.v !== null && nc.v !== '') || (ns && ns.bg && ns.bg !== st.bg)) break;
                avail += d.cols[c + spill - 1]; cover.add(nref); spill++;
              }
            }
            // tieu de / dong ghi chu qua dai: thu nho chu cho vua thay vi bi cat
            if (wText > avail && (sp || spill > 1)) fscale = Math.max(0.6, avail / wText);
          }
          const td = document.createElement('td'); td.dataset.ref = ref;
          if (sp) { if (sp.cs > 1) td.colSpan = sp.cs; if (sp.rs > 1) td.rowSpan = sp.rs; }
          else if (spill > 1) td.colSpan = spill;
          const c2 = sp ? sp.q.c2 : c + spill - 1, r2 = sp ? sp.q.r2 : r;
          // vien: chi ve phai/duoi (+ trai/tren o bien) de khong bi ve doi
          const R = bd(c2, r, 'r') || bd(c2 + 1, r, 'l'), B = bd(c, r2, 'b') || bd(c, r2 + 1, 't');
          const L = c === 1 ? bd(c, r, 'l') : null, T = r === 1 ? bd(c, r, 't') : null;
          if (R) td.style.borderRight = bdCss(R); if (B) td.style.borderBottom = bdCss(B);
          if (L) td.style.borderLeft = bdCss(L); if (T) td.style.borderTop = bdCss(T);
          if (st.bg) td.style.background = st.bg;
          td.style.fontFamily = '"' + (st.fn || 'Times New Roman') + '", "Times New Roman", serif';
          td.style.fontSize = (px * fscale).toFixed(1) + 'px';
          if (st.fg) td.style.color = st.fg;
          if (st.b) td.style.fontWeight = '700'; if (st.i) td.style.fontStyle = 'italic'; if (st.u) td.style.textDecoration = 'underline';
          td.style.textAlign = ha === 'centerContinuous' ? 'center' : ha;
          td.style.verticalAlign = st.va === 'center' ? 'middle' : (st.va || 'bottom');
          if (st['in']) td.style.paddingLeft = (3 + st['in'] * 9) + 'px';
          if (st.wr) td.classList.add('wr');
          const isErr = typeof v === 'string' && /^#(REF|VALUE|DIV|NAME|CYCLE|N\/A)/.test(v);
          if (isErr) td.classList.add('err');
          const inner = document.createElement('div'); inner.className = 'c';
          if (r <= sticky) {
            inner.style.height = Math.max(8, d.rows[r - 1] - 1) + 'px'; inner.style.overflow = 'hidden'; inner.style.display = 'flex';
            inner.style.alignItems = st.va === 'center' ? 'center' : (st.va === 'top' ? 'flex-start' : 'flex-end');
            inner.style.justifyContent = ha === 'center' || ha === 'centerContinuous' ? 'center' : (ha === 'right' ? 'flex-end' : 'flex-start');
          }
          if (cell && cell.l && U_.isHttpUrl(cell.l)) {
            const a = document.createElement('a'); a.href = cell.l; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = text; inner.appendChild(a);
          } else if (cell && cell.l && /^#(sum|all|m:\d{6})$/.test(cell.l)) {                       // the thang: lien ket noi bo
            const a = document.createElement('a'); a.href = '#'; a.className = 'ilink'; a.dataset.go = cell.l.slice(1); a.textContent = text; inner.appendChild(a);
            if (this.activeGo && cell.l === '#' + this.activeGo) td.classList.add('chip-on');
          } else inner.textContent = text;
          td.appendChild(inner);
          if (q && text.toLowerCase().indexOf(q) >= 0) td.classList.add('hit');
          if (r <= sticky) { td.classList.add('stk'); td.style.top = tops[r] + 'px'; if (!st.bg) td.style.background = '#fff'; }
          if (this.sel === ref) td.classList.add('sel');
          tr.appendChild(td);
        }
        table.appendChild(tr);
      }
      this.zoomer.innerHTML = ''; this.zoomer.appendChild(table); this.table = table;
      this.zoomer.style.zoom = String(this.zoom);
    }

    _measure(text, font) {
      if (!this._cv) this._cv = document.createElement('canvas').getContext('2d');
      this._cv.font = font; return this._cv.measureText(text).width;
    }
    contentWidth() { return this.sheet ? this.sheet.d.cols.reduce((a, b) => a + b, 0) : 0; }

    td(ref) { return this.zoomer.querySelector('td[data-ref="' + ref + '"]'); }

    select(ref, scroll) {
      if (this.editing) this.commit();
      const old = this.sel && this.td(this.sel); if (old) old.classList.remove('sel');
      this.sel = ref; const el = ref && this.td(ref);
      if (el) { el.classList.add('sel'); if (scroll) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      if (this.opt.onSelect) this.opt.onSelect(ref);
    }

    _refOf(e) { const td = e.target.closest && e.target.closest('td'); return td && td.dataset ? td.dataset.ref : null; }
    _click(e) {
      const a = e.target.closest('a');
      if (a) { if (a.dataset && a.dataset.go !== undefined) { e.preventDefault(); if (this.opt.onGo) this.opt.onGo(a.dataset.go); } return; }
      if (e.target.closest('textarea')) return;
      const ref = this._refOf(e); if (ref) this.select(ref);
    }
    _dbl(e) { if (e.target.closest('a')) return; const ref = this._refOf(e); if (ref && this.opt.canEdit && this.opt.canEdit()) this.beginEdit(ref); }
    _ctx(e) {
      if (!(this.opt.canEdit && this.opt.canEdit())) return;
      const ref = this._refOf(e); if (!ref) return;
      e.preventDefault(); this.select(ref);
      if (this.opt.onContext) this.opt.onContext(ref, e.clientX, e.clientY);
    }
    _key(e) {
      if (this.editing) return;
      const editable = this.opt.canEdit && this.opt.canEdit();
      if (!this.sel) return;
      const p = U.parseRef(this.sel); const d = this.sheet.d;
      let nc = p.c, nr = p.r, hit = true;
      if (e.key === 'ArrowDown') nr = Math.min(d.maxRow, p.r + 1);
      else if (e.key === 'ArrowUp') nr = Math.max(1, p.r - 1);
      else if (e.key === 'ArrowLeft') nc = Math.max(1, p.c - 1);
      else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) nc = Math.min(d.maxCol, p.c + 1);
      else if (e.key === 'Tab' && e.shiftKey) nc = Math.max(1, p.c - 1);
      else hit = false;
      if (hit) { e.preventDefault(); let ref = U.ref(nc, nr); if (!this.td(ref)) ref = this._nearestVisible(nc, nr); if (ref) this.select(ref, true); return; }
      if (!editable) return;
      if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); this.beginEdit(this.sel); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (this.opt.onCommit) this.opt.onCommit(this.sel, ''); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); this.beginEdit(this.sel, e.key); }
    }
    _nearestVisible(c, r) {
      // o bi gop: tim o goc chua no
      for (const m of this.sheet.d.merges) { const q = U.parseRange(m); if (c >= q.c1 && c <= q.c2 && r >= q.r1 && r <= q.r2) return U.ref(q.c1, q.r1); }
      return null;
    }

    rawText(ref) {
      const cell = this.sheet.cell(ref); if (!cell) return '';
      if (cell.f !== undefined) return cell.f;
      const v = cell.v; if (v === undefined || v === null) return '';
      const st = this.sheet.styleObj(ref);
      if (typeof v === 'number') return st && U.isDateNf(st.nf) ? U.fmtDate(v) : String(Math.round(v * 1e9) / 1e9);
      return String(v);
    }

    beginEdit(ref, initial) {
      const td = this.td(ref); if (!td) return;
      if (this.editing) this.commit();
      const ta = document.createElement('textarea'); ta.className = 'xl-editor';
      ta.value = initial !== undefined ? initial : this.rawText(ref);
      td.classList.add('editing'); td.innerHTML = ''; td.appendChild(ta);
      this.editing = { ref, td, ta, orig: this.rawText(ref) };
      ta.focus(); if (initial === undefined) ta.select(); else ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); const p = U.parseRef(ref); this.commit(); this._moveDown(p); }
        else if (e.key === 'Escape') { e.preventDefault(); this.cancel(); }
        else if (e.key === 'Tab') { e.preventDefault(); const p = U.parseRef(ref); this.commit(); const n = U.ref(Math.min(this.sheet.d.maxCol, p.c + 1), p.r); if (this.td(n)) this.select(n, true); this.scroller.focus(); }
      });
      ta.addEventListener('blur', () => { if (this.editing && this.editing.ta === ta) this.commit(); });
    }
    _moveDown(p) { const n = U.ref(p.c, Math.min(this.sheet.d.maxRow, p.r + 1)); if (this.td(n)) this.select(n, true); this.scroller.focus(); }
    cancel() { if (!this.editing) return; this.editing = null; this.render(); this.scroller.focus(); }
    commit() {
      const e = this.editing; if (!e) return; this.editing = null;
      const text = e.ta.value;
      if (text === e.orig) { this.render(); return; }
      if (this.opt.onCommit) this.opt.onCommit(e.ref, text); else this.render();
    }
    setQuery(q) { this.query = q || ''; }
    firstHit() { return this.zoomer.querySelector('td.hit'); }
    hits() { return Array.prototype.slice.call(this.zoomer.querySelectorAll('td.hit')); }
  }
  CN.grid = { Grid };
})(globalThis);
