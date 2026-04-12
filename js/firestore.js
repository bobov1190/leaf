// ═══════════════════════════════════════════════════════════════════════════════
// FIRESTORE.JS — Firestore operations: vaults, GitHub token, user preferences
// Depends on: firebase-config.js (db), state.js (currentUser, collapsedFolders)
//             github.js (saveTokenLocally, updateTokenStatus, loadRepository, showNoTokenBanner)
//             ui.js (showToast, updateVaultDisplay, showNoVaultsMessage)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Bootstrap: load everything for the signed-in user ────────────────────────

async function loadUserData() {
    if (!currentUser) return;
    // FIX: anonymous users have no Firestore data — skip entirely to avoid
    // showNoVaultsMessage() overwriting the sandbox file tree
    if (currentUser.isAnonymous) return;

    try {
        const vaultsSnap = await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .orderBy('createdAt', 'desc')
            .get();

        if (vaultsSnap.empty) {
            updateVaultDisplay(null);
            // Новый пользователь — автоматически создаём leafrepo и мигрируем sandbox
            if (typeof autoSetupLeafRepo === 'function') {
                autoSetupLeafRepo();
            } else {
                showNoVaultsMessage();
            }
            return;
        }

        // Determine which vault was last active
        const userDoc       = await db.collection('users').doc(currentUser.uid).get();
        const activeVaultId = userDoc.data()?.activeVaultId;

        let activeVault = null;
        if (activeVaultId) {
            const vaultDoc = vaultsSnap.docs.find(doc => doc.id === activeVaultId);
            activeVault = vaultDoc ? { id: vaultDoc.id, ...vaultDoc.data() } : null;
        }

        if (!activeVault) {
            const firstDoc = vaultsSnap.docs[0];
            activeVault = { id: firstDoc.id, ...firstDoc.data() };
            await setActiveVault(activeVault.id);
        }

        updateVaultDisplay(activeVault);

        // Restore GitHub token from Firestore (also kept in localStorage for speed)
        const githubToken = userDoc.data()?.githubToken;
        if (githubToken) {
            saveTokenLocally(githubToken);
            updateTokenStatus();
            loadRepository();
        } else {
            showNoTokenBanner();
        }

    } catch (error) {
        console.error('Error loading user data:', error);
        showToast('Ошибка загрузки данных: ' + error.message, 'error');
    }
}

// ── Vault CRUD ────────────────────────────────────────────────────────────────

async function getVaults() {
    if (!currentUser) return [];
    try {
        const snapshot = await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .orderBy('createdAt', 'desc')
            .get();
        return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (error) {
        console.error('Error getting vaults:', error);
        return [];
    }
}

async function addVault(owner, repo, name) {
    if (!currentUser) return null;
    try {
        const vaultData = {
            owner, repo, name,
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        };
        const docRef = await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .add(vaultData);
        showToast(`${owner}/${repo} добавлен ✓`);
        return { id: docRef.id, ...vaultData };
    } catch (error) {
        console.error('Error adding vault:', error);
        showToast('Ошибка добавления: ' + error.message, 'error');
        return null;
    }
}

async function deleteVault(vaultId) {
    if (!currentUser) return;
    try {
        await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .doc(vaultId)
            .delete();
        showToast('Репозиторий удалён');
    } catch (error) {
        console.error('Error deleting vault:', error);
        showToast('Ошибка удаления: ' + error.message, 'error');
    }
}

async function setActiveVault(vaultId) {
    if (!currentUser) return;
    try {
        await db.collection('users')
            .doc(currentUser.uid)
            .set({ activeVaultId: vaultId }, { merge: true });
    } catch (error) {
        console.error('Error setting active vault:', error);
    }
}

async function getActiveVault() {
    if (!currentUser) return null;
    try {
        const userDoc = await db.collection('users').doc(currentUser.uid).get();
        const activeVaultId = userDoc.data()?.activeVaultId;
        if (!activeVaultId) return null;
        const vaultDoc = await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .doc(activeVaultId)
            .get();
        return vaultDoc.exists ? { id: vaultDoc.id, ...vaultDoc.data() } : null;
    } catch (error) {
        console.error('Error getting active vault:', error);
        return null;
    }
}

// ── GitHub Token (Firestore copy) ─────────────────────────────────────────────

async function saveGithubToken(token) {
    if (!currentUser) return;
    try {
        await db.collection('users')
            .doc(currentUser.uid)
            .set({ githubToken: token }, { merge: true });
        saveTokenLocally(token);
        updateTokenStatus();
    } catch (error) {
        console.error('Error saving GitHub token:', error);
        throw error;
    }
}

async function getGithubToken() {
    const localToken = localStorage.getItem('github_token');
    if (localToken) return localToken;
    if (!currentUser) return null;
    try {
        const userDoc = await db.collection('users').doc(currentUser.uid).get();
        return userDoc.data()?.githubToken || null;
    } catch (error) {
        console.error('Error getting GitHub token:', error);
        return null;
    }
}

// ── Collapsed Folder State ────────────────────────────────────────────────────

async function saveCollapsedState() {
    if (!currentUser) return;
    try {
        await db.collection('users')
            .doc(currentUser.uid)
            .set({ collapsedFolders: [...collapsedFolders] }, { merge: true });
    } catch (error) {
        console.error('Error saving collapsed state:', error);
    }
}
