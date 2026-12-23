<script>
import { waitForMkf } from '/WebSharedComponents/assets/js/mkfRuntime.js'
import { sanitizeSvg, sanitizeAnimatedSvg } from '/WebSharedComponents/assets/js/sanitize.js'

/**
 * Drawings MKF makes of the design at the operating point shown, for the bench's dock (design-flow P10): the B-H loop
 * over the period beside the current and B that drive it, or the thermal circuit MKF solves for the temperature.
 * Every picture is the engine's (Painter); an engine that cannot draw one says why, and the reason is shown.
 */
export const EngineDrawing = Object.freeze({
    BhLoopAnimation: 'bhLoopAnimation',
    BhWaveformAnimation: 'bhWaveformAnimation',
    ThermalCircuit: 'thermalCircuit',
});

// Each drawing: the engine function and what it is.
const DRAWINGS = Object.freeze({
    [EngineDrawing.BhLoopAnimation]: { binding: 'plot_bh_loop_animation', title: 'B-H loop over the period', animated: true },
    [EngineDrawing.BhWaveformAnimation]: { binding: 'plot_bh_waveform_animation', title: 'Current and flux density over the period', animated: true },
    [EngineDrawing.ThermalCircuit]: { binding: 'plot_thermal_circuit', title: 'Thermal circuit', animated: false },
});

export default {
    props: {
        masStore: { type: Object, required: true },
        operatingPointIndex: { type: Number, required: true },
        drawings: { type: Array, required: true },
        dataTestLabel: { type: String, required: true },
    },
    data() {
        return {
            shown: {},
        };
    },
    computed: {
        /** What the drawings depend on: the wound magnetic and the operating point shown. */
        signature() {
            const magnetic = this.masStore.mas?.magnetic;
            const operatingPoint = this.masStore.mas?.inputs?.operatingPoints?.[this.operatingPointIndex];
            if (magnetic?.coil?.turnsDescription == null || operatingPoint == null) return null;
            return JSON.stringify({ magnetic, operatingPoint });
        },
        items() {
            return this.drawings.map((key) => {
                if (!(key in DRAWINGS)) throw new Error(`Unknown engine drawing '${key}'`);
                return { key, title: DRAWINGS[key].title, ...(this.shown[key] ?? { state: 'waiting' }) };
            });
        },
    },
    watch: {
        signature: { handler: 'draw', immediate: true },
    },
    methods: {
        async draw(signature) {
            this.shown = Object.fromEntries(this.drawings.map((key) => [key, { state: signature == null ? 'notWound' : 'drawing' }]));
            if (signature == null) return;
            const { magnetic, operatingPoint } = JSON.parse(signature);
            const mkf = await waitForMkf();
            await Promise.all(this.drawings.map(async (key) => {
                const binding = DRAWINGS[key].binding;
                let answer;
                if (typeof mkf[binding] !== 'function') {
                    answer = { state: 'failed', reason: `This engine cannot draw it (${binding}): it needs a newer engine` };
                } else {
                    try {
                        const result = await mkf[binding](JSON.stringify(magnetic), JSON.stringify(operatingPoint));
                        answer = typeof result === 'string' && result.startsWith('<svg')
                            ? { state: 'drawn', svg: DRAWINGS[key].animated ? sanitizeAnimatedSvg(result) : sanitizeSvg(result) }
                            : { state: 'failed', reason: String(result).replace(/^Exception:\s*/, '') };
                    } catch (error) {
                        answer = { state: 'failed', reason: error?.message ?? String(error) };
                    }
                }
                // Only the answer for the design still shown is kept.
                if (signature === this.signature) this.shown = { ...this.shown, [key]: answer };
            }));
        },
    },
}
</script>

<template>
    <div class="bed" :data-cy="dataTestLabel">
        <figure v-for="item in items" :key="item.key" class="bed-item" :class="`bed-item-${item.key}`" :data-cy="dataTestLabel + '-' + item.key" :data-state="item.state">
            <figcaption>{{ item.title }}</figcaption>
            <div v-if="item.state === 'drawn'" class="bed-svg" v-html="item.svg"></div>
            <p v-else-if="item.state === 'failed'" class="bed-failed" :data-cy="dataTestLabel + '-' + item.key + '-reason'">The engine could not draw it: {{ item.reason }}</p>
            <p v-else-if="item.state === 'notWound'" class="bed-note">It needs a wound coil and an operating point.</p>
            <p v-else class="bed-note">The engine is drawing it...</p>
        </figure>
    </div>
</template>

<style scoped>
.bed {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    padding: 0.5rem 0.75rem;
}
.bed-item {
    flex: 1 1 22rem;
    min-width: 0;
    margin: 0;
}
.bed-item figcaption {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--p-gray-500);
    margin-bottom: 0.25rem;
}
/* MKF paints these graphs for a light page. Its neutral greys take the page's colours here, by their attribute; the
   colours that mean something (curves, conduction, ambient) stay the engine's. */
.bed-svg {
    color: var(--p-white);
}
.bed-svg :deep(svg) {
    display: block;
    width: 100%;
    height: auto;
    max-height: 34rem;
}
.bed-svg :deep(text[fill="#222222"]),
.bed-svg :deep(text[fill="#333333"]),
.bed-svg :deep(text[fill="#444444"]),
.bed-svg :deep(text[fill="#666666"]),
.bed-svg :deep(text[fill="#000000"]) {
    fill: currentColor;
}
.bed-svg :deep([stroke="#222222"]),
.bed-svg :deep([stroke="#333333"]),
.bed-svg :deep([stroke="#444444"]),
.bed-svg :deep([stroke="#666666"]) {
    stroke: var(--p-gray-500);
}
.bed-svg :deep([stroke="#e4e4e4"]) {
    stroke: color-mix(in srgb, currentColor 14%, transparent);
}
.bed-svg :deep(rect[fill="#ffffff"]) {
    fill: transparent;
}
/* The thermal circuit is a map of many small nodes: as wide as the dock, however tall that makes it. */
.bed-item-thermalCircuit :deep(svg) {
    max-height: none;
}
.bed-item-thermalCircuit :deep(circle[fill="#ffffff"]) {
    fill: var(--p-dark);
}
.bed-failed {
    color: var(--p-danger);
    font-size: 0.85rem;
}
.bed-note {
    color: var(--p-gray-500);
    font-size: 0.85rem;
}
</style>
