<script setup>
import Dimension from '/WebSharedComponents/DataInput/Dimension.vue'
import { useTaskQueueStore } from '../../../stores/taskQueue'
</script>

<script>
import { reportNotice } from '/WebSharedComponents/assets/js/notices.js'
import { CONFIGURABLE_SHAPES, checkEngineDimensions, configurableFamilyOf, configuredShape, derivedDimensions, lengthText, missingDimensions } from './configurableShapes.js'

/**
 * The dimensions of a core that has no catalogue shape (rod, h, molded), typed in the core part (ABT #3679). Boxes
 * start empty: no size is made up. Every change is given to the core panel as a draft, { family, missing, shape },
 * where shape is null while a dimension is missing; the design keeps its core until the panel applies the draft.
 */
export default {
    emits: ['draft'],
    props: {
        dataTestLabel: { type: String, default: '' },
        masStore: { type: Object, required: true },
        family: { type: String, required: true },
        readOnly: { type: Boolean, default: false },
        /** Bumped when the design's core was put back or replaced (undo, a loaded file): read it again. */
        reload: { type: Number, default: 0 },
    },
    data() {
        return {
            taskQueueStore: useTaskQueueStore(),
            values: this.emptyValues(),
            forceUpdate: 0,
        };
    },
    computed: {
        shapeInfo() {
            return CONFIGURABLE_SHAPES[this.family];
        },
        derived() {
            const values = derivedDimensions(this.family, this.values);
            return Object.entries(this.shapeInfo.derived ?? {}).map(([letter, { name }]) => ({ letter, name, value: values[letter] ?? null }));
        },
    },
    watch: {
        family() {
            this.open();
        },
        reload() {
            this.open();
        },
    },
    mounted() {
        this.checkLetters();
        this.open();
    },
    beforeUnmount() {
        this.taskQueueStore.coreDimensionFocusedSet(null);
        this.$emit('draft', null);
    },
    methods: {
        lengthText,
        emptyValues() {
            return Object.fromEntries(Object.keys(CONFIGURABLE_SHAPES[this.family].dimensions).map((letter) => [letter, null]));
        },
        async checkLetters() {
            try {
                checkEngineDimensions(this.family, await this.taskQueueStore.getShapeFamilyDimensionLetters(this.family));
            }
            catch (error) {
                reportNotice('ERROR', 'Core', String(error?.message ?? error));
            }
        },
        /** The design's own dimensions when its core is of this family; empty boxes, a draft, when it is not. */
        async open() {
            const shape = this.masStore.mas.magnetic.core?.functionalDescription?.shape;
            const values = this.emptyValues();
            if (configurableFamilyOf(shape) !== this.family) {
                this.show(values);
                this.changed();
                return;
            }
            const read = this.reading = Symbol('reading');
            for (const letter of Object.keys(values)) {
                const dimension = shape.dimensions?.[letter];
                if (dimension == null) continue;
                values[letter] = typeof dimension === 'number' ? dimension : await this.taskQueueStore.resolveDimensionWithTolerance(dimension);
            }
            if (this.reading !== read) return;
            this.show(values);
            this.$emit('draft', null);
        },
        show(values) {
            this.reading = null;
            this.values = values;
            this.forceUpdate += 1;
        },
        changed() {
            this.reading = null;
            const missing = missingDimensions(this.family, this.values);
            this.$emit('draft', { family: this.family, missing, shape: missing.length > 0 ? null : configuredShape(this.family, this.values) });
        },
    },
}
</script>

<template>
    <div class="core-dimensions" :data-cy="dataTestLabel + '-CoreDimensions'">
        <div
            v-for="(dimension, letter) in shapeInfo.dimensions"
            :key="family + letter"
            class="core-dimension"
            @focusin="taskQueueStore.coreDimensionFocusedSet(letter)"
            @focusout="taskQueueStore.coreDimensionFocusedSet(null)"
        >
            <Dimension
                class="text-left"
                :name="letter"
                :replaceTitle="dimension.name"
                :tooltip="dimension.tooltip"
                unit="m"
                :dataTestLabel="dataTestLabel + '-CoreDimension-' + letter"
                :optional="true"
                :allowZero="dimension.optional === true"
                :min="1e-6"
                :unitMin="1e-6"
                :unitMax="1"
                :defaultZeroUnit="0.001"
                :disabled="readOnly"
                :modelValue="values"
                :forceUpdate="forceUpdate"
                :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                @update="changed"
            />
        </div>
        <div v-for="each in derived" :key="each.letter" class="core-dimension-derived" :data-cy="dataTestLabel + '-CoreDimension-' + each.letter">
            <span :style="$styleStore.magneticBuilder.inputTitleFontSize">{{ each.name }}</span>
            <span>{{ each.value == null ? '—' : lengthText(each.value) }}</span>
        </div>
    </div>
</template>

<style scoped>
.core-dimensions {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.2rem 0 0.35rem;
    width: 100%;
}
.core-dimension-derived {
    display: flex;
    justify-content: space-between;
    padding-right: 0.5rem;
    color: var(--p-white);
}
</style>
