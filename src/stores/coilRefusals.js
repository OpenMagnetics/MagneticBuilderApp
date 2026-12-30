import { defineStore } from 'pinia'
import { ref } from 'vue'
import { describeFailure } from '/WebSharedComponents/assets/js/noticeText.js'
import { engineAbortMessage } from '/WebSharedComponents/assets/js/mkfRuntime.js'

/** Where the engine refused the coil: winding it, or drawing it as it would be wound (real winding). */
export const CoilRefusalSource = Object.freeze({
    Wind: 'wind',
    Drawing: 'drawing',
});

const ACTIVITIES = Object.freeze({
    [CoilRefusalSource.Wind]: 'Winding this coil',
    [CoilRefusalSource.Drawing]: 'Drawing this coil',
});

// The coil MKF refused, per MAS store and source, until the same step succeeds. The refusal is a verdict on the design as set
// ("the wire cannot bend that tightly"), so the bench shows it as a failing row instead of leaving an empty drawing beside
// "Every part is set" (ABT #3920). The code is MKF's ErrorCode; the message is for people.
// `stopped`: the engine never answered (it ran out of time or was restarted), which is no verdict on the coil (ABT #4322).
export const useCoilRefusalsStore = defineStore("coilRefusals", () => {
    // MAS store id -> { source: { code, message, stopped } }
    const byMas = ref({});

    function checkSource(source) {
        if (!Object.values(CoilRefusalSource).includes(source)) throw new Error(`Unknown coil refusal source '${source}'`);
    }

    function refused(masStoreId, source, error) {
        checkSource(source);
        const abort = engineAbortMessage(error, ACTIVITIES[source]);
        const { code, message } = abort != null ? { code: null, message: abort } : describeFailure(error);
        byMas.value = { ...byMas.value, [masStoreId]: { ...byMas.value[masStoreId], [source]: { code, message, stopped: abort != null } } };
    }

    function accepted(masStoreId, source) {
        checkSource(source);
        if (byMas.value[masStoreId]?.[source] == null) return;
        const { [source]: dropped, ...kept } = byMas.value[masStoreId];
        byMas.value = { ...byMas.value, [masStoreId]: kept };
    }

    /** The refusals standing on a design, one per distinct message: [{ source, code, message, stopped }]. */
    function of(masStoreId) {
        const refusals = Object.entries(byMas.value[masStoreId] ?? {}).map(([source, refusal]) => ({ source, ...refusal }));
        return refusals.filter((refusal, index) => refusals.findIndex((other) => other.message === refusal.message) === index);
    }

    return { byMas, refused, accepted, of };
});
