# 🌿 Leaf — Your Second Brain on GitHub

Leaf is a browser-based Markdown note editor that stores all your notes inside your own GitHub repositories — no proprietary cloud, no lock-in.

Live demo: deploy via `firebase deploy` and open the URL.

---

## ✨ Features

| Feature | Details |
|---|---|
| **GitHub storage** | Notes live in your own repos as plain `.md` files |
| **Live Markdown editor** | CodeMirror 5 with split preview |
| **Wiki-links** | `[[Note Name]]` creates links between notes |
| **Graph view** | D3-powered visual map of all note connections |
| **Multi-tab** | Open multiple files at once like a real IDE |
| **Autosave drafts** | localStorage draft system — nothing is lost |
| **Command palette** | `Ctrl+K` — fuzzy-search all files and run commands |
| **Firebase auth** | Google, GitHub, or anonymous sign-in |

---

## 🚀 Quick Start for New Users

### Step 1 — Open the app

Open `index.html` directly in your browser **or** deploy to Firebase Hosting (see below).

### Step 2 — Sign in

Click **"Начать работу"** on the welcome screen and choose:
- **Google** — recommended, instant
- **GitHub** — also works great
- **Anonymous** — no account needed, but settings won't sync between devices

### Step 3 — Get a GitHub Personal Access Token

Leaf needs a token to read and write files in your repos.

1. Go to → **[github.com/settings/tokens/new?scopes=repo&description=Leaf](https://github.com/settings/tokens/new?scopes=repo&description=Leaf)**
2. Set expiration (90 days recommended)
3. Make sure **`repo`** scope is checked (gives read + write access)
4. Click **Generate token** and copy it (starts with `ghp_`)
5. In Leaf: click the **🔑 key icon** in the top-left toolbar
6. Paste your token → click **Сохранить**

> 💡 The token is stored only in your browser (localStorage + Firestore for your account). It is never sent anywhere except directly to the GitHub API.

### Step 4 — Add a repository (Vault)

A "vault" is any GitHub repo that contains `.md` files.

1. Click the **📁 folder icon** in the top-left toolbar
2. Type your repo in the format `username/repo-name`  
   Example: `bobov1190/notesld`
3. Click **Добавить**
4. Click **Открыть** to switch to that vault

> 💡 Don't have a notes repo yet? Create a new empty repo on GitHub (name it anything, e.g. `my-notes`), then add it here. You can create and edit `.md` files directly from Leaf.

### Step 5 — Start writing

Click any `.md` file in the left sidebar to open it.

To **edit**: click the ✏️ pencil icon (top-right) or just start typing in the live editor.

To **save**: `Ctrl+S` — this commits the file directly to your GitHub repo.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+K` | Open command palette (search files & run commands) |
| `Ctrl+S` | Save current file to GitHub |
| `Ctrl+T` | Open a new tab |
| `Ctrl+W` | Close active tab |
| `Ctrl+R` | Refresh file tree from GitHub |
| `Esc` | Cancel edit / close modals |
| `[[` | Insert a wiki-link to another note |

---

## 🔧 Firebase Setup (for self-hosting)

> Skip this if you're just using the deployed version.

1. Go to [console.firebase.google.com](https://console.firebase.google.com) → create a project
2. Enable **Authentication** → turn on Google and/or GitHub providers
3. Enable **Firestore Database** (start in test mode)
4. Go to Project Settings → copy your web app config
5. Paste it into `js/firebase-config.js`:

```js
const firebaseConfig = {
  apiKey: "...",
  authDomain: "...",
  projectId: "...",
  storageBucket: "...",
  messagingSenderId: "...",
  appId: "..."
};
```

6. Install Firebase CLI: `npm install -g firebase-tools`
7. Run `firebase login` then `firebase deploy`

---

## 📁 Project Structure

```
notesldsite/
├── index.html              ← Single HTML file — all markup
├── css/
│   ├── variables.css       ← Design tokens (colors, spacing)
│   ├── layout.css          ← Shell, sidebar, tabs, nav, status bar
│   ├── components.css      ← Markdown, modals, toast, graph, onboarding
│   ├── editor-styles.css   ← Rich-text editor chrome
│   ├── live-editor.css     ← CodeMirror live-preview panel
│   └── command-palette.css ← Ctrl+K palette
├── js/
│   ├── firebase-config.js  ← Firebase init (edit this with your config)
│   ├── state.js            ← Global state & file-type helpers
│   ├── ui.js               ← Toast, sidebar, vault/token modals, shortcuts
│   ├── firestore.js        ← Vault CRUD, token storage
│   ├── github.js           ← GitHub API: load repo, load/save files
│   ├── filetree.js         ← Sidebar file tree
│   ├── renderer.js         ← Markdown → HTML rendering
│   ├── editor.js           ← Edit mode, save, rename, wiki-links
│   ├── tabs.js             ← Multi-tab system
│   ├── graph.js            ← D3 connections graph
│   ├── auth.js             ← Firebase Auth
│   ├── live-editor.js      ← CodeMirror 5 integration
│   ├── editor-patch.js     ← Patches editor with CodeMirror version
│   ├── autosave.js         ← localStorage draft system
│   ├── command-palette.js  ← Ctrl+K palette
│   ├── onboarding.js       ← First-run wizard
│   └── main.js             ← Bootstrap & event wiring (loads last)
├── firebase.json
└── .firebaserc
```

---

## ❓ FAQ

**Q: Where are my notes stored?**  
A: Directly in your GitHub repository as `.md` files. Leaf never stores note content on its own servers.

**Q: What data does Firebase store?**  
A: Only your list of saved repositories, your GitHub token (encrypted per user), and folder collapse state. No note content.

**Q: My token expired — what do I do?**  
A: Generate a new one on GitHub and re-enter it via the 🔑 button.

**Q: Can I use a private GitHub repo?**  
A: Yes — the `repo` scope covers both public and private repos.

**Q: The file tree is empty after adding a repo.**  
A: Make sure your token is set (🔑 icon — the dot turns green when active) and the repo name is correct (`owner/repo`).
