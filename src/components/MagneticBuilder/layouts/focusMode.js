/**
 * Focus mode of the design flow (design-flow plan 1, P7; chosen by Alf on 2026-12-01 among the focus aids): fades
 * what the user is not working on; warnings never fade. Off unless switched on; kept in this browser.
 */
import { ref } from 'vue'

const STORAGE_KEY = 'om.focusMode';
const VALUES = Object.freeze({ on: true, off: false });

function read() {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored == null) return false;
    if (!(stored in VALUES)) throw new Error(`Unknown focus mode '${stored}' stored under ${STORAGE_KEY}; expected on or off`);
    return VALUES[stored];
}

export const focusMode = ref(read());

export function setFocusMode(on) {
    if (typeof on !== 'boolean') throw new Error('Focus mode is on or off');
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    focusMode.value = on;
}
