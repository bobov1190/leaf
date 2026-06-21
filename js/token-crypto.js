// ═══════════════════════════════════════════════════════════════════════════════
// TOKEN-CRYPTO.JS — AES-GCM encryption for sensitive tokens in localStorage
//
// The AES-256-GCM key lives in IndexedDB (leaf-crypto-db), never in localStorage.
// Encrypted payloads use a random 12-byte IV prepended to ciphertext, then
// base64-encoded. Old plaintext tokens are migrated automatically on first use.
//
// Public API (window.TokenCrypto):
//   encryptToken(plaintext: string) → Promise<string>  (base64 IV+ciphertext)
//   decryptToken(encoded: string)   → Promise<string|null>
//   TOKEN_STORAGE_KEY  — localStorage key for encrypted token
//   TOKEN_LEGACY_KEY   — localStorage key used by old plaintext storage
// ═══════════════════════════════════════════════════════════════════════════════

(function () {
    'use strict';

    const DB_NAME    = 'leaf-crypto-db';
    const STORE_NAME = 'keys';
    const KEY_ID     = 'token-enc-key';

    const TOKEN_STORAGE_KEY = 'github_token_enc';
    const TOKEN_LEGACY_KEY  = 'github_token';

    const AI_KEY_STORAGE_KEY = 'leaf_openrouter_key_enc';
    const AI_KEY_LEGACY_KEY  = 'leaf_openrouter_key';

    // ── IndexedDB helpers ─────────────────────────────────────────────────────

    function openCryptoDb() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = e => {
                e.target.result.createObjectStore(STORE_NAME);
            };
            req.onsuccess = e => resolve(e.target.result);
            req.onerror   = ()  => reject(req.error);
        });
    }

    async function idbGet(db, key) {
        return new Promise((resolve, reject) => {
            const tx  = db.transaction(STORE_NAME, 'readonly');
            const req = tx.objectStore(STORE_NAME).get(key);
            req.onsuccess = () => resolve(req.result);
            req.onerror   = () => reject(req.error);
        });
    }

    async function idbPut(db, key, value) {
        return new Promise((resolve, reject) => {
            const tx  = db.transaction(STORE_NAME, 'readwrite');
            const req = tx.objectStore(STORE_NAME).put(value, key);
            req.onsuccess = () => resolve();
            req.onerror   = () => reject(req.error);
        });
    }

    // ── Key management ────────────────────────────────────────────────────────

    let _keyCache = null;

    async function getOrCreateCryptoKey() {
        if (_keyCache) return _keyCache;

        const db  = await openCryptoDb();
        const raw = await idbGet(db, KEY_ID);

        if (raw) {
            _keyCache = await crypto.subtle.importKey(
                'raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']
            );
            return _keyCache;
        }

        // Generate new 256-bit AES-GCM key
        const key = await crypto.subtle.generateKey(
            { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']
        );
        const exported = await crypto.subtle.exportKey('raw', key);
        await idbPut(db, KEY_ID, exported);

        _keyCache = key;
        return _keyCache;
    }

    // ── Public encrypt / decrypt ──────────────────────────────────────────────

    async function encryptToken(plaintext) {
        const key     = await getOrCreateCryptoKey();
        const iv      = crypto.getRandomValues(new Uint8Array(12));
        const encoded = new TextEncoder().encode(plaintext);

        const ciphertext = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv }, key, encoded
        );

        // Prepend IV to ciphertext and base64-encode the whole thing
        const combined = new Uint8Array(iv.length + ciphertext.byteLength);
        combined.set(iv, 0);
        combined.set(new Uint8Array(ciphertext), iv.length);

        return btoa(String.fromCharCode(...combined));
    }

    async function decryptToken(encoded) {
        try {
            const key      = await getOrCreateCryptoKey();
            const combined = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
            const iv         = combined.slice(0, 12);
            const ciphertext = combined.slice(12);

            const decrypted = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv }, key, ciphertext
            );
            return new TextDecoder().decode(decrypted);
        } catch (e) {
            console.warn('[token-crypto] Decryption failed:', e.message);
            return null;
        }
    }

    // ── Expose ────────────────────────────────────────────────────────────────

    window.TokenCrypto = {
        encryptToken,
        decryptToken,
        TOKEN_STORAGE_KEY,
        TOKEN_LEGACY_KEY,
        AI_KEY_STORAGE_KEY,
        AI_KEY_LEGACY_KEY,
    };
})();
