import { defineStore } from 'pinia'
import { ref, watch, effectScope } from 'vue'

// How many coil panels of each MAS store have a wind asked for and not finished: from the request (which
// waits settingsStore.waitingTimeAfterChange) until the wound coil is in the design or the engine refused
// it. A simulation asked for by hand waits for them (CoilInfo): one started meanwhile answers for the coil
// the wind is about to replace, and with automatic simulation off nothing simulates the new one (ABT #3499).
export const usePendingWindsStore = defineStore("pendingWinds", () => {
    // MAS store id -> number of panels with a wind pending.
    const panels = ref({});

    function started(masStoreId) {
        panels.value = { ...panels.value, [masStoreId]: (panels.value[masStoreId] ?? 0) + 1 };
    }

    function ended(masStoreId) {
        const pending = panels.value[masStoreId] ?? 0;
        if (pending <= 0) throw new Error(`A wind of '${masStoreId}' ended that was never asked for`);
        panels.value = { ...panels.value, [masStoreId]: pending - 1 };
    }

    function isPending(masStoreId) {
        return (panels.value[masStoreId] ?? 0) > 0;
    }

    return { panels, started, ended, isPending };
});

/**
 * Reports a coil panel's winds to the store. `isWinding` is the panel's own flag (tryingToSend). The watcher
 * is outside the component's scope because a wind the engine is running when the panel unmounts still lands
 * in the design; a panel that unmounts with its wind only scheduled must lower the flag itself.
 */
export function reportPendingWinds(masStoreId, isWinding) {
    const store = usePendingWindsStore();
    effectScope(true).run(() => {
        watch(isWinding, (winding, before) => {
            if (winding) store.started(masStoreId);
            else if (before) store.ended(masStoreId);
        }, { immediate: true, flush: 'sync' });
    });
}
