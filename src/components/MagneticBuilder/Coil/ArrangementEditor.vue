<script>
import { h } from 'vue'
import BasicCoilSelector from './BasicCoilSelector.vue'
import BasicCoilSectionInsulationSelector from './BasicCoilSectionInsulationSelector.vue'
import WindingStudio from '../WindingStudio/WindingStudio.vue'
import Dimension from '/WebSharedComponents/DataInput/Dimension.vue'
import ListOfCharacters from '/WebSharedComponents/DataInput/ListOfCharacters.vue'
import { tooltipsMagneticBuilder } from '/WebSharedComponents/assets/js/texts.js'
import { coreShapeFamily, needsPainterOutline, buildCoreView, buildWindowViews, buildWindingMeta, windingColor, windingGroupsOf, groupingBlockReasonOf, alignmentLabel, columnLabelOf } from '../WindingStudio/geometry.js'
import { blocksOf, patternOf, movedBlock, orderPresets, sharesWith } from './windingOrder.js'

const ALIGNMENTS = ['innerOrTop', 'centered', 'outerOrBottom', 'spread'];
const sentence = (text) => (text === 'centered' ? 'Centre' : text[0].toUpperCase() + text.slice(1));

/** One setting with a few named values: a row of buttons, the current one pressed. */
const Choice = {
    props: { label: String, tooltip: String, options: Array, value: { default: null }, disabled: Boolean, dataCy: String },
    emits: ['choose'],
    render() {
        return h('div', { class: 'arrange-field', title: this.tooltip }, [
            h('span', { class: 'arrange-label', id: this.dataCy }, this.label),
            h('span', { class: 'arrange-seg', role: 'group', 'aria-labelledby': this.dataCy, 'data-cy': this.dataCy }, this.options.map((option) => h('button', {
                type: 'button',
                key: String(option.value),
                class: { 'arrange-on': option.value === this.value },
                'aria-pressed': option.value === this.value,
                disabled: this.disabled || option.blocked != null,
                title: option.blocked ?? null,
                'data-cy': `${this.dataCy}-${option.value}`,
                onClick: () => { if (option.value !== this.value) this.$emit('choose', option.value); },
            }, option.label))),
        ]);
    },
};

/**
 * A number typed in full before it is used: what is being typed is kept while the panel is drawn again around it (a
 * simulation ending did take it back). `accept` turns the text into the value, or undefined to refuse it.
 */
const NumberBox = {
    inheritAttrs: false,
    props: { value: { default: null }, accept: Function },
    emits: ['typed'],
    data() {
        return { draft: null };
    },
    render() {
        return h('input', {
            ...this.$attrs,
            type: 'number',
            value: this.draft ?? this.value ?? '',
            onInput: (event) => { this.draft = event.target.value; },
            onChange: (event) => {
                const value = this.accept(event.target.value.trim());
                this.draft = null;
                if (value === undefined) event.target.value = this.value ?? '';
                else this.$emit('typed', value);
            },
        });
    },
};

/**
 * The Build bench's editor of the arrangement: the order of the sections, then the settings of what is selected (the
 * whole coil, or the section clicked here or on the drawing). The drawing itself is the Winding Studio, placed on the
 * bench's canvas (`drawIn`).
 *
 * It is the classic coil panel (BasicCoilSelector) with another face: its state, its winds and every edit are that
 * panel's own, so nothing here winds the coil by itself.
 */
