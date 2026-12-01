/* =====================================================================
 * GymLog Pro — js/firebase-config.js
 * ---------------------------------------------------------------------
 * Datele de conectare la proiectul Firebase "gymlog-pro-c023a"
 * (Console → Project settings → Your apps → Web). Sunt PUBLICE prin felul
 * în care e făcut Firebase: securitatea vine din regulile Firestore —
 *   match /users/{uid}/{document=**} {
 *     allow read, write: if request.auth != null && request.auth.uid == uid;
 *   }
 * (fiecare cont își citește și scrie doar datele lui).
 *
 * Dacă e null, aplicația merge doar în modul invitat.
 * ===================================================================== */
window.GYMLOG_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAaWxjMm7ed1F60GQwjm1d19XNWf7e-FHk',
  authDomain: 'gymlog-pro-c023a.firebaseapp.com',
  projectId: 'gymlog-pro-c023a',
  storageBucket: 'gymlog-pro-c023a.firebasestorage.app',
  messagingSenderId: '1015896168409',
  appId: '1:1015896168409:web:3a35da611496b02f722bc8',
};
