// ═══════════════════════════════════════════════════════════════════════════════
// Firebase Configuration
// ═══════════════════════════════════════════════════════════════════════════════

const firebaseConfig = {
  apiKey: "AIzaSyDPTQBMoOiG2jlQ46j0f-lIQVBydeCFcsQ",
  authDomain: "studybox-startup.firebaseapp.com",
  projectId: "studybox-startup",
  storageBucket: "studybox-startup.firebasestorage.app",
  messagingSenderId: "678477793438",
  appId: "1:678477793438:web:e9338d2e7dd4f55217d38f",
  measurementId: "G-TJT1FS7NC2"
};

// Инициализация Firebase
const app = firebase.initializeApp(firebaseConfig);

// Инициализация сервисов
const auth = firebase.auth();
const db = firebase.firestore();

// GitHub провайдер с repo scope — токен будет получен автоматически при логине
const githubProvider = new firebase.auth.GithubAuthProvider();
githubProvider.addScope('repo'); // доступ на чтение и запись репозиториев

// Настройка Firestore для работы офлайн
db.enablePersistence()
  .catch((err) => {
    if (err.code === 'failed-precondition') {
      console.log('Persistence failed: Multiple tabs open');
    } else if (err.code === 'unimplemented') {
      console.log('Persistence not available in this browser');
    }
  });

console.log('🔥 Firebase initialized successfully!');
