import { defineStore } from 'pinia'
import { ref, watch, effectScope } from 'vue'

// The coil panels of each MAS store with a wind asked for and not finished: from the request (which
// waits settingsStore.waitingTimeAfterChange) until the wound coil is in the design or the engine refused
// it. A simulation asked for by hand waits for them (CoilInfo): one started meanwhile answers for the coil
// the wind is about to replace, and with automatic simulation off nothing simulates the new one (ABT #3499).
export const usePendingWindsStore = defineStore("pendingWinds", () => {
    // MAS store id -> the panels (one symbol each) with a wind pending.
    const panels = ref({});

    function started(masStoreId, panel) {
        panels.value = { ...panels.value, [masStoreId]: [...(panels.value[masStoreId] ?? []), panel] };
    }

    function ended(masStoreId, panel) {
        const pending = panels.value[masStoreId] ?? [];
        if (!pending.includes(panel)) throw new Error(`A wind of '${masStoreId}' ended that was never asked for`);
        panels.value = { ...panels.value, [masStoreId]: pending.filter((other) => other !== panel) };
    }

    function isPending(masStoreId) {
        return (panels.value[masStoreId] ?? []).length > 0;
    }

    // A promise of the end of the winds pending now, or null when there is none. A panel that opens asks before
    // it reports its own: the panel it replaces may still be winding what the user changed last, and one that
    // read the coil before that landed wound it back to what it was (ABT #2998).
    function pendingNowEnded(masStoreId) {
        const earlier = panels.value[masStoreId] ?? [];
        if (earlier.length === 0) return null;
        return new Promise((resolve) => {
            effectScope(true).run(() => {
                const stop = watch(() => earlier.some((panel) => panels.value[masStoreId].includes(panel)), (pending) => {
                    if (!pending) {
                        stop();
                        resolve();
                    }
                });
            });
        });
    }

    return { panels, started, ended, isPending, pendingNowEnded };
});

/**
 * Reports a coil panel's winds to the store. `isWinding` is the panel's own flag (tryingToSend). The watcher
 * is outside the component's scope because a wind the engine is running when the panel unmounts still lands
 * in the design; a panel that unmounts with its wind only scheduled must run it or lower the flag itself.
 */
export function reportPendingWinds(masStoreId, isWinding) {
    const store = usePendingWindsStore();
    const panel = Symbol(masStoreId);
    effectScope(true).run(() => {
        watch(isWinding, (winding, before) => {
            if (winding) store.started(masStoreId, panel);
            else if (before) store.ended(masStoreId, panel);
        }, { immediate: true, flush: 'sync' });
    });
}
