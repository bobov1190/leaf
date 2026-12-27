// OpenRouter key: stored AES-GCM encrypted (token-crypto.js), decrypted only into memory.
(function () {
    'use strict';
    const TC = window.TokenCrypto;
    const ENC = TC.AI_KEY_STORAGE_KEY, PLAIN = TC.AI_KEY_LEGACY_KEY;
    let key = localStorage.getItem(PLAIN) || '';

    async function set(value) {
        key = String(value || '').trim();
        if (!key) { localStorage.removeItem(ENC); localStorage.removeItem(PLAIN); return; }
        const enc = await TC.encryptToken(key);
        if (await TC.decryptToken(enc) !== key) throw new Error('Key encryption failed');
        localStorage.setItem(ENC, enc);
        localStorage.removeItem(PLAIN);       // only after the encrypted copy is verified
    }

    const ready = (async () => {
        try {
            if (key) await set(key);          // migrate the old plaintext key
            else if (localStorage.getItem(ENC)) key = await TC.decryptToken(localStorage.getItem(ENC)) || '';
        } catch (e) { console.warn('[key-vault]', e.message); }
    })();

    window.LeafKey = { get: () => key, set, ready };
})();