export default {
    name: 'ArrangementEditor',
    extends: BasicCoilSelector,
    components: { Choice, NumberBox, BasicCoilSectionInsulationSelector, WindingStudio, Dimension, ListOfCharacters },
    emits: ['arrange', 'showTemperature'],
    props: {
        /** The canvas element the editable drawing goes in; null while the canvas shows something else. */
        drawIn: { type: Object, default: null },
        /** What the drawing shows: { colourByWinding, connections, field }. */
        drawingShows: { type: Object, default: null },
        /** Whether the temperature is on the canvas. */
        temperatureShown: { type: Boolean, default: false },
    },
    data() {
        return {
            tooltips: tooltipsMagneticBuilder,
            selectedSectionName: null,
            selectedWindow: 0,
            // The block being dragged and the one it is over, by index in the pattern's blocks.
            draggedBlock: null,
            overBlock: null,
        };
    },
    computed: {
        coil() {
            return this.masStore.mas.magnetic.coil;
        },
        windings() {
            return buildWindingMeta(this.coil);
        },
        windingNames() {
            return this.windings.map((winding) => winding.name);
        },
        toroidal() {
            return coreShapeFamily(this.masStore.mas.magnetic.core) === 't';
        },
        disabled() {
            return this.readOnly || this.placingWinding;
        },
        /** The winding windows with their leg's name; one entry for a toroid. */
        windows() {
            const windows = buildWindowViews(this.coil, this.masStore.mas.magnetic.core);
            if (this.toroidal) return [{ index: 0, label: 'Ring', lateral: false, windingOrder: this.toroidalWindow?.windingOrder ?? null }];
            return windows.map((window) => {
                const leg = this.legs.find((candidate) => candidate.index === (window.column ?? 0));
                return { ...window, label: leg?.label ?? `Window ${window.index + 1}`, lateral: leg?.type === 'lateral' };
            });
        },
        /** What the coil is wound on: a drum has a post, every other core with a window has legs. */
        support() {
            return /^drum/.test(this.masStore.mas.magnetic.core?.functionalDescription?.shape?.family ?? '') ? 'post' : 'leg';
        },
        toroidalWindow() {
            const bobbin = Array.isArray(this.coil.bobbin) ? this.coil.bobbin[0] : this.coil.bobbin;
            return bobbin?.processedDescription?.windingWindows?.[0] ?? null;
        },
        legs() {
            const core = this.masStore.mas.magnetic.core;
            if (this.toroidal || needsPainterOutline(core)) return [];
            const columns = buildCoreView(core)?.columns ?? [];
            return [...columns]
                .sort((a, b) => (a.rect.x + a.rect.width / 2) - (b.rect.x + b.rect.width / 2))
                .map((column) => ({ index: column.index, type: column.type, label: columnLabelOf(columns, column).replace('Center', 'Centre') }));
        },
        window() {
            return this.windows.find((window) => window.index === this.selectedWindow) ?? this.windows[0];
        },
        /** The first window's layout is the panel's own; the others state theirs. MKF reads an unset one as these. */
        layout() {
            if (this.window == null || this.window.index === 0) {
                return { orientation: this.localData.sectionsOrientation, alignment: this.localData.sectionsAlignment };
            }
            return { orientation: this.window.sectionsOrientation ?? 'overlapping', alignment: this.window.sectionsAlignment ?? 'innerOrTop' };
        },
        // A toroid with no stated order is wound back and forth (ABT #2879), a concentric window from the start again.
        windingOrder() {
            return this.window?.windingOrder ?? (this.toroidal ? 'U' : 'Z');
        },
        groups() {
            return windingGroupsOf(this.windings).map((names) => names.map((name) => String(this.windingNames.indexOf(name) + 1)));
        },
        /** The order's blocks with the section each one was wound as (none while a new order is being wound). */
        blocks() {
            const blocks = blocksOf(this.localData.pattern, this.groups);
            const wound = blocks.length === this.conductiveSections.length ? this.conductiveSections : [];
            return blocks.map((block, index) => {
                const names = [...block.digits].map((digit) => this.windingNames[Number(digit) - 1]);
                const section = wound[index]?.partialWindings?.some((partial) => names.includes(partial.winding)) ? wound[index] : null;
                const same = blocks.filter((other) => other.digits[0] === block.digits[0]);
                return {
                    ...block,
                    index,
                    names,
                    title: names.join(' and '),
                    colour: windingColor(this.windingNames, names[0]),
                    // Where it was wound; before it is, where its winding is to go (MAS: the first window unless stated).
                    window: section?.windingWindow ?? this.coil.functionalDescription[Number(block.digits[0]) - 1]?.windingWindow ?? 0,
                    number: same.indexOf(block) + 1,
                    of: same.length,
                    section,
                    layers: section == null ? null : (this.coil.layersDescription ?? []).filter((layer) => layer.type === 'conduction' && layer.section === section.name).length,
                };
            });
        },
        /** One strip of blocks per wound leg. */
        strips() {
            return this.windows
                .map((window) => ({ window, blocks: this.blocks.filter((block) => block.window === window.index) }))
                .filter((strip) => strip.blocks.length > 0);
        },
        presets() {
            const fewestTurns = Math.min(...this.windings.map((winding) => winding.numberTurns));
            return orderPresets(this.localData.pattern, this.groups).map((preset) => ({
                value: preset.pattern,
                label: preset.label,
                blocked: preset.sections > fewestTurns ? `A winding of ${fewestTurns} turn${fewestTurns === 1 ? '' : 's'} cannot be split into ${preset.sections} sections` : null,
            }));
        },
        selected() {
            return this.blocks.find((block) => block.section != null && block.section.name === this.selectedSectionName) ?? null;
        },
        selectedIndex() {
            return this.selected?.index ?? 0;
        },
        selectedData() {
            return this.selected == null ? null : this.localData.dataPerSection[this.selected.index] ?? null;
        },
        selectedWinding() {
            return this.selected == null ? null : this.windings.find((winding) => winding.name === this.selected.names[0]);
        },
        sectionWindow() {
            return this.windows.find((window) => window.index === this.selected?.window) ?? this.windows[0];
        },
        orientationOptions() {
            return this.toroidal
                ? [{ value: 'contiguous', label: 'Side by side' }, { value: 'overlapping', label: 'One over another' }]
                : [{ value: 'overlapping', label: 'One over another' }, { value: 'contiguous', label: `Along the ${this.support}` }];
        },
        sectionAlignmentOptions() {
            return ALIGNMENTS.map((value) => ({ value, label: sentence(this.toroidal ? this.ringLabel(value) : alignmentLabel(value, this.layout.orientation, 'sections', this.window?.lateral)) }));
        },
        turnAlignmentOptions() {
            const orientation = this.selectedData?.layersOrientation;
            return ALIGNMENTS.map((value) => ({ value, label: sentence(this.toroidal ? this.ringLabel(value) : alignmentLabel(value, orientation, 'turns', this.sectionWindow?.lateral)) }));
        },
        windingOrderOptions() {
            return [
                { value: 'U', label: 'U, back and forth' },
                { value: 'Z', label: this.toroidal ? 'Z, back over the top face' : 'Z, back to the start' },
            ];
        },
        /** The two margins of a section, by the walls they keep it away from. */
        marginNames() {
            const orientation = this.sectionWindow?.index === 0 || this.sectionWindow == null ? this.localData.sectionsOrientation : this.sectionWindow.sectionsOrientation;
            if (this.toroidal) return orientation === 'contiguous' ? ['Margin before', 'Margin after'] : ['Outer margin', 'Inner margin'];
            return orientation === 'contiguous' ? ['Left margin', 'Right margin'] : ['Top margin', 'Bottom margin'];
        },
        parallelsOptions() {
            return [
                { value: null, label: 'Automatic' },
                { value: 'windByConsecutiveParallels', label: 'Together' },
                { value: 'windByConsecutiveTurns', label: 'One by one' },
            ];
        },
        parallelsStyle() {
            return this.windingStudioStore.windingStyleOverrides[this.selectedWinding?.name] ?? null;
        },
        /** The windings this one can be wound together with; `reason` says why one cannot. */
        partners() {
            if (this.selectedWinding == null) return [];
            const own = this.selectedWinding.name;
            const group = windingGroupsOf(this.windings).find((names) => names.includes(own)) ?? [];
            return this.windings.filter((winding) => winding.name !== own).map((winding) => ({
                name: winding.name,
                on: group.includes(winding.name),
                reason: group.includes(winding.name) ? null : groupingBlockReasonOf(this.windings, own, winding.name),
            }));
        },
        legOfSelected() {
            return this.sectionWindow?.column ?? 0;
        },
        placedByHand() {
            return this.windingStudioStore.customSectionCount;
        },
    },
    watch: {
        // A new order has other sections: what was selected may be gone.
        conductiveSections(sections) {
            if (this.selectedSectionName != null && !sections.some((section) => section.name === this.selectedSectionName)) {
                this.selectedSectionName = null;
            }
        },
    },
    methods: {
        ringLabel(value) {
            return { innerOrTop: 'start', outerOrBottom: 'end' }[value] ?? value;
        },
        stripTitle(strip) {
            const { index } = strip.window;
            const orientation = index === 0 ? this.localData.sectionsOrientation : strip.window.sectionsOrientation;
            if (this.toroidal) return orientation === 'contiguous' ? 'Around the ring' : 'From the ring towards the centre';
            const leg = this.windows.length > 1 ? strip.window.label : this.legs.length === 0 ? 'Core' : 'Centre leg';
            if (this.support === 'post') return orientation === 'contiguous' ? 'From the top of the post down' : 'From the post outwards';
            return orientation === 'contiguous' ? `${leg}, from the top down` : `${leg}, from the leg outwards`;
        },
        stripStacked(strip) {
            const orientation = strip.window.index === 0 ? this.localData.sectionsOrientation : strip.window.sectionsOrientation;
            return !this.toroidal && orientation === 'contiguous';
        },
        selectBlock(block) {
            if (block.section == null) return;
            this.selectSection(this.selectedSectionName === block.section.name ? null : block.section.name);
        },
        selectSection(name) {
            this.selectedSectionName = name;
            if (this.selected != null) this.selectedWindow = this.selected.window;
        },
        /** Another order of the sections: what was drawn by hand was drawn for the old one, so it goes. */
        setOrder(pattern) {
            if (this.disabled || pattern === this.localData.pattern) return;
            this.dropDrawnSections();
            this.selectedSectionName = null;
            this.localData.pattern = pattern;
            this.localData.repetitions = 1;
            this.oldMagneticCoilHash = null;
            this.oldInputsCoilHash = null;
            this.coilUpdated();
        },
        dropDrawnSections() {
            for (const name of Object.keys(this.windingStudioStore.customSectionRects)) {
                const datum = this.localData.dataPerSection[this.conductiveSections.findIndex((section) => section.name === name)];
                if (datum == null) continue;
                datum.topOrLeftMargin = 0;
                datum.bottomOrRightMargin = 0;
            }
            this.windingStudioStore.clearCustomSectionRects();
        },
        moveBlock(from, to) {
            this.setOrder(patternOf(movedBlock(this.blocks, from, to)));
        },
        /** The block next to the selected one on its own leg, or null at the end of the strip. */
        neighbour(step) {
            const strip = this.strips.find(({ blocks }) => blocks.some((block) => block.index === this.selected?.index));
            const position = strip?.blocks.findIndex((block) => block.index === this.selected.index) ?? -1;
            return strip?.blocks[position + step]?.index ?? null;
        },
        dropBlock(block) {
            const from = this.draggedBlock;
            this.draggedBlock = null;
            this.overBlock = null;
            if (from != null && from !== block.index && this.blocks[from].window === block.window) this.moveBlock(from, block.index);
        },
        setLayout(change) {
            this.setWindowLayoutFromStudio({
                windowIndex: this.window.index,
                sectionsOrientation: this.layout.orientation,
                sectionsAlignment: this.layout.alignment,
                windingOrder: this.windingOrder,
                ...change,
            });
        },
        setSection(change) {
            this.setSectionLayoutFromStudio({
                sectionName: this.selected.section.name,
                turnsAlignment: this.selectedData.turnsAlignment,
                layersOrientation: this.selectedData.layersOrientation,
                windingName: this.selectedWinding.name,
                windingStyle: this.parallelsStyle,
                ...change,
            });
        },
        /** Empty gives the number of layers back to the engine; anything but a whole number is refused. */
        layersFrom(text) {
            if (text === '') return null;
            return Number.isInteger(Number(text)) && Number(text) >= 1 ? Number(text) : undefined;
        },
        shareFrom(text) {
            const percent = Number(text);
            return text !== '' && percent >= 1 && percent <= 99 ? percent / 100 : undefined;
        },
        setShare(index, share) {
            this.resizeProportionsFromStudio(sharesWith(this.localData.proportionPerWinding, index, share));
        },
        togglePartner(partner) {
            const own = this.selectedWinding.name;
            // Letting go of a partner takes that partner out of the group, not this winding.
            if (partner.on) this.interleaveFromStudio({ source: partner.name, target: own, mode: 'ungroup' });
            else this.interleaveFromStudio({ source: own, target: partner.name, mode: 'group' });
        },
    },
}
</script>

