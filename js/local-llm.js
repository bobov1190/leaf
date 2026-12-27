(function () {
    'use strict';
    const LLM_URL = 'http://127.0.0.1:8080/v1/chat/completions';
    async function chat(body, signal) {
        const res = await fetch(LLM_URL, {
            method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: 'lfm3', ...body }),
        }).catch(e => {
            if (e.name === 'AbortError' || e.name === 'TimeoutError') throw e;
            throw new Error('Локальная модель не отвечает. Запусти D:\\AI\\start-lfm.bat');
        });
        if (!res.ok) {
            const err = await res.json().catch(() => null);
            throw new Error(err?.error?.message || 'LFM: ошибка ' + res.status);
        }
        return res;
    }
    window.LeafLLM = { chat };
})();
