// Личные наборы глав: названия и группировка репозиториев. Даты берутся из коммитов.
// skip — день массовой заливки архивов: он не говорит, когда шла работа.
const BULK = '2026-11-28';

export const PRESETS = {
    bobov1190: {
        2026: [
            { name: 'Yuppi', repos: ['yuppinews', 'yuppinewsletter'] },
            { name: 'YNews', repos: ['mobile-ynews', 'desktop-ynews', 'newsfetcher', 'kunuzparser'] },
            { name: 'Telephony AI', repos: ['ai-callcenter', 'phoneApi', 'aisterisk', 'aisterisk-kazakh', 'aiphonecalling', 'telephony-gen3'], skip: BULK },
            { name: 'Efira', repos: ['efira'] },
            { name: 'yuppivibe + ycenter', repos: ['ycenter', 'ycenterpres', 'yuppivibe'], skip: BULK },
            { name: 'LEAF', repos: ['leaf'] },
            // период с картинки: в GitHub у проекта только заливка
            { name: 'AI-parking', repos: [], from: '2026-10-01', to: '2026-10-31' },
            { name: 'FADECODE', repos: ['fadecode'] },
            { name: 'Voice MQTT', repos: ['voice_mqtt_controller', 'voice-mqtt-controller'] },
            { name: 'DOROTHY', repos: ['dorothy'] },
            { name: 'CTRL+T', repos: ['ctrl-t-full'], skip: BULK },
        ],
    },
};

/** → { list: главы с датами, undated: названия без достоверных дат, groups: какие репозитории входят в какую главу } или null. */
export function presetChapters(login, year, repos) {
    const preset = PRESETS[login]?.[year];
    if (!preset) return null;
    const list = [], undated = [];
    for (const p of preset) {
        const days = Object.entries(repos)
            .filter(([full]) => p.repos.includes(full.split('/').pop()))
            .flatMap(([, d]) => Object.keys(d))
            .filter(d => d !== p.skip).sort();
        const from = p.from || days[0], to = p.to || days[days.length - 1];
        // Все коммиты главы уложились в 1–2 дня и период не задан вручную — это день заливки, а не работа.
        const dump = !p.from && new Set(days).size <= 2;
        if (from) list.push({ name: p.name, from, to, ...(dump ? { dump: true } : {}) }); else undated.push(p.name);
    }
    return { list: list.sort((a, b) => a.from.localeCompare(b.from)), undated, groups: preset.map(p => ({ name: p.name, repos: p.repos })) };
}
