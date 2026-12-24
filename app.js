/* Dieu phoi: dang nhap, phan quyen, hien thi 4 tab, sua truc tiep (admin), luu len Firestore */
(function (g) {
  'use strict';
  const CN = g.CN, U = CN.util, M = CN.model, OPS = M.ops, HX = CN.history;
  const $ = (id) => document.getElementById(id);

  const TABS = [
    { id: 'phai_thu', name: 'PHẢI THU', color: '#1F4E79' },
    { id: 'phai_tra', name: 'PHẢI TRẢ', color: '#C55A11' },
    { id: 'tong_hop', name: 'TỔNG HỢP', color: '#548235' },
    { id: 'lich_su', name: 'LỊCH SỬ THANH TOÁN', color: '#7F6000' },
    { id: 'chi_phi', name: 'Chi phí doanh nghiệp', color: '#7030A0', optional: true }   // tab thu 5: loi lai theo thang (cong thuc tham chieu TONG HOP da duoc quy ra gia tri khi xuat seed)
  ];
  const isKnownTab = (id) => TABS.some((t) => t.id === id);
  const tabList = () => (S.book ? TABS.filter((t) => S.book.sheets[t.id]) : []);
  // view: khoi dang hien cua cac tab co hang the thang o dau tab — chon bang the:
  //   LICH SU: 'sum' = tom tat, 'm:202612' = thang 12/2026; PHAI THU / PHAI TRA / TONG HOP: 'all' = tat ca (mac dinh), 'm:202612' = cac ky cua thang 12/2026
  const VIEW_DEFAULT = { lich_su: 'sum', phai_thu: 'all', phai_tra: 'all', tong_hop: 'all' };
  const S = { store: null, user: null, role: null, book: null, revs: {}, persisted: {}, meta: {}, active: 'phai_thu', edit: false, undo: [], grid: null, busy: 0, chain: Promise.resolve(), unsub: null, hitIdx: -1, built: false, view: Object.assign({}, VIEW_DEFAULT) };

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
    const box = h('div', { class: 'modal' + (opt && opt.wide ? ' wide' : '') + (opt && opt.xwide ? ' xwide' : '') }, h('div', { class: 'modal-h' }, h('span', { text: title }), h('button', { class: 'x', title: 'Đóng', onclick: closeModal, text: '×' })), h('div', { class: 'modal-b' }, body),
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
  const p2 = (n) => (n < 10 ? '0' : '') + n;
  const fmtTs = (ms) => { if (!ms) return ''; const d = new Date(ms); return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  const fmtTsFull = (ms) => { if (!ms) return '(đang ghi…)'; const d = new Date(ms); return fmtTs(ms) + ':' + p2(d.getSeconds()); };
  const fmtDay = (ms) => { if (!ms) return 'Vừa xong'; const d = new Date(ms); return ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][d.getDay()] + ', ' + p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear(); };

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
    S.book = null; S.revs = {}; S.persisted = {}; S.meta = {}; S.undo = []; S.edit = false; S.built = false; S.busy = 0; S.chain = Promise.resolve(); S.role = null;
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
    const have = Object.keys(map).filter(isKnownTab);
    if (!have.length) { S.book = null; renderEmpty(); return; }
    let changed = false, newTab = false;
    if (!S.book) { S.book = new M.Book(); changed = true; }
    for (const id of have) {
      const d = map[id];
      if (!S.book.sheets[id]) newTab = true;
      if (S.book.sheets[id] && (S.revs[id] || 0) >= d.rev) continue;
      if (S.busy && S.book.sheets[id]) continue;          // dang luu: ban ghi vong ve se co cung rev
      try { const sh = new M.Sheet(JSON.parse(d.json)); S.book.sheets[id] = sh; S.revs[id] = d.rev; S.persisted[id] = JSON.stringify(sh.d); changed = true; } catch (e) { toast('Dữ liệu tab ' + tabInfo(id).name + ' bị lỗi định dạng', 'err'); }
    }
    let last = null; for (const id of have) { const d = map[id]; if (!last || (d.updatedAt || 0) > (last.updatedAt || 0)) last = d; }
    S.meta = last ? { at: last.updatedAt, by: last.updatedBy } : {};
    renderMeta();
    if (!changed) return;
    if (!S.built) buildApp(); else { if (S.grid && S.grid.editing) S.grid.cancel(); if (newTab) renderTabs(); renderGrid(true); }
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
      onContext: showMenu,
      onGo: (key) => { S.view[S.active] = key; S.hitIdx = -1; S.grid.sel = null; $('cellref').textContent = ''; renderGrid(false); }
    });
    const tl = tabList(); if (!tl.some((t) => t.id === S.active)) S.active = tl[0].id;
    $('zoom').value = loadZoom();
    renderTabs(); renderGrid(false); updateAdminButtons();
  }
  function renderTabs() {
    const bar = $('tabs'); bar.innerHTML = '';
    for (const t of tabList()) {
      bar.appendChild(h('button', { class: 'tab' + (t.id === S.active ? ' active' : ''), style: '--tc:' + t.color, onclick: () => switchTab(t.id), text: t.name }));
    }
  }
  function switchTab(id) { if (S.grid && S.grid.editing) S.grid.commit(); S.active = id; S.hitIdx = -1; S.grid.sel = null; $('cellref').textContent = ''; renderTabs(); renderGrid(false); updateAdminButtons(); }
  function cur() { return S.book.sheets[S.active]; }
  // Tab co hang the thang: chi hien khoi dang chon + hang tieu de/hang the (dong bang). Dang tim kiem thi hien tat ca de tim tren moi thang.
  //   LICH SU: 1 khoi (tom tat hoac 1 thang); PHAI THU / PHAI TRA / TONG HOP: 'all' = het, hoac cac ky cua 1 thang.
  function applyView() {
    const g = S.grid; g.rowFilter = null; g.activeGo = null;
    const sid = S.active; if (!VIEW_DEFAULT[sid]) return;
    const sh = cur(), lich = sid === 'lich_su', blocks = lich ? OPS.lsBlocks(sh) : OPS.kyBlocks(sh); if (!blocks.length) return;
    let key = S.view[sid];
    if (!blocks.some((x) => x.key === key)) key = lich ? blocks[0].key : 'all';
    S.view[sid] = key; g.activeGo = key;
    if (key === 'all' || $('search').value.trim()) return;
    const ranges = blocks.filter((x) => x.key === key);
    g.rowFilter = (r) => ranges.some((x) => r >= x.r && r <= x.to);
  }
  function renderGrid(keep) { S.grid.setQuery($('search').value.trim()); S.grid.sheet = cur(); applyView(); applyZoom(); S.grid.setSheet(cur(), keep); markHits(false); }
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
  // label = ten thao tac hien trong "Lich su sua". Trang thai cua cac tab duoc chup NGAY luc thao tac (khong doi den luc gui),
  // moi lan luu so voi ban da luu truoc do -> ghi 1 dong lich su (ngay gio, nguoi sua, tung o cu -> moi) CUNG GIAO DICH voi du lieu.
  function save(ids, label) {
    ids = Array.from(new Set(ids)); S.busy++; setSave('saving', 'Đang lưu…');
    const snaps = {}; for (const id of ids) snaps[id] = JSON.stringify(S.book.sheets[id].d);
    const job = S.chain.then(async () => {
      const changed = ids.filter((id) => S.persisted[id] !== snaps[id]);
      if (!changed.length) return;                                   // khong co gi khac ban da luu -> khong ghi
      const ch = {}; for (const id of changed) ch[id] = { json: snaps[id], baseRev: S.revs[id] || 0 };
      const entry = HX.makeEntry({ ids: changed, before: S.persisted, after: snaps, label: label || 'Chỉnh sửa' });
      const out = await S.store.save(ch, entry);
      for (const id of Object.keys(out)) { S.revs[id] = out[id]; S.persisted[id] = snaps[id]; }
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
      const map = await S.store.fetchAll(); S.book = null; S.revs = {}; S.persisted = {}; S.undo = []; S.built = false; S.busy = 0; S.chain = Promise.resolve(); onData(map); setSave('ok', 'Đã tải lại');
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
    renderGrid(true); save([S.active], 'Sửa ô ' + ref);
  }
  function doEdit(ids, fn, okMsg, label) {
    pushUndo(ids);
    try { const r = fn(); renderGrid(true); save(ids, label || okMsg || 'Chỉnh sửa'); if (okMsg) toast(okMsg); return r; }
    catch (e) { const u = S.undo.pop(); if (u) S.book.restore(u.snap); toast(e.message, 'err'); renderGrid(true); updateAdminButtons(); }
  }
  function undo() {
    const u = S.undo.pop(); if (!u) return;
    S.book.restore(u.snap); const ids = Object.keys(u.snap);
    if (ids.indexOf(S.active) < 0 && u.tab) S.active = u.tab;
    renderTabs(); renderGrid(true); save(ids, 'Hoàn tác'); updateAdminButtons(); toast('Đã hoàn tác');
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
      items.push(['🎨  Tô lại dòng theo trạng thái', () => doEdit([sid], () => { if (!OPS.restyleByStatus(sh, p.r)) throw new Error('Không tìm thấy dòng mẫu cùng trạng thái'); }, 'Đã tô lại dòng ' + p.r, 'Tô lại dòng ' + p.r + ' theo trạng thái')]);
    }
    items.push(null);
    items.push(['⬆️  Chèn dòng phía trên', () => doEdit([sid], () => { OPS.insertRowAbove(sh, p.r); }, 'Đã chèn dòng', 'Chèn dòng phía trên dòng ' + p.r)]);
    items.push(['⬇️  Chèn dòng phía dưới', () => doEdit([sid], () => { OPS.insertRowBelow(sh, p.r); }, 'Đã chèn dòng', 'Chèn dòng phía dưới dòng ' + p.r)]);
    items.push(['🗑️  Xóa dòng ' + p.r, () => confirmBox('Xóa dòng ' + p.r, 'Xóa hẳn dòng ' + p.r + ' của tab ' + sh.name + '?\nCó thể bấm "Hoàn tác" ngay sau đó.', 'Xóa dòng', () => doEdit([sid], () => { OPS.deleteRow(sh, p.r); S.grid.sel = null; }, 'Đã xóa dòng', 'Xóa dòng ' + p.r), true)]);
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
        doEdit([S.active], () => { const c = sh.ensure(ref); if (v) { c.l = v; if (c.v === undefined) c.v = '📄 Xem hóa đơn'; } else delete c.l; sh.cleanup(ref); }, v ? 'Đã gắn liên kết' : 'Đã gỡ liên kết', (v ? 'Gắn liên kết ô ' : 'Gỡ liên kết ô ') + ref);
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
      h('p', { class: 'hint', text: 'Hệ thống tự cập nhật: dòng công nợ (đã TT, ngày TT, trạng thái, màu), TỔNG HỢP và thêm 1 dòng vào khối tháng tương ứng của LỊCH SỬ (tháng mới tự có thẻ tháng mới). Số tiền nhỏ hơn "còn lại" = thanh toán một phần.' })), [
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
        S.view.lich_su = res.lichSuView;
        renderTabs(); renderGrid(true); save(res.changed, 'Đánh dấu đã thanh toán — ' + sh.str('B' + row) + (res.full ? '' : ' (một phần)'));
        const ml = 'tháng ' + OPS.lsKeyLabel(res.lichSuView);
        toast(res.full ? 'Đã đánh dấu thanh toán đủ. Đã cập nhật TỔNG HỢP và LỊCH SỬ (' + ml + ').' : 'Đã ghi nhận thanh toán một phần (LỊCH SỬ ' + ml + ').');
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
  // Dong bo tu Excel: chon file seed (xuat tu Excel) -> xem BANG SO SANH voi du lieu dang chay -> xac nhan moi ghi.
  function openImport() {
    const file = h('input', { type: 'file', accept: '.json,application/json' });
    modal('Đồng bộ từ file Excel (JSON)', h('div', { class: 'form' }, h('p', { class: 'hint', text: 'Chọn file CONG_NO_WEB_SEED.json (xuất từ file Excel công nợ) hoặc file sao lưu. Web sẽ so sánh với dữ liệu đang chạy và liệt kê TỪNG Ô thay đổi để anh kiểm tra trước khi ghi. Chưa ghi gì cho đến khi anh xác nhận.' }), file), [
      { text: 'Hủy', onclick: closeModal },
      { text: 'Xem thay đổi →', cls: 'primary', onclick: async () => {
        const f = file.files[0]; if (!f) { toast('Chọn file trước', 'err'); return; }
        try {
          const seed = JSON.parse(await f.text());
          if (!seed || !seed.sheets) throw new Error('File không đúng định dạng');
          const need = TABS.filter((t) => !t.optional).map((t) => t.id).filter((id) => !seed.sheets[id]);
          if (need.length) throw new Error('Thiếu tab: ' + need.join(', '));
          const bk = M.Book.fromSeed(seed);
          const after = {}, names = {}; for (const id of Object.keys(bk.sheets)) if (isKnownTab(id)) { after[id] = JSON.stringify(bk.sheets[id].d); names[id] = bk.sheets[id].name; }
          const order = TABS.map((t) => t.id);
          const ids = order.filter((id) => after[id] !== undefined && S.persisted[id] !== after[id]);
          const entry = ids.length ? HX.makeEntry({ ids, before: S.persisted, after, names, label: 'Đồng bộ từ file Excel (' + f.name + ')' }) : null;
          previewImport(bk, after, ids, entry);
        } catch (e) { toast('Đọc file thất bại: ' + (e.message || e.code), 'err'); }
      } }]);
  }
  function previewImport(bk, after, ids, entry) {
    if (!entry) { modal('Đồng bộ từ Excel', h('p', { text: '✅ File Excel và web đang KHỚP NHAU — không có gì cần cập nhật.' }), [{ text: 'Đóng', cls: 'primary', onclick: closeModal }]); return; }
    const first = !S.book;
    const body = h('div', null,
      h('div', { class: 'info' }, h('b', { text: first ? 'Nhập dữ liệu lần đầu' : 'Web sẽ được cập nhật theo file Excel' }), h('br'), entry.summary),
      first ? null : h('p', { class: 'hint', text: 'Bên dưới là các ô trên web SẼ BỊ ĐỔI. Nếu thấy thay đổi nào không phải do lần cập nhật Excel này (ví dụ dòng chỉ có trên web), bấm Hủy và kiểm tra lại.' }),
      first ? null : changeTable(HX.parseDetail(entry.detail), { max: 150 }));
    modal('Xem trước thay đổi', body, [
      { text: 'Hủy', onclick: closeModal },
      { text: 'Ghi đè lên web', cls: 'danger', onclick: () => { closeModal(); doImport(bk, after, ids, entry); } }], { xwide: true });
  }
  async function doImport(bk, after, ids, entry) {
    const mk = () => { const ch = {}; for (const id of ids) ch[id] = { json: after[id], baseRev: S.revs[id] || 0 }; return ch; };
    S.busy++; setSave('saving', 'Đang đồng bộ…');
    try {
      let out;
      try { out = await S.store.save(mk(), entry); }
      catch (e) {
        if (e.code !== 'conflict') throw e;
        const cur2 = await S.store.fetchAll(); for (const id of ids) S.revs[id] = cur2[id] ? cur2[id].rev : 0;
        out = await S.store.save(mk(), entry);
      }
      if (!S.book) S.book = bk; else for (const id of ids) S.book.sheets[id] = bk.sheets[id];
      for (const id of ids) { S.revs[id] = out[id]; S.persisted[id] = after[id]; }
      S.undo = []; S.built = false; setSave('ok', 'Đã đồng bộ'); buildApp(); toast('Đã đồng bộ từ Excel: ' + entry.summary.slice(0, 120));
    } catch (e) { toast('Đồng bộ thất bại: ' + (e.message || e.code), 'err'); setSave('err', 'Lỗi'); }
    finally { S.busy--; }
  }

  // ------------------------------------------------------------ lich su sua doi
  const tabInfo = (id) => TABS.find((t) => t.id === id) || { name: id, color: '#667' };
  const dash = (v) => (v === '' || v === undefined || v === null ? h('i', { class: 'nil', text: '(trống)' }) : String(v));
  // bang liet ke cac o thay doi (dung cho lich su va xem truoc dong bo)
  function changeTable(items, opt) {
    opt = opt || {}; const max = opt.max || 400;
    const direct = items.filter((x) => !x.d), derived = items.filter((x) => x.d);
    const wrap = h('div', { class: 'hist-wrap' });
    let showDerived = false;
    function draw() {
      wrap.innerHTML = '';
      const list = (showDerived ? items : direct); const shown = list.slice(0, max);
      const tb = h('tbody');
      for (const it of shown) {
        if (it.k === 'note') { tb.appendChild(h('tr', { class: 'note' }, h('td', { colspan: 6, text: '📝 ' + it.v }))); continue; }
        const ti = tabInfo(it.t); const chip = h('span', { class: 'chip', style: 'background:' + ti.color, text: ti.name });
        const tr = h('tr', { class: it.d ? 'der' : '' });
        if (it.k === 'add' || it.k === 'del' || it.k === 'fmt') {
          const ico = it.k === 'add' ? '➕ Thêm dòng' : it.k === 'del' ? '➖ Xóa dòng' : '🎨 Đổi màu/định dạng dòng';
          tr.appendChild(h('td', null, chip)); tr.appendChild(h('td', { class: 'r', text: it.r }));
          tr.appendChild(h('td', { colspan: 4, class: it.k }, h('b', { text: ico + (it.l ? ': ' + it.l : '') }), it.v ? h('div', { class: 'rv', text: it.v }) : null));
        } else {
          tr.appendChild(h('td', null, chip)); tr.appendChild(h('td', { class: 'r', text: it.r }));
          tr.appendChild(h('td', { text: it.l || '' })); tr.appendChild(h('td', { class: 'col', text: (it.h || '') + (it.h ? ' (' + it.c + ')' : it.c) + (it.kind === 'link' ? ' · liên kết' : it.kind === 'f' ? ' · công thức' : '') }));
          tr.appendChild(h('td', { class: 'old' }, dash(it.o))); tr.appendChild(h('td', { class: 'new' }, dash(it.n)));
        }
        tb.appendChild(tr);
      }
      wrap.appendChild(h('table', { class: 'hist-tbl' }, h('thead', null, h('tr', null, ['Tab', 'Dòng', 'Khách / nội dung', 'Cột', 'Trước', 'Sau'].map((x) => h('th', { text: x })))), tb));
      if (list.length > shown.length) wrap.appendChild(h('p', { class: 'hint', text: '… còn ' + (list.length - shown.length) + ' thay đổi nữa không hiển thị hết ở đây.' }));
      if (derived.length) wrap.appendChild(h('button', { class: 'btn small ghost', onclick: () => { showDerived = !showDerived; draw(); }, text: showDerived ? 'Ẩn các ô tự tính lại' : 'Hiện thêm ' + derived.length + ' ô tự tính lại (công thức, do ô khác đổi)' }));
    }
    draw(); return wrap;
  }

  function openHistory() {
    const PAGE = 30; const state = { items: [], cursor: null, more: true, loading: false };
    const list = h('div', { class: 'hist-list' }), more = h('button', { class: 'btn', text: 'Tải thêm' }), q = h('input', { type: 'search', placeholder: 'Lọc: tên khách, MAWB, người sửa, nội dung…', autocomplete: 'off' });
    const count = h('span', { class: 'hint hcount' });
    function matches(e, term) {
      if (!term) return true; term = term.toLowerCase();
      return (e.summary + ' ' + e.action + ' ' + e.by + ' ' + fmtTsFull(e.at) + ' ' + e.detail).toLowerCase().indexOf(term) >= 0;
    }
    function draw() {
      list.innerHTML = ''; const term = q.value.trim(); let lastDay = '', shown = 0;
      for (const e of state.items) {
        if (!matches(e, term)) continue; shown++;
        const day = fmtDay(e.at); if (day !== lastDay) { list.appendChild(h('div', { class: 'hist-day', text: day })); lastDay = day; }
        const card = h('div', { class: 'hist-item' },
          h('div', { class: 'top' }, h('span', { class: 'hist-time', text: fmtTsFull(e.at) }), h('span', { class: 'hist-by', text: e.by }), h('span', { class: 'hist-act', text: e.action })),
          h('div', { class: 'hist-sum', text: e.summary }));
        const items = HX.parseDetail(e.detail);
        if (items.length) {
          const det = h('details', null, h('summary', { text: 'Xem chi tiết từng ô (' + items.filter((x) => !x.d && x.k !== 'note').length + ' thay đổi' + (e.nd ? ' + ' + e.nd + ' ô tự tính lại' : '') + ')' }));
          let built = false; det.addEventListener('toggle', () => { if (det.open && !built) { built = true; det.appendChild(changeTable(items)); if (e.truncated) det.appendChild(h('p', { class: 'hint', text: '⚠ Lần thay đổi này quá lớn — chỉ lưu chi tiết một phần các ô đầu tiên.' })); } });
          card.appendChild(det);
        }
        list.appendChild(card);
      }
      if (!state.items.length && !state.loading) list.appendChild(h('div', { class: 'empty', text: 'Chưa có thay đổi nào được ghi lại. Từ nay mọi lần sửa trên web hoặc đồng bộ từ Excel sẽ hiện ở đây, kèm ngày giờ, người sửa và từng ô cũ → mới.' }));
      else if (term && !shown) list.appendChild(h('div', { class: 'empty', text: 'Không có mục nào khớp "' + term + '" trong ' + state.items.length + ' mục đã tải.' + (state.more ? ' Bấm "Tải thêm" để tìm xa hơn.' : '') }));
      count.textContent = state.items.length ? 'Đã tải ' + state.items.length + ' lần sửa' + (state.more ? '' : ' (hết)') : '';
      more.hidden = !state.more || !state.items.length;
    }
    async function load(reset) {
      if (state.loading) return; state.loading = true; more.disabled = true;
      if (reset) { state.items = []; state.cursor = null; state.more = true; list.textContent = 'Đang tải…'; }
      try {
        const r = await S.store.listHistory(PAGE, state.cursor);
        state.items = state.items.concat(r.items); state.cursor = r.cursor; state.more = r.more;
      } catch (e) { list.textContent = ''; toast('Không tải được lịch sử: ' + (e.message || e.code), 'err'); }
      state.loading = false; more.disabled = false; draw();
    }
    more.addEventListener('click', () => load(false));
    q.addEventListener('input', draw);
    const reload = h('button', { class: 'btn', onclick: () => load(true), text: '↻ Tải lại' });
    const csv = h('button', { class: 'btn', onclick: () => exportHistoryCsv(state.items.filter((e) => matches(e, q.value.trim()))), text: '⬇️ Xuất CSV' });
    modal('🕘 Lịch sử sửa đổi', h('div', null,
      h('p', { class: 'hint', text: 'Mỗi lần sửa trên web hoặc đồng bộ từ Excel đều được ghi lại cùng lúc với dữ liệu: ngày giờ (giờ máy chủ), người sửa, nội dung từng ô (cũ → mới). Nhật ký chỉ thêm vào, không ai sửa hay xóa được.' }),
      h('div', { class: 'histbar' }, q, reload, csv), count, list, h('div', { class: 'center' }, more)),
      [{ text: 'Đóng', onclick: closeModal }], { xwide: true });
    load(true);
  }
  function exportHistoryCsv(entries) {
    if (!entries.length) { toast('Chưa có gì để xuất', 'err'); return; }
    const esc = (s) => '"' + String(s === undefined || s === null ? '' : s).replace(/"/g, '""') + '"';
    const head = ['Thời gian', 'Người sửa', 'Thao tác', 'Tab', 'Dòng', 'Khách / nội dung', 'Cột', 'Loại', 'Giá trị cũ', 'Giá trị mới', 'Ô tự tính lại'];
    const lines = [head.map(esc).join(',')];
    for (const e of entries) {
      const items = HX.parseDetail(e.detail);
      if (!items.length) { lines.push([fmtTsFull(e.at), e.by, e.action, '', '', e.summary, '', '', '', '', ''].map(esc).join(',')); continue; }
      for (const it of items) {
        const kind = it.k === 'cell' ? (it.kind === 'link' ? 'Liên kết' : it.kind === 'f' ? 'Công thức' : 'Sửa ô') : it.k === 'add' ? 'Thêm dòng' : it.k === 'del' ? 'Xóa dòng' : it.k === 'fmt' ? 'Đổi màu' : 'Ghi chú';
        lines.push([fmtTsFull(e.at), e.by, e.action, it.t ? tabInfo(it.t).name : '', it.r || '', it.l || it.v || '', it.k === 'cell' ? (it.h ? it.h + ' (' + it.c + ')' : it.c) : '', kind, it.o || '', it.k === 'cell' ? it.n || '' : (it.k === 'add' ? it.v : ''), it.d ? 'x' : ''].map(esc).join(','));
      }
    }
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'lich-su-sua-cong-no-' + new Date().toISOString().slice(0, 10) + '.csv' });
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Đã tải file CSV lịch sử (chứa số liệu công nợ)');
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
    $('btn-history').addEventListener('click', openHistory);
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