<template>
    <div class="arrange" :data-cy="dataTestLabel + '-Arrange'">
        <Teleport v-if="drawIn != null" :to="drawIn">
            <WindingStudio
                :dataTestLabel="dataTestLabel"
                :masStore="masStore"
                :editable="!readOnly"
                :busy="placingWinding"
                :toolbar="false"
                :shows="drawingShows"
                :selected="selectedSectionName"
                :fieldOverlay="fieldOverlaySvg"
                :windingStyleOverrides="windingStudioStore.windingStyleOverrides"
                textColor="var(--p-white)"
                @sectionSelected="selectSection"
                @placeWinding="placeWindingInColumn"
                @resizeProportions="resizeProportionsFromStudio"
                @resizeMargins="resizeMarginsFromStudio"
                @resizeSectionRect="resizeSectionRectFromStudio"
                @interleaveWinding="interleaveFromStudio"
                @requestFieldOverlay="requestFieldOverlayFromStudio"
            />
        </Teleport>
        <p v-else-if="!readOnly" class="arrange-note">
            <button type="button" class="arrange-btn" :data-cy="dataTestLabel + '-Arrange-draw'" @click="$emit('arrange')">Edit on the drawing</button>
        </p>

        <section v-if="showInterleavingOrder && windings.length > 0" class="arrange-group">
            <h3 class="arrange-heading">Order of the sections</h3>
            <div v-for="strip in strips" :key="strip.window.index">
                <span class="arrange-strip-title">{{ stripTitle(strip) }}</span>
                <div class="arrange-strip" :class="{ 'arrange-strip-stacked': stripStacked(strip) }" :data-cy="dataTestLabel + '-Arrange-order-' + strip.window.index">
                    <button
                        v-for="block in strip.blocks"
                        :key="block.index"
                        type="button"
                        class="arrange-block"
                        :class="{ 'arrange-block-on': selected?.index === block.index, 'arrange-block-over': overBlock === block.index && draggedBlock !== block.index }"
                        :style="{ '--winding': block.colour }"
                        :draggable="!disabled"
                        :aria-pressed="selected?.index === block.index"
                        :title="tooltips.arrangeBlock"
                        :data-cy="dataTestLabel + '-Arrange-block-' + block.index"
                        @click="selectBlock(block)"
                        @dragstart="draggedBlock = block.index; $event.dataTransfer.effectAllowed = 'move'; $event.dataTransfer.setData('text/plain', block.title)"
                        @dragover.prevent="overBlock = block.index"
                        @dragleave="overBlock = null"
                        @drop.prevent="dropBlock(block)"
                        @dragend="draggedBlock = null; overBlock = null"
                    >
                        <span class="arrange-block-name">{{ block.title }}</span>
                        <span class="arrange-block-line">{{ block.layers == null ? 'not wound' : block.layers === 1 ? '1 layer' : block.layers + ' layers' }}</span>
                    </button>
                </div>
            </div>
            <Choice
                class="arrange-wide"
                :label="windings.length > 1 ? 'Interleaving' : 'Split into'"
                :tooltip="tooltips.arrangeInterleaving"
                :options="presets"
                :value="localData.pattern"
                :disabled="disabled"
                :dataCy="dataTestLabel + '-Arrange-interleaving'"
                @choose="setOrder"
            />
            <ListOfCharacters
                v-tooltip="tooltips.sectionsInterleaving"
                :disabled="readOnly"
                class="arrange-typed"
                :dataTestLabel="dataTestLabel + '-SectionsInterleaving'"
                :modelValue="localData.pattern"
                name="pattern"
                replaceTitle="Or type the order"
                :allowConsecutive="true"
                :allowedCharacters="windingIndexesCharacters"
                @updateModelValue="localData.pattern = $event"
                @update="coilUpdated"
            />
        </section>

        <section class="arrange-group" :data-cy="dataTestLabel + '-Arrange-settings'">
            <div class="arrange-head">
                <h3 class="arrange-heading" :data-cy="dataTestLabel + '-Arrange-scope'">
                    <span v-if="selected != null" class="arrange-dot" :style="{ '--winding': selected.colour }"></span>
                    {{ selected == null ? 'Whole coil' : selected.title + (selected.of > 1 ? `, section ${selected.number} of ${selected.of}` : '') }}
                </h3>
                <button v-if="selected != null" type="button" class="arrange-btn" :data-cy="dataTestLabel + '-Arrange-whole'" @click="selectSection(null)">Whole coil</button>
            </div>

            <template v-if="selected == null">
                <template v-if="!masStore.hasMirroredWindings">
                    <Choice
                        v-if="windows.length > 1"
                        label="On the"
                        :tooltip="tooltips.arrangeLeg"
                        :options="windows.map((candidate) => ({ value: candidate.index, label: candidate.label }))"
                        :value="window.index"
                        :dataCy="dataTestLabel + '-Arrange-window'"
                        @choose="selectedWindow = $event"
                    />
                    <Choice
                        label="Sections go"
                        :tooltip="tooltips.windingsOrientation"
                        :options="orientationOptions"
                        :value="layout.orientation"
                        :disabled="disabled"
                        :dataCy="dataTestLabel + '-Arrange-orientation'"
                        @choose="setLayout({ sectionsOrientation: $event })"
                    />
                    <Choice
                        label="Placed at"
                        :tooltip="tooltips.sectionsAlignment"
                        :options="sectionAlignmentOptions"
                        :value="layout.alignment"
                        :disabled="disabled"
                        :dataCy="dataTestLabel + '-Arrange-alignment'"
                        @choose="setLayout({ sectionsAlignment: $event })"
                    />
                    <Choice
                        class="arrange-wide"
                        label="U or Z winding, from layer to layer"
                        :tooltip="tooltips.arrangeWindingOrder"
                        :options="windingOrderOptions"
                        :value="windingOrder"
                        :disabled="disabled"
                        :dataCy="dataTestLabel + '-Arrange-winding-order'"
                        @choose="setLayout({ windingOrder: $event })"
                    />
                    <div v-if="windings.length > 1" class="arrange-field arrange-shares" :title="tooltips.arrangeShare">
                        <span class="arrange-label">Share of the window</span>
                        <span class="arrange-share-list">
                            <label v-for="(share, index) in localData.proportionPerWinding" :key="index" class="arrange-share">
                                <span class="arrange-dot" :style="{ '--winding': windings[index] == null ? null : blocks.find((block) => block.names[0] === windings[index].name)?.colour }"></span>
                                <span class="arrange-share-name">{{ windings[index]?.name }}</span>
                                <NumberBox
                                    min="1"
                                    max="99"
                                    class="arrange-number"
                                    :value="Math.round(share * 100)"
                                    :disabled="disabled"
                                    :data-cy="dataTestLabel + '-Arrange-share-' + index"
                                    :accept="shareFrom"
                                    @typed="setShare(index, $event)"
                                /> %
                            </label>
                            <button type="button" class="arrange-btn" :disabled="disabled" :title="tooltips.arrangeAutoFit" :data-cy="dataTestLabel + '-Arrange-auto-fit'" @click="autoFitFromStudio">Set from the wires</button>
                        </span>
                    </div>
                </template>
                <Choice
                    label="Gaps between them"
                    :tooltip="tooltips.arrangeCompact"
                    :options="[{ value: true, label: 'Closed' }, { value: false, label: 'Kept' }]"
                    :value="windingStudioStore.compactEnabled"
                    :disabled="disabled"
                    :dataCy="dataTestLabel + '-Arrange-compact'"
                    @choose="setCompactFromStudio"
                />
                <div v-if="placedByHand > 0" class="arrange-field">
                    <span class="arrange-label">{{ placedByHand === 1 ? '1 section placed by hand' : placedByHand + ' sections placed by hand' }}</span>
                    <button type="button" class="arrange-btn" :disabled="disabled" :title="tooltips.arrangePlaceAutomatically" :data-cy="dataTestLabel + '-Arrange-place-automatically'" @click="clearCustomLayoutFromStudio">Place automatically</button>
                </div>
            </template>

            <template v-else>
                <div v-if="neighbour(-1) != null || neighbour(1) != null" class="arrange-field">
                    <span class="arrange-label">Move it</span>
                    <span class="arrange-seg">
                        <button type="button" :disabled="disabled || neighbour(-1) == null" :data-cy="dataTestLabel + '-Arrange-earlier'" @click="moveBlock(selected.index, neighbour(-1))">One place earlier</button>
                        <button type="button" :disabled="disabled || neighbour(1) == null" :data-cy="dataTestLabel + '-Arrange-later'" @click="moveBlock(selected.index, neighbour(1))">One place later</button>
                    </span>
                </div>
                <Choice
                    v-if="legs.length > 1"
                    label="Wound on"
                    :tooltip="tooltips.arrangeOnLeg"
                    :options="legs.map((leg) => ({ value: leg.index, label: leg.label }))"
                    :value="legOfSelected"
                    :disabled="disabled"
                    :dataCy="dataTestLabel + '-Arrange-leg'"
                    @choose="placeWindingInColumn({ winding: selectedWinding.name, columnIndex: $event })"
                />
                <Choice
                    label="Turns placed at"
                    :tooltip="tooltips.turnsAlignment"
                    :options="turnAlignmentOptions"
                    :value="selectedData?.turnsAlignment"
                    :disabled="disabled"
                    :dataCy="dataTestLabel + '-Arrange-turns-alignment'"
                    @choose="setSection({ turnsAlignment: $event })"
                />
                <Choice
                    label="Layers go"
                    :tooltip="tooltips.arrangeLayers"
                    :options="orientationOptions"
                    :value="selectedData?.layersOrientation"
                    :disabled="disabled"
                    :dataCy="dataTestLabel + '-Arrange-layers-orientation'"
                    @choose="setSection({ layersOrientation: $event })"
                />
                <label class="arrange-field" :title="tooltips.arrangeNumberLayers">
                    <span class="arrange-label">Number of layers</span>
                    <NumberBox
                        min="1"
                        step="1"
                        class="arrange-number arrange-layers"
                        :value="selected.section.numberLayers"
                        :placeholder="`${selected.layers}, automatic`"
                        :disabled="disabled"
                        :data-cy="dataTestLabel + '-Arrange-number-layers'"
                        :accept="layersFrom"
                        @typed="setSection({ numberLayers: $event })"
                    />
                </label>
                <Choice
                    v-if="selectedWinding.numberParallels > 1"
                    label="Parallels wound"
                    :tooltip="tooltips.arrangeParallels"
                    :options="parallelsOptions"
                    :value="parallelsStyle"
                    :disabled="disabled"
                    :dataCy="dataTestLabel + '-Arrange-parallels'"
                    @choose="setSection({ windingStyle: $event })"
                />
                <div v-if="partners.length > 0" class="arrange-field arrange-wide" :title="tooltips.arrangeTogether">
                    <span class="arrange-label">Wound together with</span>
                    <span class="arrange-partners">
                        <label v-for="partner in partners" :key="partner.name" class="arrange-partner" :class="{ 'arrange-partner-off': partner.reason != null }">
                            <input
                                type="checkbox"
                                :checked="partner.on"
                                :disabled="disabled || partner.reason != null"
                                :data-cy="dataTestLabel + '-Arrange-partner-' + partner.name"
                                @change="togglePartner(partner)"
                            />
                            <span>{{ partner.name }}<small v-if="partner.reason != null">{{ partner.reason }}</small></span>
                        </label>
                    </span>
                </div>
            </template>

            <!-- Mounted whatever is selected: it is what winds the margins a drag on the drawing sets. -->
            <BasicCoilSectionInsulationSelector
                :data="localData"
                :masStore="masStore"
                :readOnly="readOnly"
                :showInsulationOptions="true"
                :dataTestLabel="dataTestLabel"
                :plain="selected == null ? 'thickness' : 'margins'"
                :sectionIndex="selectedIndex"
                :marginNames="marginNames"
                @marginUpdated="marginUpdated"
            />
        </section>

        <section v-if="!toroidal" class="arrange-group">
            <h3 class="arrange-heading">Bobbin</h3>
            <Dimension
                v-for="{ name, title, label } in [{ name: 'bobbinWallThickness', title: 'Wall thickness', label: 'BobbinWallThickness' }, { name: 'bobbinColumnThickness', title: 'Column thickness', label: 'BobbinColumnThickness' }]"
                :key="name"
                v-tooltip="tooltips[name]"
                :disabled="readOnly"
                class="text-left"
                :name="name"
                :replaceTitle="title"
                unit="m"
                :defaultZeroUnit="0.001"
                :dataTestLabel="dataTestLabel + '-' + label"
                :numberDecimals="6"
                :min="1e-6"
                :max="1"
                :allowNegative="false"
                :allowZero="true"
                :modelValue="localData"
                :forceUpdate="forceUpdate"
                @update="bobbinUpdated"
            />
        </section>

        <div v-if="enableSimulation" class="arrange-actions">
            <button type="button" class="arrange-btn" :data-cy="dataTestLabel + '-Coil-ShowParasiticsView-button'" @click="showParasiticsView">Advanced Parasitics</button>
            <button v-if="enableTemperaturePlot" type="button" class="arrange-btn" :data-cy="dataTestLabel + '-Coil-ToggleTemperaturePlot-button'" @click="$emit('showTemperature', !temperatureShown)">{{ temperatureShown ? 'Hide Temperature' : 'Show Temperature' }}</button>
        </div>
    </div>
