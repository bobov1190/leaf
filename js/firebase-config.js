// ═══════════════════════════════════════════════════════════════════════════════
// Firebase Configuration — modular SDK v9 (no -compat)
// ═══════════════════════════════════════════════════════════════════════════════

import { initializeApp }              from 'https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js';
import { getAuth, GithubAuthProvider } from 'https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js';

const firebaseConfig = {
  apiKey: "AIzaSyDPTQBMoOiG2jlQ46j0f-lIQVBydeCFcsQ",
  authDomain: "studybox-startup.firebaseapp.com",
  projectId: "studybox-startup",
  storageBucket: "studybox-startup.firebasestorage.app",
  messagingSenderId: "678477793438",
  appId: "1:678477793438:web:e9338d2e7dd4f55217d38f",
  measurementId: "G-TJT1FS7NC2"
};

const app = initializeApp(firebaseConfig);

const auth           = getAuth(app);
const db             = initializeFirestore(app, {
    cache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
const githubProvider = new GithubAuthProvider();
githubProvider.addScope('repo');

// Expose as globals so non-module scripts can still access them if needed
window._firebaseAuth     = auth;
window._firebaseDb       = db;
window._githubProvider   = githubProvider;

export { auth, db, githubProvider };

console.log('🔥 Firebase initialized (modular v9)');
