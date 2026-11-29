const CHUNK = 0x8000;

export const encodePath = path => path.split('/').map(encodeURIComponent).join('/');

export function bytesToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += CHUNK) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(bin);
}

export function base64ToBytes(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

export const textToBase64 = text => bytesToBase64(new TextEncoder().encode(text));

export const base64ToText = b64 => new TextDecoder('utf-8').decode(base64ToBytes(b64));