</template>

<style scoped>
.arrange {
    padding: 0.25rem 0.25rem 0;
}
.arrange-group {
    padding: 0.6rem 0;
    border-bottom: 1px solid var(--p-gray-800);
}
.arrange-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.6rem;
    margin-bottom: 0.6rem;
}
.arrange-head .arrange-heading {
    margin: 0;
}
.arrange-heading {
    margin: 0 0 0.5rem;
    font-size: 0.95rem;
    font-weight: 650;
    color: var(--p-white);
}
.arrange-strip-title {
    display: block;
    margin-bottom: 0.25rem;
    font-size: 0.8rem;
    color: var(--p-gray-500);
}
/* The strip stands for the coil: blocks side by side as the sections are one over another from the leg outwards, and
   stacked when they sit one above another along the leg. */
.arrange-strip {
    display: flex;
    gap: 3px;
    margin-bottom: 0.6rem;
}
.arrange-strip-stacked {
    flex-direction: column;
}
.arrange-block {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    padding: 0.4rem 0.5rem;
    font: inherit;
    text-align: left;
    color: var(--p-white);
    background: color-mix(in srgb, var(--winding) 24%, var(--p-dark));
    border: 2px solid transparent;
    border-radius: 2px;
    cursor: grab;
}
.arrange-block:hover {
    background: color-mix(in srgb, var(--winding) 36%, var(--p-dark));
}
.arrange-strip-stacked .arrange-block {
    flex-direction: row;
    justify-content: space-between;
}
.arrange-block-on {
    border-color: var(--winding);
}
.arrange-block-over {
    border-color: var(--p-white);
    border-style: dashed;
}
.arrange-block-name {
    font-size: 0.85rem;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
}
.arrange-block-line {
    font-size: 0.75rem;
    opacity: 0.85;
}
:deep(.arrange-field),
.arrange-field {
    display: grid;
    grid-template-columns: 8.2rem minmax(0, 1fr);
    align-items: center;
    gap: 0.5rem;
    margin: 0 0 0.5rem;
}
:deep(.arrange-field.arrange-wide),
.arrange-field.arrange-wide {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.25rem;
}
.arrange-shares {
    align-items: start;
}
:deep(.arrange-label),
.arrange-label {
    font-size: 0.85rem;
    line-height: 1.2;
}
:deep(.arrange-seg),
.arrange-seg {
    display: flex;
}
:deep(.arrange-seg button),
.arrange-seg button {
    flex: 1 1 auto;
    min-width: 0;
    margin-left: -1px;
    padding: 0.25rem 0.35rem;
    font: inherit;
    font-size: 0.8rem;
    line-height: 1.15;
    color: var(--p-white);
    background: transparent;
    border: 1px solid var(--p-gray-700);
    cursor: pointer;
}
:deep(.arrange-seg button:first-child) {
    margin-left: 0;
    border-radius: 5px 0 0 5px;
}
:deep(.arrange-seg button:last-child) {
    border-radius: 0 5px 5px 0;
}
:deep(.arrange-seg button:hover:not(:disabled)) {
    background: var(--p-light);
}
:deep(.arrange-seg button.arrange-on) {
    background: var(--p-primary);
    border-color: var(--p-primary);
    color: var(--p-dark);
    font-weight: 650;
}
.arrange button:focus-visible,
.arrange input:focus-visible {
    outline: 2px solid var(--p-white);
    outline-offset: 1px;
}
.arrange-btn {
    justify-self: start;
    align-self: flex-start;
    padding: 0.2rem 0.6rem;
    font: inherit;
    font-size: 0.8rem;
    color: var(--p-white);
    background: transparent;
    border: 1px solid var(--p-gray-700);
    border-radius: 5px;
    cursor: pointer;
}
.arrange-btn:hover:not(:disabled) {
    border-color: var(--p-gray-500);
}
.arrange button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}
.arrange-dot {
    display: inline-block;
    flex: none;
    width: 0.65rem;
    height: 0.65rem;
    border-radius: 50%;
    background: var(--winding);
}
.arrange-share-list,
.arrange-partners {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.3rem;
}
.arrange-share {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.85rem;
}
.arrange-share-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.arrange-number {
    width: 4.2rem;
    padding: 0.2rem 0.4rem;
    font: inherit;
    font-size: 0.85rem;
    text-align: right;
    color: var(--p-white);
    background: var(--p-light);
    border: 1px solid var(--p-gray-700);
    border-radius: 5px;
}
/* The shared inputs (a thickness, the typed order) at the size, and in the column, of the settings around them. */
.arrange :deep(.dim-container) {
    padding: 0 !important;
    margin: 0 0 0.5rem !important;
}
.arrange :deep(.dim-label) {
    flex: 1 1 8.2rem;
    max-width: none;
    white-space: normal;
}
.arrange :deep(.dim-value-row) {
    flex: 0 0 9rem;
}
.arrange :deep(:is(.dim-label, .loc-label)) {
    padding: 0 !important;
    font-size: 0.85rem !important;
}
.arrange :deep(:is(.dim-value-row input, .dim-value-row select, .loc-input, .dim-value-row .p-inputtext, .dim-value-row .p-select-label)) {
    padding-top: 0.2rem !important;
    padding-bottom: 0.2rem !important;
    font-size: 0.85rem !important;
}
.arrange-layers {
    width: 9rem;
}
.arrange-partner {
    display: flex;
    gap: 0.45rem;
    align-items: baseline;
    font-size: 0.85rem;
}
.arrange-partner small {
    display: block;
    color: var(--p-gray-500);
}
.arrange-partner input {
    accent-color: var(--p-primary);
}
.arrange-note {
    margin: 0;
    padding: 0.5rem 0;
}
.arrange-actions {
    display: flex;
    gap: 0.5rem;
    padding: 0.7rem 0 0.2rem;
}
</style>
