<script>
import { useTaskQueueStore } from '../../../stores/taskQueue'
import { CONFIGURABLE_SHAPES, configurableFamilyOf, lengthText } from '../Core/configurableShapes.js'
import { coreDimensionLines, Labels } from './coreDimensionLines.js'

/**
 * The core's dimensions, named in full, over the engine's drawing beside it (its parent's), while the core of a
 * rod, h or moulded design is being edited (ABT #3679). The dimension being typed is the highlighted one.
 */
export default {
    props: {
        dataTestLabel: { type: String, default: '' },
        masStore: { type: Object, required: true },
        /** Bumped each time the engine's drawing is on screen. */
        drawn: { type: Number, default: 0 },
    },
    data() {
        return { Labels, taskQueueStore: useTaskQueueStore(), lines: [], labels: Labels.OneLine };
    },
    computed: {
        shape() {
            const shape = this.masStore.mas.magnetic?.core?.functionalDescription?.shape;
            return configurableFamilyOf(shape) == null ? null : shape;
        },
        focused() {
            return this.taskQueueStore.coreDimensionFocused;
        },
    },
    watch: {
        drawn() {
            this.measure();
        },
        shape() {
            this.lines = [];
        },
    },
    mounted() {
        this.observer = new ResizeObserver(() => this.measure());
        this.observer.observe(this.$el.parentElement);
        this.measure();
    },
    beforeUnmount() {
        this.observer.disconnect();
        this.measuring = null;
    },
    methods: {
        async measure() {
            const measuring = this.measuring = Symbol('measuring');
            const shape = this.shape;
            if (shape == null) {
                this.lines = [];
                return;
            }
            const values = {};
            for (const [letter, dimension] of Object.entries(shape.dimensions)) {
                values[letter] = typeof dimension === 'number' ? dimension : await this.taskQueueStore.resolveDimensionWithTolerance(dimension);
            }
            await new Promise((resolve) => requestAnimationFrame(resolve));
            if (this.measuring !== measuring) return;
            const holder = this.$el.parentElement;
            // The engine's Painter classes the core's pieces "ferrite", whatever their material.
            const pieces = [...holder.querySelectorAll('svg:not(.core-dimension-lines) .ferrite')].map((piece) => piece.getBoundingClientRect()).filter(({ width }) => width > 0);
            if (pieces.length === 0) {
                this.lines = [];
                return;
            }
            // The wire and the insulation around the core: a line beside it stands clear of them.
            const wound = [...holder.querySelectorAll('svg:not(.core-dimension-lines) :is(.copper, .bobbin)')].map((piece) => piece.getBoundingClientRect().right);
            const origin = holder.getBoundingClientRect();
            const box = {
                left: Math.min(...pieces.map((piece) => piece.left)) - origin.left + holder.scrollLeft,
                right: Math.max(...pieces.map((piece) => piece.right)) - origin.left + holder.scrollLeft,
                clear: Math.max(...pieces.map((piece) => piece.right), ...wound) - origin.left + holder.scrollLeft,
                top: Math.min(...pieces.map((piece) => piece.top)) - origin.top + holder.scrollTop,
                bottom: Math.max(...pieces.map((piece) => piece.bottom)) - origin.top + holder.scrollTop,
            };
            const family = configurableFamilyOf(shape);
            const info = CONFIGURABLE_SHAPES[family];
            const texts = Object.fromEntries(Object.entries(info.dimensions).filter(([letter]) => values[letter] != null)
                .map(([letter, { name }]) => [letter, { name, value: lengthText(values[letter]) }]));
            const { fontFamily, fontSize } = getComputedStyle(this.$refs.lettering);
            const pen = document.createElement('canvas').getContext('2d');
            pen.font = `700 ${fontSize} ${fontFamily}`;   // the focused one's, the widest
            const byLetter = Object.fromEntries(Object.entries(texts).map(([letter, { name, value }]) => [letter, pen.measureText(`${name} ${value}`).width]));
            const labelWidths = { oneLine: Math.max(...Object.values(byLetter)), name: Math.max(...Object.values(texts).map(({ name }) => pen.measureText(name).width)), byLetter };
            const { labels, lines } = coreDimensionLines(family, values, box, origin.width, labelWidths);
            this.labels = labels;
            this.lines = lines.map((line) => ({ ...line, ...texts[line.letter] }));
        },
    },
}
</script>

<template>
    <svg class="core-dimension-lines" :data-cy="dataTestLabel + '-Bench-CoreDimensionLines'" aria-hidden="true">
        <defs>
            <marker v-for="on in [false, true]" :id="'core-dimension-arrow-' + on" :key="on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 1L9 5L0 9z" :class="on ? 'arrow-on' : 'arrow'" />
            </marker>
        </defs>
        <text ref="lettering" aria-hidden="true"></text>
        <g v-for="line in lines" :key="line.letter" :class="{ on: line.letter === focused }" :data-cy="dataTestLabel + '-Bench-CoreDimensionLine-' + line.letter">
            <line v-for="(lead, index) in line.leads" :key="index" class="lead" :x1="lead[0]" :y1="lead[1]" :x2="lead[2]" :y2="lead[3]" />
            <line
                class="measure" :x1="line.x1" :y1="line.y1" :x2="line.x2" :y2="line.y2"
                :marker-start="`url(#core-dimension-arrow-${line.letter === focused})`" :marker-end="`url(#core-dimension-arrow-${line.letter === focused})`"
            />
            <text v-if="labels === Labels.TwoLines && line.leads.length > 0" :x="line.x" :y="line.y - 8" :text-anchor="line.anchor">{{ line.name }} <tspan :x="line.x" dy="1.2em">{{ line.value }}</tspan></text>
            <text v-else-if="labels !== Labels.OnlyFocused || line.letter === focused" :x="line.x" :y="line.y" :text-anchor="line.anchor">{{ line.name }} {{ line.value }}</text>
        </g>
    </svg>
</template>

<style scoped>
.core-dimension-lines {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}
.measure {
    stroke: var(--p-white);
    stroke-width: 1.2;
}
.lead {
    stroke: var(--p-white);
    stroke-width: 0.8;
    stroke-dasharray: 3 3;
    opacity: 0.7;
}
.arrow {
    fill: var(--p-white);
}
.arrow-on {
    fill: var(--p-primary);
}
text {
    fill: var(--p-white);
    font-size: 0.85rem;
    paint-order: stroke;
    stroke: var(--p-dark);
    stroke-width: 4px;
}
.on .measure {
    stroke: var(--p-primary);
    stroke-width: 2.2;
}
.on text {
    font-weight: 700;
}
</style>
