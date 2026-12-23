/* =====================================================================
 * GymLog Pro — js/auth-sync.js
 * ---------------------------------------------------------------------
 * Conturi (Firebase Authentication) și sincronizare (Cloud Firestore):
 *   • logare cu email + parolă, cont nou, resetare parolă, cont Google
 *   • sincronizarea datelor contului între dispozitive, cu lucru OFFLINE:
 *       - aplicația lucrează mereu pe copia locală (localStorage, per cont);
 *       - modificările se trimit în cloud când există internet;
 *       - schimbările de pe alte dispozitive se aplică automat.
 *
 * Structura în Firestore (fiecare cont își vede doar datele lui):
 *   users/{uid}                    → { meta: profil, setări, șabloane, ... }
 *   users/{uid}/workouts/{id}      → un document pentru fiecare antrenament
 *   users/{uid}/account/profile    → { username } (separat, ca sincronizarea lui
 *                                    "meta" să nu-l poată suprascrie)
 *   usernames/{username}           → { uid } — rezervarea unică a username-ului
 * Regulile de securitate (cine ce poate citi/scrie + validarea datelor) sunt în
 * fișierul firestore.rules din proiect.
 *
 * Cum se decide ce se trimite: pentru fiecare antrenament (și pentru "meta")
 * păstrăm amprenta ultimei versiuni sincronizate. Dacă versiunea locală are
 * altă amprentă, e o modificare locală nesincronizată → se trimite și NU e
 * suprascrisă de cloud (excepție: o versiune din cloud salvată mai târziu).
 *
 * SDK-ul Firebase (variantele "compat", scripturi clasice) se încarcă doar
 * când e nevoie de cont — invitații nu-l descarcă deloc.
 *
 * Expune global: window.GymSync
 * ===================================================================== */
