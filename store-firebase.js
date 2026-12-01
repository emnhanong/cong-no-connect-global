/* Luu tru + dang nhap: Firebase Auth (Google) + Firestore.
   Quyen duoc quyet dinh boi firestore.rules tren may chu - code o day chi la giao dien. */
(function (g) {
  'use strict';
  const CN = (g.CN = g.CN || {});
  const V = '10.14.1';
  const CDN = 'https://www.gstatic.com/firebasejs/' + V + '/';
  let fb = null, app, auth, db, user = null;

  const isDenied = (e) => e && (e.code === 'permission-denied' || /permission/i.test(e.code || '') || /insufficient permissions/i.test(e.message || ''));
  const norm = (s) => String(s || '').trim().toLowerCase();

  CN.firebaseStore = {
    async init(cfg) {
      const [A, Au, Fs] = await Promise.all([import(CDN + 'firebase-app.js'), import(CDN + 'firebase-auth.js'), import(CDN + 'firebase-firestore.js')]);
      fb = Object.assign({}, A, Au, Fs);
      app = fb.initializeApp(cfg.firebase);
      auth = fb.getAuth(app);
      db = fb.getFirestore(app);
      this._ready = fb.setPersistence ? fb.setPersistence(auth, fb.browserLocalPersistence).catch(() => {}) : Promise.resolve();
    },
    onAuth(cb) {
      fb.onAuthStateChanged(auth, (u) => {
        user = u ? { email: norm(u.email), name: u.displayName || u.email, verified: !!u.emailVerified } : null;
        cb(user);
      });
    },
    async signIn() {
      const p = new fb.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
      try { await fb.signInWithPopup(auth, p); }
      catch (e) {
        if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) { await fb.signInWithRedirect(auth, p); return; }
        if (e && (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request')) return;
        throw e;
      }
    },
    async signOut() { await fb.signOut(auth); },

    // 'admin' (liet ke duoc danh sach nguoi xem) | 'viewer' (doc duoc du lieu) | 'none'
    async detectRole() {
      try { await fb.getDocs(fb.collection(db, 'viewers')); return 'admin'; }
      catch (e) { if (!isDenied(e)) throw e; }
      try { await fb.getDocs(fb.collection(db, 'sheets')); return 'viewer'; }
      catch (e) { if (isDenied(e)) return 'none'; throw e; }
    },

    _map(snap) {
      const m = {};
      snap.forEach((d) => {
        const x = d.data();
        m[d.id] = { json: x.data, rev: x.rev || 0, updatedAt: x.updatedAt && x.updatedAt.toMillis ? x.updatedAt.toMillis() : null, updatedBy: x.updatedBy || '' };
      });
      return m;
    },
    subscribe(cb, errCb) {
      return fb.onSnapshot(fb.collection(db, 'sheets'), (snap) => cb(this._map(snap)), (e) => errCb && errCb(e));
    },
    async fetchAll() { return this._map(await fb.getDocs(fb.collection(db, 'sheets'))); },

    // changes: {id: {json, baseRev}} -> {id: newRev}. Loi 'conflict' neu co nguoi khac vua sua.
    async save(changes) {
      const ids = Object.keys(changes);
      return fb.runTransaction(db, async (tx) => {
        const refs = ids.map((id) => fb.doc(db, 'sheets', id));
        const snaps = [];
        for (const r of refs) snaps.push(await tx.get(r));
        snaps.forEach((s, i) => {
          const cur = s.exists() ? (s.data().rev || 0) : 0;
          if (cur !== changes[ids[i]].baseRev) { const e = new Error('Dữ liệu vừa được thay đổi ở nơi khác'); e.code = 'conflict'; throw e; }
        });
        const out = {};
        ids.forEach((id, i) => {
          const rev = changes[id].baseRev + 1; out[id] = rev;
          tx.set(refs[i], { data: changes[id].json, rev, updatedAt: fb.serverTimestamp(), updatedBy: user ? user.email : '' });
        });
        return out;
      });
    },

    async listViewers() {
      const s = await fb.getDocs(fb.collection(db, 'viewers'));
      const a = []; s.forEach((d) => { const x = d.data(); a.push({ email: d.id, addedAt: x.addedAt && x.addedAt.toMillis ? x.addedAt.toMillis() : null, note: x.note || '' }); });
      return a.sort((x, y) => x.email.localeCompare(y.email));
    },
    async addViewer(email, note) {
      email = norm(email);
      if (!/^[^\s@\/]+@[^\s@\/]+\.[^\s@\/]+$/.test(email)) throw new Error('Email không hợp lệ');
      await fb.setDoc(fb.doc(db, 'viewers', email), { addedAt: fb.serverTimestamp(), addedBy: user ? user.email : '', note: note || '' });
    },
    async removeViewer(email) { await fb.deleteDoc(fb.doc(db, 'viewers', norm(email))); }
  };
})(globalThis);
