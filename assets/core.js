/* Shared code for guest, big screen and MC remote */
(function () {
  const C = window.QUIZ_CONFIG;
  const COL = ['#c42e5c', '#a8650c', '#23775a', '#2f5fb3'];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  // the database may hand arrays back as {0:..,1:..}
  const arr = v => Array.isArray(v) ? v : Object.keys(v || {}).sort((a, b) => a - b).map(k => v[k]);

  // icons: heart, ring, diamond, star
  const SYMBOLS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' +
    '<symbol id="s0" viewBox="0 0 24 24"><path d="M12 21.2C7 17.6 2 13.6 2 8.9 2 5.9 4.3 3.6 7.1 3.6c2 0 3.8 1.1 4.9 2.8 1.1-1.7 2.9-2.8 4.9-2.8 2.8 0 5.1 2.3 5.1 5.3 0 4.7-5 8.7-10 12.3z"/></symbol>' +
    '<symbol id="s1" viewBox="0 0 24 24"><path d="M12 6a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm0 3.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6zM9 1h6l2 3-5 3-5-3z"/></symbol>' +
    '<symbol id="s2" viewBox="0 0 24 24"><path d="M12 1.5 22.5 12 12 22.5 1.5 12z"/></symbol>' +
    '<symbol id="s3" viewBox="0 0 24 24"><path d="m12 1.8 3 6.7 7.2.7-5.5 4.8 1.7 7.1L12 17.4l-6.4 3.7 1.7-7.1-5.5-4.8 7.2-.7z"/></symbol></svg>';
  document.addEventListener('DOMContentLoaded', () => document.body.insertAdjacentHTML('afterbegin', SYMBOLS));
  const ico = i => `<svg aria-hidden="true"><use href="#s${i}"/></svg>`;
  const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#s0"/></svg>';
  const coupleHTML = () => `${esc(C.couple[0])} ${heart} ${esc(C.couple[1])}`;

  // ---------- data store: Firebase, or a local test server when ?test=ws://... ----------
  async function firebaseStore() {
    if (!C.firebase || !C.firebase.databaseURL) throw new Error('NO_CONFIG');
    firebase.initializeApp(C.firebase);
    const auth = firebase.auth(), db = firebase.database();
    let user = await new Promise(res => { const un = auth.onAuthStateChanged(u => { un(); res(u); }); });
    if (!user) user = (await auth.signInAnonymously()).user;
    let offset = 0;
    db.ref('.info/serverTimeOffset').on('value', s => { offset = s.val() || 0; });
    const R = p => db.ref(p);
    return {
      uid: user.uid,
      on(p, cb) { const h = s => cb(s.val()); R(p).on('value', h); return () => R(p).off('value', h); },
      set: (p, v) => R(p).set(v),
      update: (p, m) => R(p).update(m),
      get: async p => (await R(p).get()).val(),
      tx: (p, fn) => R(p).transaction(fn).then(r => r.committed),
      TS: firebase.database.ServerValue.TIMESTAMP,
      now: () => Date.now() + offset,
      onConn(cb) { R('.info/connected').on('value', s => cb(!!s.val())); }
    };
  }
  function testStore(url) {
    return new Promise((resolve, reject) => {
      let uid = null;
      try { uid = localStorage.getItem('tq_uid'); } catch (e) {}
      if (!uid) { uid = 'u' + Math.random().toString(36).slice(2, 12); try { localStorage.setItem('tq_uid', uid); } catch (e) {} }
      const ws = new WebSocket(url), subs = {}, pend = {};
      let n = 0, offset = 0, connCb = null;
      const send = m => new Promise((ok, bad) => { m.id = ++n; pend[m.id] = { ok, bad }; ws.send(JSON.stringify(m)); });
      ws.onmessage = e => {
        const m = JSON.parse(e.data);
        if (m.op === 'val') (subs[m.path] || []).forEach(cb => cb(m.value));
        else if (m.op === 'time') offset = m.now - Date.now();
        else if (m.op === 'ack') { const p = pend[m.id]; delete pend[m.id]; if (p) m.ok ? p.ok(m.value) : p.bad(new Error(m.err || 'PERMISSION_DENIED')); }
      };
      ws.onerror = () => reject(new Error('TEST_DB'));
      ws.onclose = () => connCb && connCb(false);
      const api = {
        uid,
        on(p, cb) { (subs[p] = subs[p] || []).push(cb); if (subs[p].length === 1) send({ op: 'sub', path: p }); else send({ op: 'get', path: p }).then(cb); return () => { subs[p] = subs[p].filter(x => x !== cb); }; },
        set: (p, v) => send({ op: 'set', path: p, value: v }),
        update: (p, m) => send({ op: 'update', path: p, value: m }),
        get: p => send({ op: 'get', path: p }),
        async tx(p, fn) {
          for (let i = 0; i < 6; i++) {
            const cur = await api.get(p), nx = fn(cur);
            if (nx === undefined) return false;
            try { await send({ op: 'cas', path: p, prev: cur, next: nx }); return true; } catch (e) { if (e.message !== 'CAS') throw e; }
          }
          return false;
        },
        TS: { '.sv': 'timestamp' },
        now: () => Date.now() + offset,
        onConn(cb) { connCb = cb; cb(ws.readyState === 1); }
      };
      ws.onopen = async () => { await send({ op: 'hello', uid }); resolve(api); };
    });
  }
  function makeStore() {
    const t = new URLSearchParams(location.search).get('test');
    return t ? testStore(t) : firebaseStore();
  }

  // ---------- which room: ?r=practice opens a separate practice room ----------
  const R = (new URLSearchParams(location.search).get('r') || '').replace(/[^a-z0-9-]/gi, '').slice(0, 30);
  const ROOM = R || C.room;
  const roomQuery = extra => { const p = new URLSearchParams(); if (R) p.set('r', R); Object.keys(extra || {}).forEach(k => extra[k] && p.set(k, extra[k])); const q = p.toString(); return q ? '?' + q : ''; };

  // ---------- host key, encrypted questions ----------
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  function loadQuestionsFile() {
    return new Promise((ok, bad) => {
      const el = document.createElement('script');
      el.src = (R ? `questions-${R}.enc.js` : 'questions.enc.js') + '?v=' + Date.now();
      el.onload = () => window.QUIZ_Q ? ok(window.QUIZ_Q) : bad(new Error('BAD_KEY'));
      el.onerror = () => bad(new Error('BAD_KEY'));
      document.head.appendChild(el);
    });
  }
  async function decryptQuestions(key, E) {
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(key), 'PBKDF2', false, ['deriveKey']);
    const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(E.salt), iterations: 100000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(E.iv) }, k, b64(E.data));
    const d = JSON.parse(new TextDecoder().decode(pt));
    // one plain list of questions, or { sets: [{ name, q: [...] }] } for a room with several categories
    return Array.isArray(d) ? [{ name: '', q: d }] : d.sets;
  }
  async function dbKey(key) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('db:' + key));
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Opens the host side: decrypts questions and registers this device as a host.
  async function openHost() {
    const key = decodeURIComponent(location.hash.slice(1));
    if (!key) throw new Error('NO_KEY');
    let sets;
    try { sets = await decryptQuestions(key, await loadQuestionsFile()); } catch (e) { throw new Error('BAD_KEY'); }
    const S = await makeStore();
    const dk = await dbKey(key), room = ROOM;
    try { await S.set(`keys/${room}`, dk); } catch (e) { /* already claimed */ }
    try { await S.set(`hosts/${room}/${S.uid}`, dk); } catch (e) { throw new Error('KEY_MISMATCH'); }
    const base = `rooms/${room}`;
    const st = await S.get(`${base}/state`);
    if (!st) await S.set(`${base}/state`, lobbyState(sets[0].q, 0));
    return { S, sets, base };
  }
  const limitMs = () => Math.round((C.seconds || 20) * 1000);
  const lobbyState = (Q, set) => ({ phase: 'lobby', qi: 0, qid: '0', limit: limitMs(), total: Q.length, set: set || 0 });
  // the question list for the category picked in the room's state
  const pickSet = (sets, room) => { const i = (room && room.state && room.state.set) || 0; return sets[i] ? i : 0; };

  // ---------- game actions (host devices only); H.Q() and H.set() give the current category ----------
  const actions = (S, H, base) => ({
    start(qi) {
      const Q = H.Q(), q = Q[qi];
      return S.update(base, {
        state: { phase: 'q', qi, qid: String(qi), startAt: S.TS, limit: limitMs(), total: Q.length, set: H.set() },
        ['starts/' + qi]: S.TS,
        cur: { qi, q: q.q, c: q.c },
        ['answers/' + qi]: null,
        ['reveal/' + qi]: null
      });
    },
    async reveal(qi) {
      await S.set(`${base}/reveal/${qi}`, H.Q()[qi].a);
      return S.tx(`${base}/state`, cur => (cur && cur.phase === 'q' && cur.qi === qi) ? Object.assign({}, cur, { phase: 'reveal' }) : undefined);
    },
    board: () => S.update(base, { 'state/phase': 'board' }),
    final: () => S.update(base, { 'state/phase': 'final', 'state/podium': 0 }),
    podium: n => S.update(base, { 'state/podium': n }),
    chooseSet: (i, total) => S.update(base, { 'state/set': i, 'state/total': total }),
    replay: () => S.update(base, { state: lobbyState(H.Q(), H.set()), answers: null, reveal: null, starts: null, cur: null }),
    wipe: () => S.update(base, { state: lobbyState(H.Q(), H.set()), answers: null, reveal: null, starts: null, cur: null, players: null }),
    kick: uid => S.update(base, { ['players/' + uid]: null })
  });

  // ---------- scoring (everyone computes the same thing from raw answers) ----------
  function standings(room, gainQi) {
    room = room || {};
    const P = room.players || {}, A = room.answers || {}, RV = room.reveal || {}, ST = room.starts || {};
    const lim = (room.state && room.state.limit) || limitMs();
    const by = {};
    const rows = Object.keys(P).map(uid => (by[uid] = { uid, name: P[uid].name, score: 0, gain: 0, joined: P[uid].at || 0 }));
    for (const qi of Object.keys(RV)) {
      const ans = A[qi] || {}, st = ST[qi];
      if (typeof st !== 'number') continue;
      for (const uid of Object.keys(ans)) {
        const r = by[uid], a = ans[uid];
        if (!r || !a || a.c !== RV[qi]) continue;
        const t = Math.max(0, Math.min(lim, a.at - st));
        const pts = Math.round(1000 * (1 - 0.5 * t / lim));
        r.score += pts;
        if (String(qi) === String(gainQi)) r.gain = pts;
      }
    }
    rows.sort((a, b) => b.score - a.score || a.joined - b.joined);
    return rows;
  }
  const answeredCount = (room, qi) => { const a = (room && room.answers && room.answers[qi]) || {}; const P = (room && room.players) || {}; return Object.keys(a).filter(u => P[u]).length; };
  const playerCount = room => Object.keys((room && room.players) || {}).length;

  // keep phone screens awake while the page is open
  let lock = null;
  async function keepAwake() { try { if ('wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch (e) {} }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

  // only touch the DOM when the markup really changed
  function paint(el, html) { if (el.__h !== html) { el.__h = html; el.innerHTML = html; return true; } return false; }

  // show the "reconnecting" bar only when the connection has really been gone for a while
  function watchConn(S, el) {
    let t = null;
    S.onConn(ok => { clearTimeout(t); if (ok) el.classList.remove('on'); else t = setTimeout(() => el.classList.add('on'), 3000); });
  }
  const inAppBrowser = () => /\bLine\/|FBAN|FBAV|FB_IAB|Instagram|MessengerForiOS|KAKAOTALK/i.test(navigator.userAgent || '');

  function errorText(e) {
    const m = e && e.message;
    if (m === 'NO_CONFIG') return 'ยังไม่ได้ใส่ค่า Firebase ในไฟล์ config.js';
    if (m === 'NO_KEY' || m === 'BAD_KEY') return 'ลิงก์นี้ไม่ถูกต้อง ลองเปิดจากลิงก์ที่ได้รับอีกครั้ง';
    if (m === 'KEY_MISMATCH') return 'รหัสในลิงก์ไม่ตรงกับห้องนี้';
    const code = (e && (e.code || e.message)) || 'unknown';
    if (/operation-not-allowed|admin-restricted/.test(code)) return 'ยังไม่ได้เปิดการล็อกอินแบบ Anonymous ใน Firebase (' + code + ')';
    if (/api-key|API key/i.test(code)) return 'ค่า apiKey ใน config.js ไม่ถูกต้อง (' + code + ')';
    if (/network/i.test(code)) return 'อินเทอร์เน็ตมีปัญหา ลองรีเฟรชอีกครั้ง (' + code + ')';
    return 'เชื่อมต่อไม่สำเร็จ ลองรีเฟรชหน้าอีกครั้ง (' + code + ')';
  }

  window.Quiz = { watchConn, inAppBrowser, C, ROOM, roomQuery, pickSet, COL, esc, $, arr, ico, heart, coupleHTML, makeStore, openHost, actions, standings, answeredCount, playerCount, keepAwake, paint, errorText, limitMs };
})();
