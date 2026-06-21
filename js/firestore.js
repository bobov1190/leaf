// ═══════════════════════════════════════════════════════════════════════════════
// FIRESTORE.JS — Firestore operations: vaults, GitHub token, user preferences
// Modular Firebase v9 API — no -compat
// ═══════════════════════════════════════════════════════════════════════════════

import { db } from './firebase-config.js';
import {
    collection, doc,
    getDocs, getDoc, addDoc, setDoc, deleteDoc,
    query, orderBy,
    serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js';

// ── Bootstrap: load everything for the signed-in user ────────────────────────

async function loadUserData() {
    if (!currentUser) return;
    if (currentUser.isAnonymous) return;

    if (typeof loadTokenToMemory === 'function') await loadTokenToMemory();

    try {
        const vaultsRef  = collection(db, 'users', currentUser.uid, 'vaults');
        const vaultsSnap = await getDocs(query(vaultsRef, orderBy('createdAt', 'desc')));

        if (vaultsSnap.empty) {
            updateVaultDisplay(null);
            if (typeof autoSetupLeafRepo === 'function') {
                autoSetupLeafRepo();
            } else {
                showNoVaultsMessage();
            }
            return;
        }

        const userDocRef  = doc(db, 'users', currentUser.uid);
        const userDocSnap = await getDoc(userDocRef);
        const activeVaultId = userDocSnap.data()?.activeVaultId;

        let activeVault = null;
        if (activeVaultId) {
            const vaultDoc = vaultsSnap.docs.find(d => d.id === activeVaultId);
            activeVault = vaultDoc ? { id: vaultDoc.id, ...vaultDoc.data() } : null;
        }

        if (!activeVault) {
            const firstDoc = vaultsSnap.docs[0];
            activeVault = { id: firstDoc.id, ...firstDoc.data() };
            await setActiveVault(activeVault.id);
        }

        updateVaultDisplay(activeVault);

        const githubToken = userDocSnap.data()?.githubToken;
        if (githubToken) {
            await saveTokenLocally(githubToken);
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
        const vaultsRef  = collection(db, 'users', currentUser.uid, 'vaults');
        const snapshot   = await getDocs(query(vaultsRef, orderBy('createdAt', 'desc')));
        return snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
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
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
        };
        const vaultsRef = collection(db, 'users', currentUser.uid, 'vaults');
        const docRef    = await addDoc(vaultsRef, vaultData);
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
        await deleteDoc(doc(db, 'users', currentUser.uid, 'vaults', vaultId));
        showToast('Репозиторий удалён');
    } catch (error) {
        console.error('Error deleting vault:', error);
        showToast('Ошибка удаления: ' + error.message, 'error');
    }
}

async function setActiveVault(vaultId) {
    if (!currentUser) return;
    try {
        await setDoc(doc(db, 'users', currentUser.uid), { activeVaultId: vaultId }, { merge: true });
    } catch (error) {
        console.error('Error setting active vault:', error);
    }
}

async function getActiveVault() {
    if (!currentUser) return null;
    try {
        const userDocSnap = await getDoc(doc(db, 'users', currentUser.uid));
        const activeVaultId = userDocSnap.data()?.activeVaultId;
        if (!activeVaultId) return null;
        const vaultSnap = await getDoc(doc(db, 'users', currentUser.uid, 'vaults', activeVaultId));
        return vaultSnap.exists() ? { id: vaultSnap.id, ...vaultSnap.data() } : null;
    } catch (error) {
        console.error('Error getting active vault:', error);
        return null;
    }
}

// ── GitHub Token (Firestore copy) ─────────────────────────────────────────────

async function saveGithubToken(token) {
    if (!currentUser) return;
    try {
        await setDoc(doc(db, 'users', currentUser.uid), { githubToken: token }, { merge: true });
        await saveTokenLocally(token);
        updateTokenStatus();
    } catch (error) {
        console.error('Error saving GitHub token:', error);
        throw error;
    }
}

async function getGithubToken() {
    const memToken = typeof getTokenLocally === 'function' ? getTokenLocally() : '';
    if (memToken) return memToken;
    if (!currentUser) return null;
    try {
        const userDocSnap = await getDoc(doc(db, 'users', currentUser.uid));
        return userDocSnap.data()?.githubToken || null;
    } catch (error) {
        console.error('Error getting GitHub token:', error);
        return null;
    }
}

// ── Collapsed Folder State ────────────────────────────────────────────────────

async function saveCollapsedState() {
    if (!currentUser) return;
    try {
        await setDoc(
            doc(db, 'users', currentUser.uid),
            { collapsedFolders: [...collapsedFolders] },
            { merge: true }
        );
    } catch (error) {
        console.error('Error saving collapsed state:', error);
    }
}

// ── Collapsed Folder Load ─────────────────────────────────────────────────────

async function loadCollapsedState() {
    if (!currentUser) return;
    try {
        const userDocSnap = await getDoc(doc(db, 'users', currentUser.uid));
        const savedState  = userDocSnap.data()?.collapsedFolders || [];
        collapsedFolders  = new Set(savedState);
        notifyState('collapsedFolders');
    } catch (e) {
        console.error('Error loading collapsed state:', e);
    }
}

// ── Expose to global scope for non-module scripts ─────────────────────────────
window.loadUserData       = loadUserData;
window.getVaults          = getVaults;
window.addVault           = addVault;
window.deleteVault        = deleteVault;
window.setActiveVault     = setActiveVault;
window.getActiveVault     = getActiveVault;
window.saveGithubToken    = saveGithubToken;
window.getGithubToken     = getGithubToken;
window.saveCollapsedState = saveCollapsedState;
window.loadCollapsedState = loadCollapsedState;