(function (global) {
  'use strict';

  const SDK_VERSION = '13.4.0';
  const SDK_FILES = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'];
  const SYNC_KEY = 'gymlog-pro/v1/sync/';
  const META_FIELDS = ['templates', 'customExercises', 'gyms', 'profile', 'weightLog', 'measureTypes', 'measureLog', 'exerciseRest', 'settings'];

  const S = () => global.GymStorage;
  let sdkPromise = null;
  let ctx = null;            // sincronizarea activă: { uid, db, hooks, sm, metaReady, wReady, ... }
  let status = 'off';        // off | syncing | synced | offline | error
  let lastSyncAt = null;
  const statusListeners = [];

  /* =================== Disponibilitate =================== */
  function config() { return global.GYMLOG_FIREBASE_CONFIG || null; }
  function available() { return !!config() && /^https?:$/.test(global.location.protocol); }
  function unavailableReason() {
    if (!/^https?:$/.test(global.location.protocol)) return 'Deschisă din fișier (dublu-click), aplicația merge doar ca invitat. Conturile merg din link-ul online.';
    if (!config()) return 'Conturile nu sunt configurate încă (lipsesc datele Firebase din js/firebase-config.js).';
    return '';
  }

  /* =================== Încărcarea SDK-ului (CDN → copie locală) =================== */
  function loadScript(src, fallback) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => {
        s.remove();
        if (!fallback) { reject(new Error('Nu am putut încărca ' + src)); return; }
        loadScript(fallback, null).then(resolve, reject);
      };
      document.head.appendChild(s);
    });
  }

  function ensureLoaded() {
    if (!available()) return Promise.reject(new Error(unavailableReason()));
    if (sdkPromise) return sdkPromise;
    sdkPromise = SDK_FILES.reduce(
      (p, f) => p.then(() => loadScript(`https://www.gstatic.com/firebasejs/${SDK_VERSION}/${f}`, 'js/vendor/' + f)),
      Promise.resolve(),
    ).then(() => {
      if (!global.firebase.apps.length) global.firebase.initializeApp(config());
      // Doar pentru testele automate: conectare la Firebase Emulator Suite (rulează local).
      const emu = global.GYMLOG_EMULATOR;
      if (emu && !global.firebase.__gymlogEmu) {
        global.firebase.auth().useEmulator('http://' + emu.auth);
        const [host, port] = emu.firestore.split(':');
        global.firebase.firestore().useEmulator(host, +port);
        global.firebase.__gymlogEmu = true;
      }
      return global.firebase;
    }).catch((e) => { sdkPromise = null; throw e; });
    return sdkPromise;
  }

  /* =================== Logare =================== */
  const ERRORS = {
    'auth/invalid-email': 'Adresa de email nu e validă.',
    'auth/missing-email': 'Scrie adresa de email.',
    'auth/missing-password': 'Scrie parola.',
    'auth/user-not-found': 'Email sau parolă greșită.',
    'auth/wrong-password': 'Email sau parolă greșită.',
    'auth/invalid-credential': 'Email sau parolă greșită.',
    'auth/invalid-login-credentials': 'Email sau parolă greșită.',
    'auth/email-already-in-use': 'Există deja un cont cu acest email — intră în cont sau resetează parola.',
    'auth/weak-password': 'Parola e prea scurtă — minim 6 caractere.',
    'auth/too-many-requests': 'Prea multe încercări. Așteaptă puțin și încearcă din nou.',
    'auth/network-request-failed': 'Nu există conexiune la internet. Logarea are nevoie de internet.',
    'auth/popup-closed-by-user': 'Ai închis fereastra Google înainte de logare.',
    'auth/cancelled-popup-request': 'Ai închis fereastra Google înainte de logare.',
    'auth/popup-blocked': 'Browserul a blocat fereastra Google. Permite ferestrele pop-up sau folosește email + parolă.',
    'auth/operation-not-supported-in-this-environment': 'Logarea cu Google nu merge aici (de exemplu în aplicația instalată pe iPhone). Folosește email + parolă.',
    'auth/unauthorized-domain': 'Domeniul nu e autorizat în Firebase (Authentication → Settings → Authorized domains).',
    'auth/operation-not-allowed': 'Metoda de logare nu e activată în Firebase (Authentication → Sign-in method).',
    'auth/account-exists-with-different-credential': 'Emailul are deja cont cu altă metodă de logare — intră cu email + parolă.',
    'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'Configurarea Firebase e greșită: cheia API nu e validă (verifică js/firebase-config.js).',
    'auth/invalid-api-key': 'Configurarea Firebase e greșită: cheia API nu e validă (verifică js/firebase-config.js).',
    'auth/internal-error': 'Eroare internă Firebase. Încearcă din nou peste câteva secunde.',
    'auth/password-does-not-meet-requirements': 'Parola nu respectă cerințele: minim 8 caractere, cu litere și cifre.',
    'auth/requires-recent-login': 'Din motive de securitate, ieși din cont și intră din nou, apoi repetă operația.',
    'permission-denied': 'Serverul a refuzat operația (permisiuni).',
    'unavailable': 'Serverul nu răspunde — verifică internetul.',
  };
  function friendly(err) {
    const code = err && err.code;
    return ERRORS[code] || (err && err.message) || 'A apărut o eroare. Încearcă din nou.';
  }
  const describe = (u) => (u ? { uid: u.uid, email: u.email || '', name: u.displayName || '' } : null);

  async function signInEmail(email, password) {
    const fb = await ensureLoaded();
    const cred = await fb.auth().signInWithEmailAndPassword(email.trim(), password);
    return describe(cred.user);
  }
  async function signUpEmail(email, password) {
    const fb = await ensureLoaded();
    const cred = await fb.auth().createUserWithEmailAndPassword(email.trim(), password);
    // Email de confirmare a adresei (nu blochează folosirea aplicației).
    try { fb.auth().languageCode = 'ro'; await cred.user.sendEmailVerification(); } catch (e) { console.warn('[GymLog] Emailul de verificare nu a plecat:', e); }
    return describe(cred.user);
  }
  async function resetPassword(email) {
    const fb = await ensureLoaded();
    fb.auth().languageCode = 'ro';
    await fb.auth().sendPasswordResetEmail(email.trim());
  }
  async function signInGoogle() {
    const fb = await ensureLoaded();
    const provider = new fb.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await fb.auth().signInWithPopup(provider);
    return describe(cred.user);
  }
  async function signOut() {
    stop();
    if (sdkPromise) {
      const fb = await ensureLoaded();
      await fb.auth().signOut();
    }
  }
  /* Utilizatorul păstrat de Firebase la redeschidere (sau null).
   * Funcționează și fără internet: Firebase ține sesiunea pe dispozitiv. */
  async function currentUser() {
    const fb = await ensureLoaded();
    return new Promise((resolve) => {
      const off = fb.auth().onAuthStateChanged((u) => { off(); resolve(describe(u)); });
    });
  }
  /* Urmărește sesiunea în continuare (ieșire din cont în alt tab, sesiune revocată). */
  async function watchAuth(fn) {
    const fb = await ensureLoaded();
    return fb.auth().onAuthStateChanged((u) => fn(describe(u)));
  }

  /* =================== Username (unic) =================== */
  const RESERVED = new Set(['admin', 'administrator', 'root', 'support', 'suport', 'gymlog', 'gymlogpro', 'system', 'sistem', 'moderator', 'null', 'undefined', 'anonim', 'invitat']);
  const normUsername = (s) => String(s || '').trim().toLowerCase();
  /* Mesajul de eroare pentru un username invalid ('' = valid). Aceleași reguli sunt și în firestore.rules. */
  function usernameProblem(name) {
    if (!name) return 'Alege un username.';
    if (name.length < 3) return 'Username-ul are minim 3 caractere.';
    if (name.length > 20) return 'Username-ul are maxim 20 de caractere.';
    if (!/^[a-z]/.test(name)) return 'Username-ul trebuie să înceapă cu o literă.';
    if (!/^[a-z0-9._]+$/.test(name)) return 'Folosește doar litere mici fără diacritice, cifre, „.” și „_”.';
    if (/[._]{2}/.test(name) || /[._]$/.test(name)) return 'Fără „.” sau „_” de două ori la rând ori la final.';
    if (RESERVED.has(name)) return 'Acest username e rezervat — alege altul.';
    return '';
  }
  /* true = liber (sau deja al tău), false = ocupat, null = nu s-a putut verifica. */
  async function usernameAvailable(name, uid) {
    const fb = await ensureLoaded();
    try {
      const d = await fb.firestore().collection('usernames').doc(name).get();
      return !d.exists || (!!uid && (d.data() || {}).uid === uid);
    } catch (e) {
      console.warn('[GymLog] Verificarea username-ului a eșuat:', e);
      return null;
    }
  }
  async function getAccountProfile(uid) {
    const fb = await ensureLoaded();
    const d = await fb.firestore().collection('users').doc(uid).collection('account').doc('profile').get();
    return d.exists ? (d.data() || {}) : null;
  }
  /* Rezervă username-ul (și îl eliberează pe cel vechi) într-o singură operație atomică.
   * Unicitatea e garantată de server: documentul usernames/{nume} poate fi creat o singură dată. */
  async function claimUsername(uid, raw) {
    const name = normUsername(raw);
    const problem = usernameProblem(name);
    if (problem) { const e = new Error(problem); e.code = 'gymlog/invalid-username'; throw e; }
    const fb = await ensureLoaded();
    const db = fb.firestore();
    const profileRef = db.collection('users').doc(uid).collection('account').doc('profile');
    const prev = await getAccountProfile(uid).catch(() => null);
    const old = prev && prev.username;
    if (old === name) return name;
    const ts = fb.firestore.FieldValue.serverTimestamp();
    const batch = db.batch();
    batch.set(db.collection('usernames').doc(name), { uid, createdAt: ts });
    batch.set(profileRef, { username: name, updatedAt: ts });
    if (old) batch.delete(db.collection('usernames').doc(old));
    try {
      await batch.commit();
    } catch (e) {
      if (e && e.code === 'permission-denied') {
        const free = await usernameAvailable(name, uid);
        const err = new Error(free === false
          ? 'Username-ul „' + name + '” e deja folosit — alege altul.'
          : 'Serverul nu acceptă încă username-uri: regulile Firestore trebuie actualizate (vezi firestore.rules).');
        err.code = free === false ? 'gymlog/username-taken' : 'gymlog/rules-outdated';
        throw err;
      }
      throw e;
    }
    return name;
  }

  /* =================== Amprente (hash) =================== */
  const clean = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    }
    return JSON.stringify(v);
  }
  function hash(v) {
    const s = stable(clean(v));
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16) + ':' + s.length;
  }
  const pickMeta = (st) => { const m = {}; META_FIELDS.forEach((k) => { m[k] = st[k]; }); return clean(m); };
  const workoutDoc = (w) => clean({
    id: w.id, date: w.date, templateId: w.templateId, title: w.title, tags: w.tags, note: w.note,
    exercises: w.exercises, skipped: w.skipped || [], durationMin: w.durationMin === undefined ? null : w.durationMin,
    createdAt: w.createdAt, updatedAt: w.updatedAt,
  });
  /* ID-ul devine nume de document în Firestore: doar caractere sigure (fără "/", "..", spații). */
  const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

  /* =================== Starea sincronizării =================== */
  function setStatus(s) {
    if (s === 'synced') lastSyncAt = new Date();
    status = s;
    statusListeners.forEach((fn) => fn(status, lastSyncAt));
  }
  function onStatus(fn) { statusListeners.push(fn); }

  /* =================== Sincronizare =================== */
  /* hooks: getState() → starea curentă (se modifică direct), onRemoteChange(kind) → salvează + redesenează */
  async function start(uid, hooks) {
    stop();
    const fb = await ensureLoaded();
    const db = fb.firestore();
    const sm = S().readJSON(SYNC_KEY + uid, null) || { meta: null, w: {} };
    ctx = { uid, db, hooks, sm, metaReady: false, wReady: false, pushing: false, again: false, timer: null, unsubs: [] };
    const userRef = db.collection('users').doc(uid);
    const err = (e) => {
      console.warn('[GymLog] Sincronizare:', e);
      setStatus(e && e.code === 'permission-denied' ? 'error' : (navigator.onLine ? 'error' : 'offline'));
    };
    ctx.unsubs.push(userRef.onSnapshot((doc) => onMeta(doc), err));
    ctx.unsubs.push(userRef.collection('workouts').onSnapshot((snap) => onWorkouts(snap), err));
    // Username-ul (schimbat eventual de pe alt dispozitiv).
    ctx.unsubs.push(userRef.collection('account').doc('profile').onSnapshot(
      (d) => { if (ctx && ctx.hooks.onProfile) ctx.hooks.onProfile(d.exists ? d.data() : null); },
      (e) => console.warn('[GymLog] Profilul contului nu a putut fi citit:', e),
    ));
    ctx.onOnline = () => { setStatus('syncing'); schedulePush(200); };
    ctx.onOffline = () => setStatus('offline');
    global.addEventListener('online', ctx.onOnline);
    global.addEventListener('offline', ctx.onOffline);
    setStatus(navigator.onLine ? 'syncing' : 'offline');
  }

  function stop() {
    if (!ctx) return;
    ctx.unsubs.forEach((u) => { try { u(); } catch (e) { /* deja oprit */ } });
    clearTimeout(ctx.timer);
    global.removeEventListener('online', ctx.onOnline);
    global.removeEventListener('offline', ctx.onOffline);
    ctx = null;
    setStatus('off');
  }

  const saveSm = () => { if (ctx) S().writeJSON(SYNC_KEY + ctx.uid, ctx.sm); };
  const isDirty = (w) => ctx.sm.w[w.id] === undefined || hash(workoutDoc(w)) !== ctx.sm.w[w.id];

  function onMeta(doc) {
    if (!ctx) return;
    const st = ctx.hooks.getState();
    if (!doc.exists) {                       // cont nou → urcăm starea locală (goală, cu cele 4 șabloane)
      ctx.metaReady = true;
      schedulePush(0);
      return;
    }
    const remote = (doc.data() || {}).meta || {};
    const localH = hash(pickMeta(st));
    // Pe un dispozitiv nou (sm.meta == null) câștigă cloud-ul; altfel câștigă o modificare locală nesincronizată.
    const dirty = ctx.sm.meta !== null && localH !== ctx.sm.meta;
    if (!dirty) {
      if (hash(remote) !== localH) {
        const n = S().normalize(Object.assign({}, st, remote, { workouts: [], draft: null }));
        META_FIELDS.forEach((k) => { st[k] = n[k]; });
        ctx.hooks.onRemoteChange('meta');
      }
      ctx.sm.meta = hash(pickMeta(st));
      saveSm();
    }
    ctx.metaReady = true;
    schedulePush(0);
  }

  function onWorkouts(snap) {
    if (!ctx) return;
    const st = ctx.hooks.getState();
    const local = new Map(st.workouts.map((w) => [w.id, w]));
    let changed = false;
    snap.docChanges().forEach((ch) => {
      const id = ch.doc.id;
      const lw = local.get(id);
      if (ch.type === 'removed') {
        if (lw && !isDirty(lw)) { st.workouts = st.workouts.filter((w) => w.id !== id); changed = true; }
        delete ctx.sm.w[id];
        return;
      }
      // Sincronizat înainte, dar lipsă local = șters pe acest dispozitiv (ștergerea se trimite).
      if (!lw && ctx.sm.w[id] !== undefined) return;
      const rw = S().normalize({ workouts: [ch.doc.data()] }).workouts[0];
      if (!rw) return;
      // O modificare locală nesincronizată câștigă, dacă nu e mai veche decât cea din cloud.
      if (lw && isDirty(lw) && !((rw.updatedAt || 0) > (lw.updatedAt || 0))) return;
      if (!lw || hash(workoutDoc(lw)) !== hash(workoutDoc(rw))) {
        st.workouts = st.workouts.filter((w) => w.id !== id).concat(rw);
        changed = true;
      }
      ctx.sm.w[id] = hash(workoutDoc(rw));
    });
    if (!ctx.wReady) {
      ctx.wReady = true;
      // Antrenamente sincronizate înainte, care nu mai există în cloud = șterse pe alt dispozitiv.
      const remoteIds = new Set(snap.docs.map((d) => d.id));
      st.workouts.forEach((w) => {
        if (!remoteIds.has(w.id) && ctx.sm.w[w.id] !== undefined && !isDirty(w)) {
          st.workouts = st.workouts.filter((x) => x.id !== w.id);
          delete ctx.sm.w[w.id];
          changed = true;
        }
      });
    }
    saveSm();
    if (changed) {
      st.workouts.sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
      ctx.hooks.onRemoteChange('workouts');
    }
    schedulePush(0);
  }

  function schedulePush(delay) {
    if (!ctx) return;
    clearTimeout(ctx.timer);
    ctx.timer = setTimeout(push, delay === undefined ? 1200 : delay);
  }

  /* Trimite în cloud tot ce diferă de ultima versiune sincronizată. */
  async function push() {
    if (!ctx || !ctx.metaReady || !ctx.wReady) return;
    if (ctx.pushing) { ctx.again = true; return; }
    const c = ctx;
    const st = c.hooks.getState();
    const ops = [];
    const meta = pickMeta(st);
    const metaH = hash(meta);
    if (metaH !== c.sm.meta) ops.push({ kind: 'meta', data: meta, h: metaH });
    const localIds = new Set();
    st.workouts.forEach((w) => {
      localIds.add(w.id);
      if (!SAFE_ID.test(w.id)) { console.warn('[GymLog] Antrenament cu ID nevalid, nu îl trimit:', w.id); return; }
      const doc = workoutDoc(w);
      const h = hash(doc);
      if (c.sm.w[w.id] !== h) ops.push({ kind: 'w', id: w.id, data: doc, h });
    });
    Object.keys(c.sm.w).forEach((id) => { if (!localIds.has(id) && SAFE_ID.test(id)) ops.push({ kind: 'del', id }); });
    if (!ops.length) { setStatus(navigator.onLine ? 'synced' : 'offline'); return; }

    c.pushing = true;
    setStatus(navigator.onLine ? 'syncing' : 'offline');
    const userRef = c.db.collection('users').doc(c.uid);
    try {
      for (let i = 0; i < ops.length; i += 400) {          // maxim 500 de operații într-un batch
        const batch = c.db.batch();
        ops.slice(i, i + 400).forEach((op) => {
          if (op.kind === 'meta') batch.set(userRef, { meta: op.data, schema: 3, updatedAt: Date.now() });
          else if (op.kind === 'w') batch.set(userRef.collection('workouts').doc(op.id), op.data);
          else batch.delete(userRef.collection('workouts').doc(op.id));
        });
        await batch.commit();
      }
      if (ctx !== c) return;                                 // între timp s-a ieșit din cont
      ops.forEach((op) => {
        if (op.kind === 'meta') c.sm.meta = op.h;
        else if (op.kind === 'w') c.sm.w[op.id] = op.h;
        else delete c.sm.w[op.id];
      });
      saveSm();
      setStatus('synced');
    } catch (e) {
      console.warn('[GymLog] Trimiterea în cloud a eșuat:', e);
      setStatus(navigator.onLine ? 'error' : 'offline');
    } finally {
      c.pushing = false;
      if (ctx === c && c.again) { c.again = false; schedulePush(300); }
    }
  }

  /* Apelat de aplicație după fiecare salvare locală. */
  function notifyChange() { if (ctx) { if (status !== 'offline') setStatus('syncing'); schedulePush(); } }
  function syncNow() { if (ctx) schedulePush(0); }

  /* Șterge copia locală a unui cont (la ieșirea din cont; datele rămân în cloud). */
  function forgetLocal(uid) {
    S().writeJSON('gymlog-pro/v1/u/' + uid, null);
    S().writeJSON(SYNC_KEY + uid, null);
  }

  global.GymSync = {
    available,
    unavailableReason,
    ensureLoaded,
    signInEmail,
    signUpEmail,
    resetPassword,
    signInGoogle,
    signOut,
    currentUser,
    watchAuth,
    normUsername,
    usernameProblem,
    usernameAvailable,
    getAccountProfile,
    claimUsername,
    friendly,
    start,
    stop,
    notifyChange,
    syncNow,
    forgetLocal,
    onStatus,
    get status() { return status; },
    get lastSyncAt() { return lastSyncAt; },
    get active() { return !!ctx; },
  };
})(window);
