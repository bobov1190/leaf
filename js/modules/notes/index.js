
import { createRenderer } from './render.js';

export function createNotes(host) {
    return createRenderer({ parse: host.parse });
}
