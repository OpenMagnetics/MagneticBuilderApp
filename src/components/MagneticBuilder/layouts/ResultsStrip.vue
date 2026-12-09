<script>
import { useTaskQueueStore } from '../../../stores/taskQueue'
import { useSimulationFindingsStore } from '../../../stores/simulationFindings'
import { formatInductance, formatPower, formatTemperature } from '/WebSharedComponents/assets/js/utils.js'
import { resultCells, ResultQuantity } from './resultsStrip.js'

/**
 * The bench's results strip (design-flow plan 1, P4): the last simulation's magnetizing and leakage
 * inductance, losses, loss density and hottest point for the operating point shown, always under the
 * drawing. A read zone: no links, no controls; the split of a number is on hover.
 */
function formatQuantity(value, quantity) {
    if (quantity === ResultQuantity.PowerDensity) return `${Number(value.toPrecision(3))} W/cm³`;
    const shown = {
        [ResultQuantity.Inductance]: formatInductance,
        [ResultQuantity.Power]: formatPower,
        [ResultQuantity.Temperature]: formatTemperature,
    }[quantity](value);
    return `${shown.label} ${shown.unit}`;
}

export default {
    props: {
        masStore: { type: Object, required: true },
        operatingPointIndex: { type: Number, required: true },
        dataTestLabel: { type: String, required: true },
    },
    data() {
        return {
            taskQueueStore: useTaskQueueStore(),
            findingsStore: useSimulationFindingsStore(),
            maximumDimensions: null,
            dimensionsError: null,
        };
    },
    computed: {
        /** A design started empty has no operating point, so nothing is simulated (ABT #3511). */
        noOperatingPoints() {
            return !(this.masStore.mas?.inputs?.operatingPoints?.length > 0);
        },
        outputsState() {
            return this.findingsStore.outputsState(this.masStore.$id, this.masStore.mas);
        },
        cells() {
            return resultCells(this.masStore.mas, this.operatingPointIndex, this.findingsStore.of(this.masStore.$id), this.maximumDimensions, this.outputsState)
                .map((cell) => ({
                    ...cell,
                    shown: cell.value == null ? '–' : formatQuantity(cell.value, cell.quantity),
                    hover: this.hoverOf(cell),
                }));
        },
        /** What the box depends on: the wound magnetic. */
        dimensionsSignature() {
            const magnetic = this.masStore.mas?.magnetic;
            if (magnetic?.coil?.turnsDescription == null || magnetic?.core?.processedDescription == null) return null;
            return JSON.stringify({ core: magnetic.core, coil: magnetic.coil });
        },
    },
    watch: {
        dimensionsSignature: { handler: 'fetchDimensions', immediate: true },
    },
    methods: {
        hoverOf(cell) {
            const lines = [];
            if (this.outputsState === 'simulating' && cell.value != null) lines.push('From an earlier state of the design: the simulation of this one is on its way');
            if (cell.danger != null) lines.push(cell.danger);
            if (cell.parts.length > 0) lines.push(cell.parts.map((part) => `${part.name} ${formatQuantity(part.value, cell.quantity)}`).join(', '));
            if (cell.note != null) lines.push(cell.note);
            if (cell.key === 'lossDensity' && this.dimensionsError != null) lines.push(`The engine could not give the part's box: ${this.dimensionsError}`);
            return lines.length > 0 ? lines.join('\n') : null;
        },
        async fetchDimensions(signature) {
            this.maximumDimensions = null;
            this.dimensionsError = null;
            if (signature == null) return;
            try {
                const dimensions = await this.taskQueueStore.getMaximumDimensions(this.masStore.mas.magnetic);
                if (signature === this.dimensionsSignature) this.maximumDimensions = dimensions;
            } catch (error) {
                if (signature === this.dimensionsSignature) this.dimensionsError = error?.message ?? String(error);
            }
        },
    },
}
</script>

<template>
    <div class="rstrip" :class="{ 'rstrip-busy': outputsState === 'simulating' }" :data-cy="dataTestLabel + '-Bench-Results'" :data-outputs="outputsState" aria-label="Results, read only">
        <div
            v-for="cell in cells"
            :key="cell.key"
            class="rstrip-cell"
            :class="{ 'rstrip-danger': cell.danger != null }"
            :title="cell.hover"
            :data-cy="dataTestLabel + '-Bench-Results-' + cell.key"
            :data-value="cell.value"
        >
            <span class="rstrip-title">{{ cell.title }}</span>
            <b class="rstrip-value" :data-cy="dataTestLabel + '-Bench-Results-' + cell.key + '-value'">{{ cell.shown }}</b>
        </div>
        <p v-if="noOperatingPoints" class="rstrip-note" role="status" :data-cy="dataTestLabel + '-Bench-Results-no-operating-point'">
            No numbers yet: the design has no operating point to simulate. Add one in Specify, under operating points.
        </p>
    </div>
</template>

<style scoped>
/* Every value is shown whole (ABT #3276): a cell is never narrower than its value, and on a narrow canvas the
   cells wrap onto a second row. The 1px gap over the rule colour draws the lines between cells in both rows. */
.rstrip {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    gap: 1px;
    border-top: 1px solid var(--p-gray-800);
    background: var(--p-gray-800);
}
.rstrip-note {
    flex: 1 0 100%;
    margin: 0;
    padding: 0.3rem 0.75rem;
    font-size: 0.8rem;
    color: var(--p-warning);
    background: var(--p-dark);
}
.rstrip-cell {
    flex: 1 1 0;
    padding: 0.4rem 0.75rem;
    background: var(--p-dark);
}
.rstrip-title {
    display: block;
    font-size: 0.75rem;
    line-height: 1.25;
    color: var(--p-gray-500);
}
.rstrip-value {
    display: block;
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--p-white);
    white-space: nowrap;
}
.rstrip-busy .rstrip-value {
    opacity: 0.5;
}
.rstrip-danger .rstrip-value {
    color: var(--p-danger);
}
</style>
