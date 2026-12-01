/* Dieu phoi: dang nhap, phan quyen, hien thi 4 tab, sua truc tiep (admin), luu len Firestore */
(function (g) {
  'use strict';
  const CN = g.CN, U = CN.util, M = CN.model, OPS = M.ops;
  const $ = (id) => document.getElementById(id);

  const TABS = [
    { id: 'phai_thu', name: 'PHẢI THU', color: '#1F4E79' },
    { id: 'phai_tra', name: 'PHẢI TRẢ', color: '#C55A11' },
    { id: 'tong_hop', name: 'TỔNG HỢP', color: '#548235' },
    { id: 'lich_su', name: 'LỊCH SỬ THANH TOÁN', color: '#7F6000' }
  ];
  const S = { store: null, user: null, role: null, book: null, revs: {}, meta: {}, active: 'phai_thu', edit: false, undo: [], grid: null, busy: 0, chain: Promise.resolve(), unsub: null, hitIdx: -1, built: false };

  // ------------------------------------------------------------ tien ich DOM
  function h(tag, props) {
    const e = document.createElement(tag);
    if (props) for (const k of Object.keys(props)) {
      const v = props[k];
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : v);
    }
    for (let i = 2; i < arguments.length; i++) {
      const list = Array.isArray(arguments[i]) ? arguments[i] : [arguments[i]];
      for (const c of list) { if (c === null || c === undefined || c === false) continue; e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }
    }
    return e;
  }
  function toast(msg, kind) {
    const t = h('div', { class: 'toast ' + (kind || ''), text: msg });
    $('toasts').appendChild(t); setTimeout(() => t.classList.add('out'), 3800); setTimeout(() => t.remove(), 4400);
  }
  function showScreen(name, text) {
    for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== 'screen-' + name;
    $('app').hidden = name !== 'app';
    if (name === 'loading' && text) $('loading-text').textContent = text;
    if (name === 'denied') $('denied-email').textContent = S.user ? S.user.email : '';
  }
  function modal(title, body, buttons, opt) {
    const root = $('modal-root'); closeModal();
    const box = h('div', { class: 'modal' + (opt && opt.wide ? ' wide' : '') }, h('div', { class: 'modal-h' }, h('span', { text: title }), h('button', { class: 'x', title: 'Đóng', onclick: closeModal, text: '×' })), h('div', { class: 'modal-b' }, body),
      h('div', { class: 'modal-f' }, (buttons || []).map((b) => h('button', { class: 'btn ' + (b.cls || ''), onclick: b.onclick, text: b.text }))));
    const bg = h('div', { class: 'modal-bg', onmousedown: (e) => { if (e.target === bg) closeModal(); } }, box);
    root.appendChild(bg);
    const first = box.querySelector('input,select,textarea'); if (first) first.focus();
    return box;
  }
  function closeModal() { $('modal-root').innerHTML = ''; }
  function confirmBox(title, msg, okText, onOk, danger) {
    modal(title, h('p', { class: 'pre', text: msg }), [{ text: 'Hủy', onclick: closeModal }, { text: okText || 'Đồng ý', cls: danger ? 'danger' : 'primary', onclick: () => { closeModal(); onOk(); } }]);
  }
  const fmtTs = (ms) => { if (!ms) return ''; const d = new Date(ms); const p = (n) => (n < 10 ? '0' : '') + n; return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };

  // ------------------------------------------------------------ khoi dong / dang nhap
  async function boot() {
    const cfg = g.CN_CONFIG || {};
    $('btn-google').addEventListener('click', async () => { try { await S.store.signIn(); } catch (e) { $('login-err').textContent = 'Không đăng nhập được: ' + (e.message || e.code); } });
    for (const id of ['btn-logout', 'btn-logout2', 'btn-logout3']) { const b = $(id); if (b) b.addEventListener('click', () => S.store.signOut()); }
    if (cfg.mode === 'preview') S.store = CN.localStore;
    else if (!cfg.firebase || !cfg.firebase.apiKey || /YOUR_|^$/.test(cfg.firebase.apiKey)) { showScreen('setup'); return; }
    else S.store = CN.firebaseStore;
    try { await S.store.init(cfg); } catch (e) { $('login-err').textContent = 'Lỗi khởi tạo: ' + (e.message || e); showScreen('login'); return; }
    S.store.onAuth(onAuth);
  }
  async function onAuth(user) {
    teardown(); S.user = user;
    if (!user) { showScreen('login'); return; }
    showScreen('loading', 'Đang kiểm tra quyền truy cập…');
    try { S.role = await S.store.detectRole(); }
    catch (e) { $('login-err').textContent = 'Lỗi kết nối: ' + (e.message || e.code); showScreen('login'); return; }
    if (S.role === 'none') { showScreen('denied'); return; }
    startApp();
  }
  function teardown() {
    if (S.unsub) { try { S.unsub(); } catch (e) {} S.unsub = null; }
    S.book = null; S.revs = {}; S.meta = {}; S.undo = []; S.edit = false; S.built = false; S.busy = 0; S.chain = Promise.resolve(); S.role = null;
    $('host').innerHTML = ''; closeModal(); hideMenu();
  }

  function startApp() {
    $('who-email').textContent = S.user.email;
    $('who-role').textContent = S.role === 'admin' ? 'Admin' : 'Chỉ xem';
    $('who-role').className = 'badge ' + (S.role === 'admin' ? 'admin' : 'view');
    $('adminbar').hidden = S.role !== 'admin';
    document.body.classList.toggle('is-admin', S.role === 'admin');
    showScreen('app');
    $('host').innerHTML = '<div class="empty">Đang tải dữ liệu…</div>';
    S.unsub = S.store.subscribe(onData, (e) => { toast('Mất kết nối dữ liệu: ' + (e.message || e.code), 'err'); });
  }

  // ------------------------------------------------------------ nhan du lieu
  function onData(map) {
    const have = TABS.filter((t) => map[t.id]);
    if (!have.length) { S.book = null; renderEmpty(); return; }
    let changed = false;
    if (!S.book) { S.book = new M.Book(); changed = true; }
    for (const t of have) {
      const d = map[t.id];
      if (S.book.sheets[t.id] && (S.revs[t.id] || 0) >= d.rev) continue;
      if (S.busy && S.book.sheets[t.id]) continue;          // dang luu: ban ghi vong ve se co cung rev
      try { S.book.sheets[t.id] = new M.Sheet(JSON.parse(d.json)); S.revs[t.id] = d.rev; changed = true; } catch (e) { toast('Dữ liệu tab ' + t.name + ' bị lỗi định dạng', 'err'); }
    }
    let last = null; for (const t of have) { const d = map[t.id]; if (!last || (d.updatedAt || 0) > (last.updatedAt || 0)) last = d; }
    S.meta = last ? { at: last.updatedAt, by: last.updatedBy } : {};
    renderMeta();
    if (!changed) return;
    if (!S.built) buildApp(); else { if (S.grid && S.grid.editing) S.grid.cancel(); renderGrid(true); }
  }
  function renderEmpty() {
    S.built = false; const host = $('host'); host.innerHTML = '';
    if (S.role === 'admin') {
      host.appendChild(h('div', { class: 'empty' }, h('h2', { text: 'Chưa có dữ liệu công nợ' }), h('p', { text: 'Bấm nút dưới để nhập file CONG_NO_WEB_SEED.json (xuất từ file Excel công nợ).' }), h('button', { class: 'btn primary', onclick: openImport, text: '⬆️ Nhập dữ liệu từ file' })));
    } else host.appendChild(h('div', { class: 'empty' }, h('h2', { text: 'Chưa có dữ liệu' }), h('p', { text: 'Admin chưa nhập dữ liệu công nợ lên hệ thống.' })));
  }

  // ------------------------------------------------------------ giao dien chinh
  function buildApp() {
    S.built = true;
    const host = $('host'); host.innerHTML = '';
    S.grid = new CN.grid.Grid(host, {
      canEdit: () => S.role === 'admin' && S.edit,
      onSelect: (ref) => { $('cellref').textContent = ref || ''; updateAdminButtons(); },
      onCommit: onCellCommit,
      onContext: showMenu
    });
    if (!TABS.some((t) => t.id === S.active && S.book.sheets[t.id])) S.active = TABS.find((t) => S.book.sheets[t.id]).id;
    $('zoom').value = loadZoom();
    renderTabs(); renderGrid(false); updateAdminButtons();
  }
  function renderTabs() {
    const bar = $('tabs'); bar.innerHTML = '';
    for (const t of TABS) {
      if (!S.book.sheets[t.id]) continue;
      bar.appendChild(h('button', { class: 'tab' + (t.id === S.active ? ' active' : ''), style: '--tc:' + t.color, onclick: () => switchTab(t.id), text: t.name }));
    }
  }
  function switchTab(id) { if (S.grid && S.grid.editing) S.grid.commit(); S.active = id; S.hitIdx = -1; S.grid.sel = null; $('cellref').textContent = ''; renderTabs(); renderGrid(false); updateAdminButtons(); }
  function cur() { return S.book.sheets[S.active]; }
  function renderGrid(keep) { S.grid.setQuery($('search').value.trim()); S.grid.sheet = cur(); applyZoom(); S.grid.setSheet(cur(), keep); markHits(false); }
  function applyZoom() {
    const v = $('zoom').value; let z = 1;
    if (v === 'fit') { const w = S.grid.contentWidth(); z = w ? Math.max(0.55, Math.min(1.1, (S.grid.scroller.clientWidth - 2) / w)) : 1; }
    else z = parseFloat(v) || 1;
    S.grid.setZoom(z);
  }
  function renderMeta() {
    $('meta').textContent = S.meta.at ? 'Cập nhật: ' + fmtTs(S.meta.at) + (S.meta.by ? ' · ' + S.meta.by : '') : '';
  }
  function setSave(state, text) { const e = $('savestate'); e.className = 'savestate ' + state; e.textContent = text; }

  // ------------------------------------------------------------ tim kiem / zoom
  function markHits(go) {
    const hits = S.grid.hits();
    $('hitcount').textContent = $('search').value.trim() ? hits.length + ' kết quả' : '';
    for (const e of hits) e.classList.remove('cur');
    if (go && hits.length) { S.hitIdx = (S.hitIdx + 1) % hits.length; const e = hits[S.hitIdx]; e.classList.add('cur'); e.scrollIntoView({ block: 'center', inline: 'nearest' }); }
  }
  function loadZoom() { let z = 'fit'; try { const t = localStorage.getItem('cn_zoom'); if (t && /^(fit|[0-9.]+)$/.test(t)) z = t; } catch (e) {} if (!Array.prototype.some.call($('zoom').options, (o) => o.value === z)) z = 'fit'; return z; }

  // ------------------------------------------------------------ luu (admin)
  function pushUndo(ids) { S.undo.push({ snap: S.book.snapshot(ids), tab: S.active }); if (S.undo.length > 20) S.undo.shift(); updateAdminButtons(); }
  function save(ids) {
    ids = Array.from(new Set(ids)); S.busy++; setSave('saving', 'Đang lưu…');
    const job = S.chain.then(async () => {
      const ch = {}; for (const id of ids) ch[id] = { json: JSON.stringify(S.book.sheets[id].d), baseRev: S.revs[id] || 0 };
      const out = await S.store.save(ch);
      for (const id of Object.keys(out)) S.revs[id] = out[id];
    });
    S.chain = job.catch(() => {});
    return job.then(() => { S.busy--; if (!S.busy) { setSave('ok', 'Đã lưu'); } }, async (e) => {
      S.busy--;
      if (e && e.code === 'conflict') { toast('Dữ liệu vừa được thay đổi ở nơi khác — đang tải lại bản mới nhất.', 'err'); await reloadAll(); }
      else { toast('Lưu thất bại: ' + (e.message || e.code) + '. Thay đổi chưa được ghi lên máy chủ.', 'err'); setSave('err', 'Lỗi lưu'); }
    });
  }
  async function reloadAll() {
    try {
      const map = await S.store.fetchAll(); S.book = null; S.revs = {}; S.undo = []; S.built = false; S.busy = 0; S.chain = Promise.resolve(); onData(map); setSave('ok', 'Đã tải lại');
    } catch (e) { toast('Không tải lại được: ' + (e.message || e.code), 'err'); }
  }

  // ------------------------------------------------------------ sua o
  function afterCellEdit(sh, ref) {
    const p = U.parseRef(ref);
    if ((S.active === 'phai_thu' || S.active === 'phai_tra') && p.c === 11) {      // cot K: trang thai
      const v = sh.str(ref);
      if ((v === OPS.PAID || v === OPS.UNPAID) && typeof sh.value('A' + p.r) === 'number') OPS.restyleByStatus(sh, p.r);
    }
  }
  function onCellCommit(ref, text) {
    const sh = cur(); pushUndo([S.active]);
    try { sh.setInput(ref, text); afterCellEdit(sh, ref); }
    catch (e) { S.undo.pop(); toast(e.message, 'err'); renderGrid(true); return; }
    renderGrid(true); save([S.active]);
  }
  function doEdit(ids, fn, okMsg) {
    pushUndo(ids);
    try { const r = fn(); renderGrid(true); save(ids); if (okMsg) toast(okMsg); return r; }
    catch (e) { const u = S.undo.pop(); if (u) S.book.restore(u.snap); toast(e.message, 'err'); renderGrid(true); updateAdminButtons(); }
  }
  function undo() {
    const u = S.undo.pop(); if (!u) return;
    S.book.restore(u.snap); const ids = Object.keys(u.snap);
    if (ids.indexOf(S.active) < 0 && u.tab) S.active = u.tab;
    renderTabs(); renderGrid(true); save(ids); updateAdminButtons(); toast('Đã hoàn tác');
  }

  // ------------------------------------------------------------ menu chuot phai
  function hideMenu() { const m = $('menu'); m.hidden = true; m.innerHTML = ''; }
  function showMenu(ref, x, y) {
    const sh = cur(), p = U.parseRef(ref), sid = S.active;
    const debt = sid === 'phai_thu' || sid === 'phai_tra';
    const dataRow = debt && typeof sh.value('A' + p.r) === 'number' && sh.value('A' + p.r) < 5000 && sh.str('B' + p.r) !== '';
    const items = [['✏️  Sửa ô ' + ref, () => S.grid.beginEdit(ref)], ['🔗  Gắn / sửa liên kết…', () => linkDialog(ref)]];
    if (dataRow) {
      items.push(['✅  Đánh dấu đã thanh toán…', () => payDialog(p.r)]);
      items.push(['🎨  Tô lại dòng theo trạng thái', () => doEdit([sid], () => { if (!OPS.restyleByStatus(sh, p.r)) throw new Error('Không tìm thấy dòng mẫu cùng trạng thái'); }, 'Đã tô lại dòng ' + p.r)]);
    }
    items.push(null);
    items.push(['⬆️  Chèn dòng phía trên', () => doEdit([sid], () => { OPS.insertRowAbove(sh, p.r); }, 'Đã chèn dòng')]);
    items.push(['⬇️  Chèn dòng phía dưới', () => doEdit([sid], () => { OPS.insertRowBelow(sh, p.r); }, 'Đã chèn dòng')]);
    items.push(['🗑️  Xóa dòng ' + p.r, () => confirmBox('Xóa dòng ' + p.r, 'Xóa hẳn dòng ' + p.r + ' của tab ' + sh.name + '?\nCó thể bấm "Hoàn tác" ngay sau đó.', 'Xóa dòng', () => doEdit([sid], () => { OPS.deleteRow(sh, p.r); S.grid.sel = null; }, 'Đã xóa dòng'), true)]);
    const m = $('menu'); m.innerHTML = '';
    for (const it of items) {
      if (!it) { m.appendChild(h('div', { class: 'sep' })); continue; }
      m.appendChild(h('button', { onclick: () => { hideMenu(); it[1](); }, text: it[0] }));
    }
    m.hidden = false;
    const w = m.offsetWidth, hh = m.offsetHeight;
    m.style.left = Math.max(4, Math.min(x, window.innerWidth - w - 6)) + 'px';
    m.style.top = Math.max(4, Math.min(y, window.innerHeight - hh - 6)) + 'px';
  }

  function linkDialog(ref) {
    const sh = cur(); const cell = sh.cell(ref);
    const inp = h('input', { type: 'url', placeholder: 'https://drive.google.com/…', value: (cell && cell.l) || '' });
    modal('Liên kết của ô ' + ref, h('div', { class: 'form' }, h('label', { text: 'Địa chỉ (http/https). Để trống để gỡ liên kết.' }), inp), [
      { text: 'Hủy', onclick: closeModal },
      { text: 'Lưu', cls: 'primary', onclick: () => {
        const v = inp.value.trim();
        if (v && !U.isHttpUrl(v)) { toast('Chỉ chấp nhận liên kết http:// hoặc https://', 'err'); return; }
        closeModal();
        doEdit([S.active], () => { const c = sh.ensure(ref); if (v) { c.l = v; if (c.v === undefined) c.v = '📄 Xem hóa đơn'; } else delete c.l; sh.cleanup(ref); }, v ? 'Đã gắn liên kết' : 'Đã gỡ liên kết');
      } }]);
  }

  // ------------------------------------------------------------ danh dau da thanh toan
  function payDialog(row) {
    const sid = S.active; const sh = cur();
    if (!(sid === 'phai_thu' || sid === 'phai_tra') || typeof sh.value('A' + row) !== 'number' || sh.str('B' + row) === '') { toast('Hãy chọn một dòng công nợ ở tab PHẢI THU hoặc PHẢI TRẢ', 'err'); return; }
    const total = sh.num('G' + row), paid = sh.num('H' + row), remain = total - paid; const isAR = sid === 'phai_thu';
    if (sh.str('K' + row) === OPS.PAID && remain < 1) { toast('Dòng này đã thanh toán đủ', 'err'); return; }
    const today = new Date(); const p2 = (n) => (n < 10 ? '0' : '') + n;
    const f = {
      date: h('input', { type: 'date', value: today.getFullYear() + '-' + p2(today.getMonth() + 1) + '-' + p2(today.getDate()) }),
      amount: h('input', { type: 'text', inputmode: 'numeric', value: U.vnMoney(remain) }),
      method: h('select', null, ['Chuyển khoản', 'Tiền mặt', 'Bù trừ công nợ'].map((x) => h('option', { value: x, text: x }))),
      bank: h('input', { type: 'text', value: 'MB Bank' }),
      doc: h('input', { type: 'text', placeholder: 'Số chứng từ / UNC (nếu có)' }),
      note: h('input', { type: 'text', placeholder: 'Để trống = ghi chú tự động' })
    };
    const row2 = (label, el) => h('div', { class: 'frow' }, h('label', { text: label }), el);
    const info = h('div', { class: 'info' }, h('b', { text: sh.str('B' + row) }), ' · ' + (isAR ? 'Phải thu' : 'Phải trả') + ' · Tổng ' + U.vnMoney(total) + 'đ · Đã TT ' + U.vnMoney(paid) + 'đ · ', h('b', { text: 'Còn lại ' + U.vnMoney(remain) + 'đ' }));
    modal('Đánh dấu đã thanh toán — dòng ' + row, h('div', { class: 'form' }, info,
      row2('Ngày thanh toán', f.date), row2('Số tiền (VNĐ)', f.amount), row2('Phương thức', f.method), row2('Ngân hàng', f.bank), row2('Số chứng từ', f.doc), row2('Ghi chú LỊCH SỬ', f.note),
      h('p', { class: 'hint', text: 'Hệ thống tự cập nhật: dòng công nợ (đã TT, ngày TT, trạng thái, màu), TỔNG HỢP và thêm 1 dòng vào LỊCH SỬ THANH TOÁN. Số tiền nhỏ hơn "còn lại" = thanh toán một phần.' })), [
      { text: 'Hủy', onclick: closeModal },
      { text: 'Xác nhận đã thanh toán', cls: 'primary', onclick: () => {
        const d = f.date.value.split('-'); if (d.length !== 3) { toast('Chọn ngày thanh toán', 'err'); return; }
        const date = U.dateToSerial(new Date(+d[0], +d[1] - 1, +d[2]));
        const amt = U.parseInput(f.amount.value, { numeric: true }).v;
        if (typeof amt !== 'number' || !(amt > 0)) { toast('Số tiền không hợp lệ', 'err'); return; }
        closeModal();
        let res;
        pushUndo(['phai_thu', 'phai_tra', 'tong_hop', 'lich_su']);
        try {
          res = OPS.markPaid(S.book, { sheetId: sid, row, date, amount: amt, method: f.method.value, bank: f.bank.value.trim(), doc: f.doc.value.trim(), note: f.note.value.trim() });
        } catch (e) { const u = S.undo.pop(); if (u) S.book.restore(u.snap); toast(e.message, 'err'); renderGrid(true); updateAdminButtons(); return; }
        renderTabs(); renderGrid(true); save(res.changed);
        toast(res.full ? 'Đã đánh dấu thanh toán đủ. Đã cập nhật TỔNG HỢP và LỊCH SỬ.' : 'Đã ghi nhận thanh toán một phần.');
      } }]);
  }

  // ------------------------------------------------------------ nguoi xem
  async function openViewers() {
    const list = h('div', { class: 'vlist', text: 'Đang tải…' });
    const inp = h('input', { type: 'email', placeholder: 'email@gmail.com', autocomplete: 'off' });
    async function refresh() {
      try {
        const v = await S.store.listViewers(); list.innerHTML = '';
        if (!v.length) list.appendChild(h('p', { class: 'hint', text: 'Chưa có người xem nào. Chỉ admin truy cập được.' }));
        for (const x of v) list.appendChild(h('div', { class: 'vrow' }, h('span', { text: x.email }), h('button', { class: 'btn small danger', onclick: () => confirmBox('Gỡ quyền xem', 'Gỡ quyền xem của ' + x.email + '?', 'Gỡ quyền', async () => { try { await S.store.removeViewer(x.email); toast('Đã gỡ ' + x.email); } catch (e) { toast(e.message, 'err'); } openViewers(); }, true), text: 'Gỡ' })));
      } catch (e) { list.textContent = 'Không tải được danh sách: ' + (e.message || e.code); }
    }
    modal('Người được xem công nợ', h('div', { class: 'form' },
      h('p', { class: 'hint', text: 'Chỉ những email Google dưới đây (và admin) đăng nhập xem được dữ liệu. Họ chỉ có quyền xem, không sửa được.' }),
      h('div', { class: 'vadd' }, inp, h('button', { class: 'btn primary', onclick: async () => { const v = inp.value.trim(); if (!v) return; try { await S.store.addViewer(v); inp.value = ''; toast('Đã thêm ' + v.toLowerCase()); refresh(); } catch (e) { toast(e.message || e.code, 'err'); } }, text: 'Thêm' })), list),
      [{ text: 'Đóng', onclick: closeModal }]);
    refresh();
  }

  // ------------------------------------------------------------ nhap / sao luu
  function openImport() {
    const file = h('input', { type: 'file', accept: '.json,application/json' });
    modal('Nhập dữ liệu từ file JSON', h('div', { class: 'form' }, h('p', { class: 'hint', text: 'Chọn file CONG_NO_WEB_SEED.json (hoặc file sao lưu). Dữ liệu hiện có trên hệ thống sẽ bị GHI ĐÈ.' }), file), [
      { text: 'Hủy', onclick: closeModal },
      { text: 'Nhập và ghi đè', cls: 'danger', onclick: async () => {
        const f = file.files[0]; if (!f) { toast('Chọn file trước', 'err'); return; }
        try {
          const seed = JSON.parse(await f.text());
          if (!seed || !seed.sheets) throw new Error('File không đúng định dạng');
          const need = TABS.map((t) => t.id).filter((id) => !seed.sheets[id]);
          if (need.length) throw new Error('Thiếu tab: ' + need.join(', '));
          const bk = M.Book.fromSeed(seed);
          const ch = {}; for (const t of TABS) ch[t.id] = { json: JSON.stringify(bk.sheets[t.id].d), baseRev: S.revs[t.id] || 0 };
          closeModal(); setSave('saving', 'Đang nhập…');
          let out;
          try { out = await S.store.save(ch); }
          catch (e) {
            if (e.code === 'conflict') { const cur2 = await S.store.fetchAll(); for (const t of TABS) ch[t.id].baseRev = cur2[t.id] ? cur2[t.id].rev : 0; out = await S.store.save(ch); } else throw e;
          }
          S.book = bk; S.revs = out; S.undo = []; S.built = false; setSave('ok', 'Đã nhập'); buildApp(); toast('Đã nhập dữ liệu thành công');
        } catch (e) { toast('Nhập thất bại: ' + (e.message || e.code), 'err'); setSave('err', 'Lỗi'); }
      } }]);
  }
  function backup() {
    if (!S.book) return;
    const blob = new Blob([JSON.stringify(S.book.toBackup())], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'cong-no-backup-' + new Date().toISOString().slice(0, 10) + '.json' });
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Đã tải file sao lưu (chứa số liệu công nợ — cất giữ cẩn thận)');
  }

  function updateAdminButtons() {
    if (S.role !== 'admin') return;
    $('btn-edit').classList.toggle('on', S.edit);
    $('btn-edit').textContent = S.edit ? '✏️ Đang bật chế độ sửa' : '✏️ Bật chế độ sửa';
    document.body.classList.toggle('editing', S.edit);
    $('btn-undo').disabled = !S.undo.length;
    $('adminbar').classList.toggle('on', S.edit);
    for (const id of ['btn-pay', 'btn-viewers', 'btn-backup', 'btn-import']) $(id).disabled = !S.built && id !== 'btn-import';
  }

  // ------------------------------------------------------------ gan su kien
  function wire() {
    $('btn-edit').addEventListener('click', () => { if (!S.built) return; S.edit = !S.edit; if (!S.edit && S.grid.editing) S.grid.commit(); updateAdminButtons(); toast(S.edit ? 'Đã bật chế độ sửa: bấm đúp để sửa ô, chuột phải để chèn/xóa dòng' : 'Đã tắt chế độ sửa'); });
    $('btn-undo').addEventListener('click', undo);
    $('btn-pay').addEventListener('click', () => { const ref = S.grid && S.grid.sel; if (!ref) { toast('Bấm chọn một dòng công nợ trước', 'err'); return; } payDialog(U.parseRef(ref).r); });
    $('btn-viewers').addEventListener('click', openViewers);
    $('btn-backup').addEventListener('click', backup);
    $('btn-import').addEventListener('click', openImport);
    $('zoom').addEventListener('change', (e) => { applyZoom(); try { localStorage.setItem('cn_zoom', e.target.value); } catch (x) {} });
    let rt = null; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S.built && $('zoom').value === 'fit') applyZoom(); }, 150); });
    $('search').addEventListener('input', () => { S.hitIdx = -1; renderGrid(true); markHits(true); });
    $('search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); markHits(true); } });
    $('btn-print').addEventListener('click', () => window.print());
    document.addEventListener('mousedown', (e) => { if (!e.target.closest('#menu')) hideMenu(); });
    document.addEventListener('scroll', hideMenu, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { hideMenu(); if ($('modal-root').firstChild) closeModal(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && S.role === 'admin' && S.edit && !(e.target.closest && e.target.closest('textarea,input'))) { e.preventDefault(); undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && S.built) { e.preventDefault(); $('search').focus(); $('search').select(); }
    });
    window.addEventListener('beforeunload', (e) => { if (S.busy) { e.preventDefault(); e.returnValue = ''; } });
  }

  CN.app = { S, boot };
  document.addEventListener('DOMContentLoaded', () => { wire(); boot(); });
})(globalThis);
