import { defineStore } from 'pinia'
import { ref } from 'vue'

/**
 * What a simulation's outputs depend on: the operating points and the magnetic (the design requirements
 * are judged against the outputs, they do not change them). Outputs are the answer for what is on screen
 * only while this is unchanged.
 */
export function designSignature(mas) {
    return `${JSON.stringify(mas.inputs?.operatingPoints)}\n${JSON.stringify(mas.magnetic)}`;
}

// MKF's findings on the last simulation of each MAS store (ABT #1855): simulate returns numbers for
// every operating point and analyze_results says which of them describe a saturating core, a voltage
// that is not volt-second balanced, a temperature above a limit or a core past its material's data,
// each naming its operating point. They are MKF's verdict on those outputs, not part of the MAS, so
// they live here and are replaced by every simulation and dropped when a simulation fails.
export const useSimulationFindingsStore = defineStore("simulationFindings", () => {
    // MAS store id -> [{operatingPointIndex, operatingPointName?, code, message}]
    const findingsByMas = ref({});

    // MAS store id -> { operating point index: W }: the core losses just before MKF held the core at its material's
    // data limit, which the panels show instead of the held core's (Coil Info computes them for its finding).
    const lossesBeforeHold = ref({});

    function lossesBeforeHoldSet(masStoreId, operatingPointIndex, losses) {
        lossesBeforeHold.value = { ...lossesBeforeHold.value, [masStoreId]: { ...lossesBeforeHold.value[masStoreId], [operatingPointIndex]: losses } };
    }

    /** null until known, and when the core of the last simulation was not held. */
    function lossesBeforeHoldOf(masStoreId, operatingPointIndex) {
        return lossesBeforeHold.value[masStoreId]?.[operatingPointIndex] ?? null;
    }

    function forgetHolds(masStoreId) {
        if (masStoreId in lossesBeforeHold.value) {
            const { [masStoreId]: dropped, ...kept } = lossesBeforeHold.value;
            lossesBeforeHold.value = kept;
        }
    }

    function set(masStoreId, findings) {
        forgetHolds(masStoreId);
        findingsByMas.value = { ...findingsByMas.value, [masStoreId]: findings };
    }

    function clear(masStoreId) {
        forgetHolds(masStoreId);
        if (masStoreId in findingsByMas.value) {
            const { [masStoreId]: dropped, ...kept } = findingsByMas.value;
            findingsByMas.value = kept;
        }
    }

    function of(masStoreId) {
        return findingsByMas.value[masStoreId] ?? [];
    }

    /** Whether MKF has answered for the stored outputs: an answer without findings is not the same as no answer yet. */
    function answered(masStoreId) {
        return masStoreId in findingsByMas.value;
    }

    // MAS store id -> the designSignature its stored outputs were simulated for (design-flow P4/P5: the bench's
    // strip and sheet show outputs only for the design on screen), and how many simulations are on their way.
    const simulatedFor = ref({});
    const simulating = ref({});

    // MAS store id -> whether a coil just wound is about to be simulated (ABT #4370).
    const simulationDue = ref({});

    function simulationDueSet(masStoreId, due) {
        simulationDue.value = { ...simulationDue.value, [masStoreId]: due };
    }

    function simulationStarted(masStoreId) {
        simulating.value = { ...simulating.value, [masStoreId]: (simulating.value[masStoreId] ?? 0) + 1 };
        refusals.value = { ...refusals.value, [masStoreId]: null };
    }

    // MAS store id -> why MKF refused to simulate, and the designSignature it refused; null once a simulation starts.
    // `stopped`: the engine never answered (it ran out of time or was restarted), which is no refusal (ABT #4322).
    const refusals = ref({});

    function simulationRefused(masStoreId, signature, message, stopped = false) {
        refusals.value = { ...refusals.value, [masStoreId]: { signature, message, stopped } };
    }

    /** The engine's reason for not simulating the design on screen, or null (ABT #3680). */
    function refusalOf(masStoreId, mas) {
        const refusal = refusals.value[masStoreId];
        return refusal != null && refusal.signature === designSignature(mas) ? refusal.message : null;
    }

    /** Whether the simulation of the design on screen was stopped before the engine answered. */
    function simulationStopped(masStoreId, mas) {
        return refusalOf(masStoreId, mas) != null && refusals.value[masStoreId].stopped;
    }

    /** `signature`: the design the outputs now held are for; null when the simulation failed and left none. */
    function simulationEnded(masStoreId, signature) {
        const running = simulating.value[masStoreId] ?? 0;
        if (running <= 0) throw new Error(`A simulation of '${masStoreId}' ended that never started`);
        simulating.value = { ...simulating.value, [masStoreId]: running - 1 };
        simulatedFor.value = { ...simulatedFor.value, [masStoreId]: signature };
    }

    /** 'current': the outputs are this design's; 'simulating': they are an earlier state's and a new simulation is on its way or about to start; 'stale': neither. */
    function outputsState(masStoreId, mas) {
        if (simulatedFor.value[masStoreId] != null && simulatedFor.value[masStoreId] === designSignature(mas)) return 'current';
        return (simulating.value[masStoreId] ?? 0) > 0 || simulationDue.value[masStoreId] === true ? 'simulating' : 'stale';
    }

    return { findingsByMas, set, clear, of, answered, lossesBeforeHold, lossesBeforeHoldSet, lossesBeforeHoldOf, simulatedFor, simulating, simulationDue, simulationDueSet, simulationStarted, simulationEnded, outputsState, refusals, simulationRefused, refusalOf, simulationStopped };
});
