// ═══════════════════════════════════════════════════════════════════════════════
// Firebase Configuration
// ═══════════════════════════════════════════════════════════════════════════════

// 🔥 ИНСТРУКЦИЯ: Замени эти значения своими из Firebase Console
// 1. Зайди на https://console.firebase.google.com/
// 2. Выбери проект "studybox-startup"
// 3. Перейди в Project Settings (⚙️ → Project settings)
// 4. Скролль вниз до "Your apps" → выбери Web app или создай новый
// 5. Скопируй firebaseConfig объект и вставь ниже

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

// Настройка провайдеров для авторизации
const googleProvider = new firebase.auth.GoogleAuthProvider();
const githubProvider = new firebase.auth.GithubAuthProvider();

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
