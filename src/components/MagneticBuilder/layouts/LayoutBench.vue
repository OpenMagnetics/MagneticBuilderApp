<script setup>
import BasicCoreSelector from '../Core/BasicCoreSelector.vue'
import BasicWireBuilder from '../Wire/BasicWireBuilder.vue'
import BasicCoilBuilder from '../Coil/BasicCoilBuilder.vue'
import CoreInfo from '../Core/CoreInfo.vue'
import WireInfo from '../Wire/WireInfo.vue'
import CoilInfo from '../Coil/CoilInfo.vue'
import GraphPanel from '../GraphPanel.vue'
import SpecSheet from './SpecSheet.vue'
import ResultsStrip from './ResultsStrip.vue'
import BenchEngineDrawings, { EngineDrawing } from './BenchEngineDrawings.vue'
import BenchFitProblems from './BenchFitProblems.vue'
import Magnetic2DVisualizer from '/WebSharedComponents/Common/Magnetic2DVisualizer.vue'
import MagneticPiecesView from './MagneticPiecesView.vue'
import CoreDimensionLines from './CoreDimensionLines.vue'
import { configurableFamilyOf } from '../Core/configurableShapes.js'
import RefusedCoreMaterialStatement from '../Common/RefusedCoreMaterialStatement.vue'
import { useRefusedCoreMaterialStore } from '../../../stores/refusedCoreMaterial'
import { useCoilRefusalsStore, CoilRefusalSource } from '../../../stores/coilRefusals'
</script>

<script>
import { escapeCloses } from '/WebSharedComponents/assets/js/escapeCloses.js'
import { BUILDER_LAYOUT_PROPS, BUILDER_LAYOUT_EMITS } from './layoutProps.js'
import { PLOT_MODES } from '/WebSharedComponents/Common/Magnetic2DVisualizer.vue'
import { benchStructure, BenchPart, BenchView } from './benchStructure.js'
import { KINDS, MagneticKind, kindOfFamily, kindOfCore } from './magneticKind.js'
import { focusMode, setFocusMode } from './focusMode.js'
import { Verdict, failsSentence } from './specSheet.js'
import { shapeFamilyLabel } from '../Core/CoreShapeSelector.vue'
import { firstGraphOfDomains } from '../Graphs/graphRegistry.js'
import { useTaskQueueStore } from '../../../stores/taskQueue'
import { useMagneticBuilderSettingsStore } from '../../../stores/magneticBuilderSettings'
import { usePendingWindsStore } from '../../../stores/pendingWinds'

/**
 * The Build bench (design-flow redesign, approved by Alf on 2026-11-30): the magnetic's structure on
 * the left with the selected part's editor right under it, the engine's drawing taking the whole
 * centre, and the numbers and graphs in a dock under the drawing that is closed until asked for.
 *
 * It arranges the builder's own parts and adds no calculation: the core, wire and coil editors and the
 * Core, Wire and Coil Info panels are the ones every other layout uses. All of them stay mounted
 * (v-show, not v-if) while folded away, because they also drive the winding and the simulation.
 *
 * The spec sheet (P3) sits on the right, folded to its counts until opened; the results strip (P4) sits
 * under the drawing, always in view. The kind of magnetic (P5) heads the structure: it names the parts
 * and narrows the cores the core editor offers. The physics views (P10): flux density in the core, core loss density
 * and wire losses on the canvas, from MKF's Painter.
 */
// The coil's section as the arrangement's editor draws it, to be edited in place (the others are the engine's drawings).
const ARRANGE = 'arrangement';

const LENSES = {
    [ARRANGE]: 'Arrangement',
    [PLOT_MODES.BASIC]: 'Geometry',
    [PLOT_MODES.MAGNETIC_FIELD]: 'H field',
    [PLOT_MODES.ELECTRIC_FIELD]: 'Electric field',
    [PLOT_MODES.TEMPERATURE_FIELD]: 'Temperature',
    [PLOT_MODES.CORE_FLUX_DENSITY]: 'B in core',
    [PLOT_MODES.CORE_LOSS_DENSITY]: 'Core loss density',
    [PLOT_MODES.WIRES_LOSSES]: 'Wire losses',
    [PLOT_MODES.CONNECTIONS_YZ]: 'Connections',
};

// Views drawn from the operating point's excitation: offered only where the bench simulates.
const SIMULATED_LENSES = new Set([PLOT_MODES.TEMPERATURE_FIELD, PLOT_MODES.CORE_FLUX_DENSITY, PLOT_MODES.CORE_LOSS_DENSITY, PLOT_MODES.WIRES_LOSSES]);

// How long a change of completeness must hold before the structure folds or opens for it (P7).
const COMPLETENESS_SETTLE_MS = 1200;

const LOOK_FROM = Object.freeze({ Section: 'section', Solid: 'solid' });

// A phone: the three columns become one page (the same width as the styles below, ABT #3605).
const onPhone = () => window.matchMedia('(max-width: 767.98px)').matches;

const DOCK_TABS = {
    numbers: 'Numbers',
    graphs: 'Graphs',
    loop: 'Time and B-H loop',
    thermal: 'Thermal circuit',
    fit: 'Fit problems',
};

export default {
    mixins: [escapeCloses((vm) => vm.viewOpen, (vm) => { vm.viewOpen = false; })],
    emits: BUILDER_LAYOUT_EMITS,
    props: { ...BUILDER_LAYOUT_PROPS },
    // The Numbers tab prints every number with its name in full (DimensionReadOnly).
    provide: { numbersInFull: true },
    data() {
        return {
            taskQueueStore: useTaskQueueStore(),
            // The builder simulates (or not) by its own settings store, as the classic tool menu reads it.
            magneticBuilderSettingsStore: useMagneticBuilderSettingsStore(),
            BenchPart,
            LOOK_FROM,
            PLOT_MODES,
            DOCK_TABS,
            EngineDrawing,
            selectedPart: BenchPart.Core,
            // Folded when every part is set, open on the first missing part otherwise (P7); a fold the user
            // chooses holds until the design goes from complete to incomplete or back.
            structureFolded: false,
            // The user is working in the structure (pressed a part or an editor of a finished design): it
            // no longer folds by itself, because every wind of a design being tuned completes it again (George,
            // 2026-12-26). Folding it by hand ends this.
            structureHeldOpen: false,
            // The completeness the fold last followed; undefined until it has followed one.
            followedComplete: undefined,
            focusMode,
            sheetFolded: true,
            // The spec sheet's rows ({ id, name, part, view, verdict }), as it last judged them.
            sheetRows: [],
            viewOpen: false,
            lookFrom: LOOK_FROM.Section,
            lenses: [PLOT_MODES.BASIC],
            ARRANGE,
            // Where the arrangement's editor puts its drawing, and what that drawing shows.
            arrangeHost: null,
            arrangeShows: { colourByWinding: true, connections: true, field: false },
            ARRANGE_SHOWS: { colourByWinding: 'Colour by winding', connections: 'Connections', field: 'H field behind' },
            dockTab: null,
            windingIndex: 0,
            fillingFactors: null,
            graph: firstGraphOfDomains(['magnetic']),
            redraw: 0,
            // Bumped each time the engine's geometry drawing is on screen: the dimension lines follow it.
            geometryDrawings: 0,
            subscriptions: [],
            KINDS,
            // The kinds in the order the Change window lists them.
            KIND_ORDER: Object.values(MagneticKind),
            // The kind chosen in the Change window while the core is still of another kind; null once the core
            // is of the chosen kind (the core's own kind is then the design's).
            chosenKind: null,
            kindWindowOpen: false,
            // The families the builder offers with MKF's core type for each, to group them into kinds.
            offeredFamilies: null,
            kindError: null,
        };
    },
    computed: {
        // MKF refused the design's copy of its core material when it was loaded: the temperature view
        // computes nothing with it and says so, as the info panels do (Alf, 2026-10-27).
        refusedCoreMaterial() {
            return useRefusedCoreMaterialStore().of(this.masStore.$id, this.masStore.mas.magnetic?.core?.functionalDescription?.material);
        },
        /** The kind of the design's core: { kind, error }. A family no kind holds is an error shown, not hidden. */
        coreKind() {
            try {
                return { kind: kindOfCore(this.masStore.mas), error: null };
            } catch (error) {
                return { kind: null, error: error.message };
            }
        },
        kind() {
            return this.chosenKind ?? this.coreKind.kind;
        },
        /** Each kind's offered families: { kind: [family] }, null until the engine answered. */
        familiesByKind() {
            if (this.offeredFamilies == null) return null;
            const byKind = Object.fromEntries(Object.values(MagneticKind).map((kind) => [kind, []]));
            for (const { family, coreType } of this.offeredFamilies) {
                byKind[kindOfFamily(family, coreType)].push(family);
            }
            return byKind;
        },
        /** A core being given by its dimensions that is not the design's yet (ABT #3679), or null. */
        coreDraft() {
            return this.taskQueueStore.coreShapeDraft;
        },
        structure() {
            const structure = benchStructure(this.masStore.mas, this.kind);
            if (this.coreDraft == null) return structure;
            return structure.map((node) => (node.part === BenchPart.Core ? { ...node, set: false, lines: [`${shapeFamilyLabel(this.coreDraft.family)}, not finished`] } : node));
        },
        showsDimensionLines() {
            return !this.structureFolded && this.selectedPart === BenchPart.Core;
        },
        editsCoreDimensions() {
            return this.showsDimensionLines && configurableFamilyOf(this.masStore.mas.magnetic?.core?.functionalDescription?.shape) != null;
        },
        /** Every part set and the core of the chosen kind. */
        complete() {
            return this.chosenKind == null && this.structure.every((node) => node.set);
        },
        /** Whether every part is set, or null while a wind is on its way: the coil is neither then. */
        settledComplete() {
            return usePendingWindsStore().isPending(this.masStore.$id) ? null : this.complete;
        },
        /** The spec sheet's failing rows: what the next step and the ticks answer to (ABT #3920). */
        fails() {
            return this.sheetRows.filter((row) => row.verdict === Verdict.Fail);
        },
        failingParts() {
            return new Set(this.fails.map((row) => row.part));
        },
        coilRefusals() {
            return useCoilRefusalsStore().of(this.masStore.$id);
        },
        /** The open editor's adviser, when the next step is what it does: { text, run }, or null. */
        suggestion() {
            if (!this.enableAdvise || this.readOnly || this.structureFolded || this.firstMissing?.part !== this.selectedPart) return null;
            if (this.taskQueueStore.coreAdviseBusy || this.taskQueueStore.wireAdviseBusy) return null;
            if (this.firstMissing.needsShell) {
                return this.enableCustomize ? { text: 'Define the shell material', run: () => this.editor('coreEditor').defineShellMaterial() } : null;
            }
            if (this.selectedPart === BenchPart.Core) return { text: 'Suggest a core', run: () => this.editor('coreEditor').adviseCoreRequested() };
            const printed = this.masStore.mas?.inputs?.designRequirements?.wiringTechnology?.toLowerCase() === 'printed';
            if (this.selectedPart === BenchPart.Windings && !printed) return { text: 'Suggest the wires', run: () => this.editor('wireEditor').adviseAllWiresRequested() };
            return null;
        },
        firstMissing() {
            return this.structure.find((node) => !node.set) ?? null;
        },
        /** The one line saying what is left on the bench, and its one main button: { text, button, part }. */
        nextStep() {
            if (this.coreDraft != null) {
                const open = !this.structureFolded && this.selectedPart === BenchPart.Core;
                return { text: 'Next: finish the core', button: open ? null : 'Go to core', part: BenchPart.Core };
            }
            if (this.chosenKind != null) {
                return { text: `Next: choose a ${KINDS[this.chosenKind].title.toLowerCase()} core`, button: 'Choose the core', part: BenchPart.Core };
            }
            const missing = this.firstMissing;
            if (missing == null && this.fails.length > 0) {
                const [first] = this.fails;
                const text = failsSentence(this.sheetRows);
                if (first.part == null) return { text, button: this.sheetFolded ? 'Open the spec sheet' : null, part: null };
                return { text, button: `Go to ${first.part}`, part: first.part, view: first.view };
            }
            if (missing == null) {
                return { text: 'Every part is set. Next: check the spec sheet, then Verify', button: this.sheetFolded ? 'Open the spec sheet' : null, part: null };
            }
            const NEXT = {
                [BenchPart.Core]: { text: 'Next: choose the core', button: 'Choose the core' },
                [BenchPart.Windings]: { text: 'Next: choose a wire for every winding', button: 'Choose the wires' },
                [BenchPart.Arrangement]: { text: 'Next: wind the coil', button: 'Arrange the windings' },
            };
            const next = missing.needsShell ? { text: 'Next: give the material of the shell', button: 'Go to core' } : NEXT[missing.part];
            const step = { ...next, part: missing.part };
            // Its editor is open already: the button does the step instead of opening what is on screen.
            return this.suggestion == null ? step : { ...step, button: this.suggestion.text, run: this.suggestion.run };
        },
        /** The families the core editor offers: the kind's, null for no kind, undefined until the engine answered. */
        kindFilter() {
            if (this.kind == null) return null;
            if (this.familiesByKind == null) return undefined;
            return this.familiesByKind[this.kind];
        },
        hasCore() {
            return this.masStore.mas?.magnetic?.core?.processedDescription != null;
        },
        coilIsWound() {
            return this.magneticBuilt && this.masStore.mas?.magnetic?.coil?.turnsDescription != null;
        },
        realWinding() {
            return this.$settingsStore?.magneticBuilderSettings?.useRealWindingGeometry ?? false;
        },
        /** The views this design can be drawn in: temperature only with simulation, connections only with real winding. */
        availableLenses() {
            return Object.fromEntries(Object.entries(LENSES).filter(([mode]) => {
                if (mode === ARRANGE) return this.arrangeable;
                if (mode === PLOT_MODES.TEMPERATURE_FIELD) return this.enableTemperaturePlot && this.enableSimulation;
                if (SIMULATED_LENSES.has(mode)) return this.enableSimulation;
                if (mode === PLOT_MODES.CONNECTIONS_YZ) return this.realWinding;
                return true;
            }));
        },
        /** The numbers of the part being edited come first, next to its editor (George, 2026-12-26). */
        numbersOrder() {
            const order = {
                [BenchPart.Core]: ['core', 'coil', 'wire'],
                [BenchPart.Windings]: ['coil', 'wire', 'core'],
                [BenchPart.Arrangement]: ['coil', 'wire', 'core'],
            }[this.structureFolded ? BenchPart.Core : this.selectedPart];
            return Object.fromEntries(order.map((panel, index) => [panel, { order: index }]));
        },
        /** Whether the arrangement is the part being edited, on a coil the canvas can edit (wound wire, not printed). */
        arrangeable() {
            const technology = this.masStore.mas?.inputs?.designRequirements?.wiringTechnology?.toLowerCase();
            return this.enableCoil && !this.structureFolded && this.selectedPart === BenchPart.Arrangement && (technology == null || technology === 'wound');
        },
        arranging() {
            return this.lookFrom === LOOK_FROM.Section && this.shownLenses.includes(ARRANGE);
        },
        /** The engine's drawings on the canvas, beside the arrangement when that is there too. */
        drawnLenses() {
            return this.shownLenses.filter((mode) => mode !== ARRANGE);
        },
        onCanvas() {
            return {
                drawIn: this.arranging ? this.arrangeHost : null,
                shows: this.arrangeShows,
                temperatureShown: this.lookFrom === LOOK_FROM.Section && this.shownLenses.includes(PLOT_MODES.TEMPERATURE_FIELD),
            };
        },
        shownLenses() {
            const shown = this.lenses.filter((mode) => mode in this.availableLenses);
            return shown.length > 0 ? shown : [PLOT_MODES.BASIC];
        },
        /** Whether the geometry's section is the drawing on the canvas. */
        showsGeometry() {
            return this.lookFrom === LOOK_FROM.Section && this.shownLenses.includes(PLOT_MODES.BASIC);
        },
        viewSummary() {
            if (this.lookFrom === LOOK_FROM.Solid) return '3D model';
            return `Section, ${this.shownLenses.map((mode) => LENSES[mode]).join(' and ')}`;
        },
    },
    watch: {
        // Opening the arrangement makes the drawing the place to edit it; leaving it brings the engine's geometry back.
        arrangeable(arrangeable) {
            const [from, to] = arrangeable ? [PLOT_MODES.BASIC, ARRANGE] : [ARRANGE, PLOT_MODES.BASIC];
            this.lenses = this.lenses.map((mode) => (mode === from ? to : mode));
        },
        // The core editor offers the kind's families only.
        kindFilter: {
            handler(families) {
                if (families !== undefined) this.taskQueueStore.kindShapeFamiliesSet(families);
            },
        },
        settledComplete: {
            immediate: true,
            handler(settled, previous) {
                // On arrival the fold follows at once; later only a completeness that holds (a re-wind
                // passes through "not wound", for as long as the engine takes, and must not move the
                // user's part) and differs from the one the fold already followed.
                if (this.completeTimer) clearTimeout(this.completeTimer);
                this.completeTimer = null;
                const before = this.followedComplete;
                const complete = previous === undefined ? this.complete : settled;
                if (complete === null || complete === before) return;
                const apply = () => {
                    this.completeTimer = null;
                    if (complete !== this.complete) return;
                    this.followedComplete = complete;
                    const wasFolded = this.structureFolded;
                    // The boxes a core's dimensions are being typed in stay open when the last one completes it (ABT #3679).
                    this.structureFolded = complete && !this.structureHeldOpen && !(before !== undefined && this.editsCoreDimensions);
                    if (!complete && (before === undefined || wasFolded) && this.firstMissing != null) {
                        this.selectedPart = this.firstMissing.part;
                    }
                };
                if (before === undefined) apply();
                else this.completeTimer = setTimeout(apply, COMPLETENESS_SETTLE_MS);
            },
        },
        'coreKind.kind'(kind) {
            if (kind != null && kind === this.chosenKind) this.chosenKind = null;
        },
    },
    created() {
        // The bench lists the families the classic builder still hides but the bench handles (ui, ut, pqi).
        // Set before the core panels (children, mounted first) list their families.
        this.taskQueueStore.benchFamiliesShownSet(true);
        // A wound design opened on the bench is drawn before it is simulated, as one wound here is (ABT #4339).
        if (this.showsGeometry && this.masStore.mas.magnetic?.coil?.turnsDescription != null) this.taskQueueStore.coilDrawingDue(true);
    },
    mounted() {
        this.arrangeHost = this.$refs.arrangeHost;
        this.loadOfferedFamilies();
        // Another page of the flow asked for a part (Verify's "Go to").
        const requested = this.taskQueueStore.benchPartRequest;
        if (requested != null) {
            this.taskQueueStore.benchPartRequested(null);
            this.$nextTick(() => this.goTo(requested.part, requested.view));
        }
        // The drawings follow the design: redrawn when the engine rebuilt it, processed a core, or wound the coil.
        // Without 'wound' a coil wound on the bench (wires advised after the core) left the section blank, the
        // last redraw having come with the core, before there were turns to draw.
        const REDRAW_ON = ['magneticBuilderReady', 'masAutocompleted', 'coreProcessed', 'wound', 'planarWound'];
        this.subscriptions.push(this.taskQueueStore.$onAction(({ name, args, after }) => {
            // Said as the wind ends, before Coil Info asks for its simulation.
            if (['wound', 'planarWound'].includes(name) && args[0] !== false && this.showsGeometry) this.taskQueueStore.coilDrawingDue(true);
            after(() => {
                if (REDRAW_ON.includes(name) && args[0] !== false) {
                    this.redraw += 1;
                }
            });
        }));
    },
    beforeUnmount() {
        this.subscriptions.forEach((unsubscribe) => unsubscribe());
        if (this.completeTimer) clearTimeout(this.completeTimer);
        // Every other layout lists every family.
        this.taskQueueStore.kindShapeFamiliesSet(null);
        this.taskQueueStore.benchFamiliesShownSet(false);
        this.taskQueueStore.coreShapeDraftSet(null);
        this.taskQueueStore.coilDrawingDue(false);
    },
    methods: {
        async loadOfferedFamilies() {
            try {
                this.offeredFamilies = await this.taskQueueStore.getOfferedShapeFamiliesWithCoreTypes(this.masStore.mas);
                this.kindError = null;
            } catch (error) {
                this.kindError = `The engine could not list the core families by kind: ${error?.message ?? String(error)}`;
            }
        },
        followNextStep() {
            if (this.nextStep.run != null) this.nextStep.run();
            else if (this.nextStep.part != null) this.goTo(this.nextStep.part, this.nextStep.view ?? null);
            else {
                this.sheetFolded = false;
                this.bringIntoView('sheet');
            }
        },
        /** A part's editor component; the parts are a v-for, so Vue keeps its refs in a list. */
        editor(ref) {
            const [component] = [this.$refs[ref]].flat().filter(Boolean);
            if (component == null) throw new Error(`The bench has no '${ref}' open`);
            return component;
        },
        /** The engine could not draw the coil's geometry: a verdict on the design, kept until it can. */
        geometryRefused(message, error) {
            this.taskQueueStore.coilDrawingDue(false);
            if (message) useCoilRefusalsStore().refused(this.masStore.$id, CoilRefusalSource.Drawing, error ?? message);
        },
        geometryDrawn() {
            this.geometryDrawings += 1;
            this.taskQueueStore.coilDrawingDue(false);
            useCoilRefusalsStore().accepted(this.masStore.$id, CoilRefusalSource.Drawing);
        },
        /** On a phone the part or the sheet asked for is further down the page: go there. */
        bringIntoView(ref) {
            if (!onPhone()) return;
            this.$nextTick(() => {
                const target = this.$refs[ref];
                (Array.isArray(target) ? target[0] : target.$el ?? target).scrollIntoView({ block: 'start' });
            });
        },
        /** Pressing a part opens it; on a phone, pressing the open one closes it, as its line opens in place. */
        pressPart(part) {
            if (onPhone() && !this.structureFolded && this.selectedPart === part) this.pressFold();
            else this.selectPart(part);
        },
        toggleFocusMode() {
            setFocusMode(!this.focusMode);
        },
        familyLabels(kind) {
            return (this.familiesByKind?.[kind] ?? []).map(shapeFamilyLabel).join(', ');
        },
        chooseKind(kind) {
            if (!(kind in KINDS)) throw new Error(`Unknown kind of magnetic '${kind}'`);
            this.kindWindowOpen = false;
            this.chosenKind = kind === this.coreKind.kind ? null : kind;
            // A core of another kind stays until one of this kind is chosen: open the core's editor.
            if (this.chosenKind != null) this.selectPart(BenchPart.Core);
        },
        selectPart(part) {
            this.selectedPart = part;
            this.structureFolded = false;
            this.holdStructureOpen();
        },
        pressFold() {
            this.structureFolded = !this.structureFolded;
            if (this.structureFolded) this.structureHeldOpen = false;
        },
        /** The user works on a part of a finished design: its editor stays. */
        holdStructureOpen() {
            if (this.complete) this.structureHeldOpen = true;
        },
        /** A finding's "Go to": its part, and the view that shows the problem (the fit problems, on the geometry). */
        goTo(part, view) {
            if (!Object.values(BenchPart).includes(part)) throw new Error(`Unknown bench part '${part}'`);
            if (view != null && !Object.values(BenchView).includes(view)) throw new Error(`Unknown bench view '${view}'`);
            this.selectPart(part);
            this.bringIntoView('part-' + part);
            if (view === BenchView.FitProblems) {
                this.lookFrom = LOOK_FROM.Section;
                this.dockTab = 'fit';
                // The engine paints the problems on its geometry: shown once opening the part has settled the canvas.
                this.$nextTick(() => { this.lenses = [PLOT_MODES.BASIC]; });
            }
        },
        chooseLens(mode) {
            if (!(mode in LENSES)) throw new Error(`Unknown bench view '${mode}'`);
            this.lookFrom = LOOK_FROM.Section;
            this.lenses = this.lenses.length === 2 ? [this.lenses[0], mode] : [mode];
            if (this.lenses[0] === this.lenses[1]) this.lenses = [mode];
        },
        arrange() {
            this.lookFrom = LOOK_FROM.Section;
            this.lenses = [ARRANGE];
        },
        /** The temperature beside the arrangement, so a change is seen in both; alone where there is no room. */
        showTemperature(shown) {
            this.lookFrom = LOOK_FROM.Section;
            if (!shown) this.lenses = [ARRANGE];
            else this.lenses = onPhone() ? [PLOT_MODES.TEMPERATURE_FIELD] : [ARRANGE, PLOT_MODES.TEMPERATURE_FIELD];
        },
        toggleSideBySide() {
            if (this.lenses.length === 2) {
                this.lenses = [this.lenses[0]];
                return;
            }
            const second = Object.keys(this.availableLenses).find((mode) => mode !== this.lenses[0]);
            this.lenses = [this.lenses[0], second];
        },
        toggleDock(tab) {
            if (!(tab in DOCK_TABS)) throw new Error(`Unknown dock tab '${tab}'`);
            this.dockTab = this.dockTab === tab ? null : tab;
        },
    },
}
</script>

<template>
    <div class="bench" :class="{ 'bench-folded': structureFolded, 'bench-sheet-open': !sheetFolded, 'bench-focus': focusMode }" :data-cy="dataTestLabel + '-LayoutBench'">

        <!-- The kind of magnetic window: the six kinds and the cores each one offers. -->
        <div v-if="kindWindowOpen" class="bench-modal-back" @click.self="kindWindowOpen = false">
            <div class="bench-modal" role="dialog" aria-label="Kind of magnetic" :data-cy="dataTestLabel + '-Bench-Kind-window'">
                <div class="bench-bar">
                    <span class="bench-title">Kind of magnetic</span>
                    <button type="button" class="bench-btn" :data-cy="dataTestLabel + '-Bench-Kind-close'" @click="kindWindowOpen = false">Close</button>
                </div>
                <p class="bench-modal-note">The kind decides which cores the core editor offers and what the parts are called. The core of the design stays until you choose one of the new kind.</p>
                <p v-if="familiesByKind == null && kindError == null" class="bench-modal-note">Asking the engine for the core families...</p>
                <button
                    v-for="kindKey in KIND_ORDER"
                    :key="kindKey"
                    type="button"
                    class="bench-kind-option"
                    :class="{ 'bench-kind-option-on': kindKey === kind }"
                    :disabled="familiesByKind == null || familiesByKind[kindKey].length === 0"
                    :data-cy="dataTestLabel + '-Bench-Kind-option-' + kindKey"
                    @click="chooseKind(kindKey)"
                >
                    <span class="bench-kind-option-title">{{ KINDS[kindKey].title }}<span v-if="kindKey === coreKind.kind" class="bench-kind-option-mark"> (the core's kind)</span></span>
                    <span class="bench-kind-option-line">{{ familiesByKind == null ? '' : familiesByKind[kindKey].length === 0 ? 'No cores of this kind are offered in the builder yet.' : 'Cores: ' + familyLabels(kindKey) }}</span>
                    <span class="bench-kind-option-line">{{ KINDS[kindKey].particular }}</span>
                </button>
            </div>
        </div>

        <!-- Structure: the parts of the magnetic, the selected one opened on its editor. -->
        <aside class="bench-structure" :data-cy="dataTestLabel + '-Bench-Structure'">
            <div class="bench-bar">
                <span v-show="!structureFolded" class="bench-title">Structure</span>
                <button
                    type="button"
                    class="bench-btn bench-fold"
                    :data-cy="dataTestLabel + '-Bench-Structure-fold'"
                    :title="structureFolded ? 'Open the structure' : 'Fold the structure'"
                    :aria-expanded="!structureFolded"
                    @click="pressFold"
                >
                    <i class="pi" :class="structureFolded ? 'pi-angle-double-right' : 'pi-angle-double-left'"></i>
                </button>
            </div>

            <!-- Kind of magnetic: names the parts and narrows the cores offered; rarely changed. -->
            <div v-show="!structureFolded" class="bench-kind" :data-cy="dataTestLabel + '-Bench-Kind'">
                <span class="bench-kind-label">Kind</span>
                <b class="bench-kind-title" :data-cy="dataTestLabel + '-Bench-Kind-title'" :title="kind == null ? null : 'Cores offered: ' + familyLabels(kind)">{{ kind == null ? 'not chosen' : KINDS[kind].title }}</b>
                <button
                    type="button"
                    class="bench-btn bench-kind-change"
                    :data-cy="dataTestLabel + '-Bench-Kind-change'"
                    :aria-expanded="kindWindowOpen"
                    @click="kindWindowOpen = true"
                >Change</button>
            </div>
            <p v-if="!structureFolded && chosenKind != null && coreKind.kind != null" class="bench-kind-note" :data-cy="dataTestLabel + '-Bench-Kind-pending'">
                The core is still a {{ KINDS[coreKind.kind].title.toLowerCase() }} core: choose a {{ KINDS[chosenKind].title.toLowerCase() }} core under {{ KINDS[chosenKind].parts.core }}.
            </p>
            <p v-if="!structureFolded && (coreKind.error || kindError)" class="bench-kind-note bench-kind-error" :data-cy="dataTestLabel + '-Bench-Kind-error'">{{ coreKind.error ?? kindError }}</p>

            <div v-for="node in structure" :key="node.part" :ref="'part-' + node.part" class="bench-part">
                <button
                    type="button"
                    class="bench-node"
                    :class="{ 'bench-node-on': selectedPart === node.part, 'bench-node-missing': !node.set, 'bench-node-done': node.set && selectedPart !== node.part && !failingParts.has(node.part), 'bench-node-failing': node.set && failingParts.has(node.part) }"
                    :data-set="node.set"
                    :data-fails="failingParts.has(node.part)"
                    :data-cy="dataTestLabel + '-Bench-node-' + node.part"
                    :title="structureFolded ? node.title + ': ' + node.lines.join('; ') : null"
                    :aria-expanded="selectedPart === node.part && !structureFolded"
                    @click="pressPart(node.part)"
                >
                    <span class="bench-node-title">{{ structureFolded ? node.title.split(' ')[0] : node.title }}</span>
                    <template v-if="!structureFolded">
                        <!-- A finished part stays one line; the selected or missing one says everything. -->
                        <span v-for="(line, i) in (node.set && selectedPart !== node.part ? node.lines.slice(0, 1) : node.lines)" :key="i" class="bench-node-line">{{ line }}</span>
                    </template>
                </button>

                <div
                    v-show="selectedPart === node.part && !structureFolded"
                    class="bench-editor"
                    @pointerdown.capture="holdStructureOpen"
                    @keydown.capture="holdStructureOpen"
                    :data-cy="dataTestLabel + '-Bench-editor-' + node.part"
                >
                    <BasicCoreSelector
                        ref="coreEditor"
                        v-if="node.part === BenchPart.Core"
                        :dataTestLabel="dataTestLabel"
                        :masStore="masStore"
                        :showEffectiveParameters="showEffectiveParameters"
                        :completeCoreOnMaterialChange="completeCoreOnMaterialChange"
                        :readOnly="readOnly"
                        :operatingPointIndex="operatingPointIndex"
                        :enableSimulation="enableSimulation"
                        :enableAutoSimulation="enableAutoSimulation"
                        :enableSubmenu="enableSubmenu"
                        :enableCustomize="enableCustomize"
                        :enableAdvise="enableAdvise"
                        :useVisualizers="false"
                        :showInfoPanel="false"
                        :forceUpdateVisualizer="redraw"
                        :imageUpToDate="true"
                        @customizeCore="$emit('customizeCore')"
                    />
                    <BasicWireBuilder
                        ref="wireEditor"
                        v-else-if="node.part === BenchPart.Windings"
                        :dataTestLabel="dataTestLabel"
                        :masStore="masStore"
                        :readOnly="readOnly"
                        :useVisualizers="false"
                        :showInfoPanel="false"
                        :enableSimulation="enableSimulation"
                        :enableAutoSimulation="enableAutoSimulation"
                        :enableSubmenu="enableSubmenu"
                        :enableAdvise="enableAdvise"
                        :isIsolatedApp="isIsolatedApp"
                        :showNumberWindings="true"
                        :operatingPointIndex="operatingPointIndex"
                        @windingIndexChanged="windingIndex = $event"
                    />
                    <template v-else-if="node.part === BenchPart.Arrangement">
                        <BasicCoilBuilder
                            v-if="enableCoil"
                            :dataTestLabel="dataTestLabel"
                            :masStore="masStore"
                            :readOnly="readOnly"
                            :useVisualizers="false"
                            :showInfoPanel="false"
                            :enableSimulation="enableSimulation"
                            :enableAutoSimulation="enableAutoSimulation"
                            :enableOptions="enableCoilOptions"
                            :enableSubmenu="enableSubmenu"
                            :enableAdvise="enableAdvise"
                            :operatingPointIndex="operatingPointIndex"
                            :showInterleavingOrder="showInterleavingOrder"
                            :enableTemperaturePlot="enableTemperaturePlot"
                            :onCanvas="onCanvas"
                            @arrange="arrange"
                            @showTemperature="showTemperature"
                            @fillingFactorsChanged="fillingFactors = $event"
                        />
                        <p v-else class="bench-note">This builder has no coil editor.</p>
                        <button
                            v-if="enablePinsScreen"
                            type="button"
                            class="bench-btn"
                            :data-cy="dataTestLabel + '-Bench-pins-button'"
                            @click="$emit('editPins')"
                        >Pins of the bobbin</button>
                    </template>
                </div>
            </div>
        </aside>

        <!-- Canvas: the engine's drawing, as large as the screen allows; the dock opens under it. -->
        <section class="bench-mid">
            <div class="bench-bar bench-canvas-bar">
                <span class="bench-view">
                    <button
                        type="button"
                        class="bench-btn"
                        :class="{ 'bench-btn-on': viewOpen }"
                        :data-cy="dataTestLabel + '-Bench-View-button'"
                        :aria-expanded="viewOpen"
                        @click="viewOpen = !viewOpen"
                    >
                        <i class="pi pi-eye"></i> View <i class="pi pi-angle-down"></i>
                    </button>
                    <div v-if="viewOpen" class="bench-pop" :data-cy="dataTestLabel + '-Bench-View-popover'">
                        <div class="bench-pop-row">
                            <span class="bench-pop-label">Look from</span>
                            <span class="bench-seg">
                                <button
                                    v-for="(label, key) in { [LOOK_FROM.Section]: 'Section', [LOOK_FROM.Solid]: '3D' }"
                                    :key="key"
                                    type="button"
                                    :class="{ 'bench-seg-on': lookFrom === key }"
                                    :data-cy="dataTestLabel + '-Bench-look-' + key"
                                    @click="lookFrom = key"
                                >{{ label }}</button>
                            </span>
                        </div>
                        <div class="bench-pop-row">
                            <span class="bench-pop-label">Draw</span>
                            <span class="bench-lenses">
                                <button
                                    v-for="(label, mode) in availableLenses"
                                    :key="mode"
                                    type="button"
                                    class="bench-lens"
                                    :class="{ 'bench-lens-on': lookFrom === LOOK_FROM.Section && shownLenses.includes(mode) }"
                                    :data-cy="dataTestLabel + '-Bench-lens-' + mode"
                                    @click="chooseLens(mode)"
                                >{{ label }}</button>
                            </span>
                        </div>
                        <div v-if="arranging" class="bench-pop-row">
                            <span class="bench-pop-label">On the arrangement</span>
                            <span class="bench-lenses">
                                <button
                                    v-for="(label, key) in ARRANGE_SHOWS"
                                    :key="key"
                                    type="button"
                                    class="bench-lens"
                                    :class="{ 'bench-lens-on': arrangeShows[key] }"
                                    :aria-pressed="arrangeShows[key]"
                                    :data-cy="dataTestLabel + '-Bench-arrange-shows-' + key"
                                    @click="arrangeShows[key] = !arrangeShows[key]"
                                >{{ label }}</button>
                            </span>
                        </div>
                        <div class="bench-pop-row">
                            <span class="bench-pop-label">Focus mode</span>
                            <button
                                type="button"
                                class="bench-btn"
                                :class="{ 'bench-btn-on': focusMode }"
                                :aria-pressed="focusMode"
                                title="Fades what you are not working on; warnings never fade"
                                :data-cy="dataTestLabel + '-Bench-focus-mode'"
                                @click="toggleFocusMode"
                            >{{ focusMode ? 'On: fading what you are not working on' : 'Off' }}</button>
                        </div>
                        <div class="bench-pop-row">
                            <span class="bench-pop-label">Side by side</span>
                            <button
                                type="button"
                                class="bench-btn"
                                :class="{ 'bench-btn-on': shownLenses.length === 2 }"
                                :data-cy="dataTestLabel + '-Bench-side-by-side'"
                                @click="lookFrom = LOOK_FROM.Section; toggleSideBySide()"
                            >{{ shownLenses.length === 2 ? 'Back to one drawing' : 'Show two drawings' }}</button>
                        </div>
                    </div>
                </span>
                <span class="bench-view-summary" :data-cy="dataTestLabel + '-Bench-View-summary'">{{ viewSummary }}</span>
                <span class="bench-spacer"></span>
                <!-- With automatic redraw or simulation off in Settings, the canvas offers them by hand (as the classic tool menu does). -->
                <button
                    v-if="!$settingsStore.magneticBuilderSettings.autoRedraw"
                    type="button"
                    class="bench-btn"
                    :data-cy="dataTestLabel + '-Bench-Redraw'"
                    @click="$stateStore.redraw()"
                ><i class="pi pi-pencil"></i> Redraw</button>
                <button
                    v-if="magneticBuilderSettingsStore.enableSimulation && !magneticBuilderSettingsStore.enableAutoSimulation"
                    type="button"
                    class="bench-btn"
                    :data-cy="dataTestLabel + '-Bench-Resimulate'"
                    @click="$stateStore.resimulate()"
                ><i class="pi pi-refresh"></i> Simulate</button>
                <!-- What is left on this stage, and its one main button (P7): one group, so on a narrow canvas the
                     line and its button move to the next row together, on the right. -->
                <span class="bench-next-group">
                    <span class="bench-next" :data-cy="dataTestLabel + '-Bench-Next'"><i class="pi pi-arrow-right"></i>{{ nextStep.text }}</span>
                    <button
                        v-if="nextStep.button != null"
                        type="button"
                        class="bench-btn bench-main-btn"
                        :data-cy="dataTestLabel + '-Bench-Next-button'"
                        @click="followNextStep"
                    >{{ nextStep.button }}</button>
                </span>
            </div>

            <div v-if="coreDraft != null" class="bench-canvas" :data-cy="dataTestLabel + '-Bench-CoreDraft'">
                <p v-if="coreDraft.refusal != null" class="bench-refused bench-draft" role="alert">The engine refused these dimensions. {{ coreDraft.refusal }}</p>
                <p v-else class="bench-note">The core is drawn here once it is complete. Still missing: {{ coreDraft.missing.join(', ') }}.</p>
            </div>
            <div v-show="coreDraft == null" class="bench-canvas" :data-cy="dataTestLabel + '-Bench-Canvas'">
                <!-- Always here, as the arrangement's editor draws into it. -->
                <div v-show="arranging" class="bench-drawing bench-arrange" :data-cy="dataTestLabel + '-Bench-drawing-' + ARRANGE">
                    <p v-if="coilRefusals.length > 0" class="bench-refused" role="alert" :data-cy="dataTestLabel + '-Bench-arrange-refused'">
                        <template v-if="!coilRefusals[0].stopped">The engine refused this coil. </template>{{ coilRefusals[0].message }}
                    </p>
                    <div ref="arrangeHost" class="bench-arrange-host"></div>
                </div>
                <template v-if="lookFrom === LOOK_FROM.Section">
                    <div
                        v-for="mode in drawnLenses"
                        :key="mode"
                        class="bench-drawing"
                        :data-cy="dataTestLabel + '-Bench-drawing-' + mode"
                    >
                        <!-- The engine refused this coil: said where the drawing would be, not left empty. -->
                        <p v-if="mode === PLOT_MODES.BASIC && coilRefusals.length > 0" class="bench-refused" role="alert" :data-cy="dataTestLabel + '-Bench-refused'">
                            <template v-if="!coilRefusals[0].stopped">The engine refused this coil. </template>{{ coilRefusals[0].message }}
                        </p>
                        <p v-if="mode === PLOT_MODES.BASIC && !hasCore" class="bench-note" :data-cy="dataTestLabel + '-Bench-no-core'">
                            The core is drawn here once it is chosen, then the coil as it is wound.
                        </p>
                        <Magnetic2DVisualizer
                            :dataTestLabel="dataTestLabel + '-Bench-Magnetic2DVisualizer-' + mode"
                            :coreAlone="true"
                            :modelValue="masStore.mas"
                            :forceUpdate="redraw"
                            :operatingPointIndex="operatingPointIndex"
                            :enableZoom="false"
                            :enableOptions="false"
                            :enableFringingOption="mode === PLOT_MODES.MAGNETIC_FIELD"
                            :enableHideOnFitting="enableSimulation"
                            :coilFits="true"
                            :plotModeInit="mode"
                            :availablePlotModes="Object.keys(availableLenses).filter((mode) => mode !== ARRANGE)"
                            :wholeSection="true"
                            :followContainer="true"
                            :includeFringingInit="$stateStore.magnetic2DVisualizerState.includeFringing"
                            :enableTemperaturePlot="enableTemperaturePlot"
                            :temperaturePlotWithheld="refusedCoreMaterial != null"
                            :backgroundColor="'var(--p-dark)'"
                            :textColor="'var(--p-white)'"
                            :loadingGif="$settingsStore.loadingGif"
                            @errorInImage="(message, error) => mode === PLOT_MODES.BASIC && geometryRefused(message, error)"
                            @imageDrawn="mode === PLOT_MODES.BASIC && geometryDrawn()"
                        >
                            <template #temperature-withheld>
                                <RefusedCoreMaterialStatement
                                    v-if="refusedCoreMaterial != null"
                                    :refusal="refusedCoreMaterial"
                                    :dataCy="dataTestLabel + '-TemperatureView-RefusedCoreMaterial'"
                                />
                            </template>
                        </Magnetic2DVisualizer>
                        <CoreDimensionLines
                            v-if="mode === PLOT_MODES.BASIC && showsDimensionLines"
                            :dataTestLabel="dataTestLabel"
                            :masStore="masStore"
                            :drawn="geometryDrawings"
                        />
                    </div>
                </template>
                <div v-else class="bench-drawing" :data-cy="dataTestLabel + '-Bench-drawing-solid'">
                    <MagneticPiecesView
                        v-if="masStore.mas?.magnetic?.coil?.turnsDescription != null"
                        :dataTestLabel="dataTestLabel + '-Bench-Magnetic3DVisualizer'"
                        :masStore="masStore"
                        :operatingPointIndex="operatingPointIndex"
                        :forceUpdate="redraw"
                        :loadingGif="$settingsStore.loadingGif"
                        @partSelected="selectPart"
                    />
                    <p v-else class="bench-note" :data-cy="dataTestLabel + '-Bench-no-solid'">
                        The 3D model needs a wound coil. Choose a wire and its turns under Windings and wires.
                    </p>
                </div>
            </div>

            <!-- Results: the numbers watched on every change, read only, always under the drawing. -->
            <ResultsStrip
                v-if="enableSimulation"
                v-show="coreDraft == null"
                :masStore="masStore"
                :operatingPointIndex="operatingPointIndex"
                :dataTestLabel="dataTestLabel"
            />

            <!-- Dock: the numbers and graphs of today's info panels, closed until a tab is chosen.
                 The panels stay mounted while it is closed: Core Info runs the simulation. -->
            <div class="bench-dock" :class="{ 'bench-dock-open': dockTab != null }" :style="{ '--dock-open-line': dockTab == null ? null : Object.keys(DOCK_TABS).indexOf(dockTab) }" :data-cy="dataTestLabel + '-Bench-Dock'">
                <div class="bench-bar bench-dock-tabs">
                    <button
                        v-for="(label, key, index) in DOCK_TABS"
                        :key="key"
                        type="button"
                        :style="{ '--dock-line': index }"
                        class="bench-tab"
                        :class="{ 'bench-tab-on': dockTab === key }"
                        :data-cy="dataTestLabel + '-Bench-Dock-tab-' + key"
                        :aria-expanded="dockTab === key"
                        @click="toggleDock(key)"
                    >{{ label }}</button>
                    <span class="bench-spacer"></span>
                    <button
                        v-if="dockTab != null"
                        type="button"
                        class="bench-btn bench-dock-hide"
                        :data-cy="dataTestLabel + '-Bench-Dock-hide'"
                        @click="dockTab = null"
                    >Hide</button>
                </div>

                <div v-show="dockTab === 'numbers'" class="bench-dock-body bench-numbers" :data-cy="dataTestLabel + '-Bench-Dock-numbers'">
                    <template v-if="enableSimulation">
                        <CoreInfo
                            :style="numbersOrder.core"
                            :dataTestLabel="dataTestLabel + '-CoreInfo'"
                            :advancedMode="$settingsStore.magneticBuilderSettings.advancedMode"
                            :masStore="masStore"
                            :operatingPointIndex="operatingPointIndex"
                            :enableAutoSimulation="enableAutoSimulation"
                        />
                        <WireInfo
                            :style="numbersOrder.wire"
                            :dataTestLabel="dataTestLabel + '-WireInfo'"
                            :advancedMode="$settingsStore.magneticBuilderSettings.advancedMode"
                            :masStore="masStore"
                            :operatingPointIndex="operatingPointIndex"
                            :windingIndex="windingIndex"
                            :enableAutoSimulation="enableAutoSimulation"
                        />
                        <CoilInfo
                            v-if="enableCoil"
                            :style="numbersOrder.coil"
                            :windingIndex="windingIndex"
                            :dataTestLabel="dataTestLabel + '-BasicCoreInfo'"
                            :advancedMode="$settingsStore.magneticBuilderSettings.advancedMode"
                            :masStore="masStore"
                            :operatingPointIndex="operatingPointIndex"
                            :enableAutoSimulation="enableAutoSimulation"
                            :fillingFactors="fillingFactors"
                        />
                    </template>
                    <p v-else class="bench-note">Simulation is off in this builder, so there are no numbers to show.</p>
                </div>

                <div v-if="dockTab === 'graphs'" class="bench-dock-body" :data-cy="dataTestLabel + '-Bench-Dock-graphs'">
                    <GraphPanel
                        v-if="enableGraphs && coilIsWound"
                        :dataTestLabel="dataTestLabel + '-Bench-Graph'"
                        :masStore="masStore"
                        :operatingPointIndex="operatingPointIndex"
                        v-model:graph="graph"
                        :domains="null"
                        title="Graphs"
                    />
                    <p v-else-if="!enableGraphs" class="bench-note">Graphs are off.
                        <button type="button" class="bench-btn" :data-cy="dataTestLabel + '-Bench-graphs-on'" @click="magneticBuilderSettingsStore.enableGraphs = true">Turn them on</button>
                    </p>
                    <p v-else class="bench-note">The graphs need a wound coil: a core, a wire and its turns.</p>
                </div>

                <!-- P10: MKF's drawings at the operating point shown; drawn only while their tab is open. -->
                <div v-if="dockTab === 'loop' || dockTab === 'thermal'" class="bench-dock-body" :data-cy="dataTestLabel + '-Bench-Dock-' + dockTab">
                    <BenchEngineDrawings
                        v-if="enableSimulation"
                        :key="dockTab"
                        :masStore="masStore"
                        :operatingPointIndex="operatingPointIndex"
                        :drawings="dockTab === 'loop' ? [EngineDrawing.BhLoopAnimation, EngineDrawing.BhWaveformAnimation] : [EngineDrawing.ThermalCircuit]"
                        :dataTestLabel="dataTestLabel + '-Bench-Drawings'"
                    />
                    <p v-else class="bench-note">Simulation is off in this builder, so the engine has no operating point to draw.</p>
                </div>

                <!-- P10: MKF's judgement of the copper that does not fit; the drawing paints the same problems red. -->
                <div v-if="dockTab === 'fit'" class="bench-dock-body" :data-cy="dataTestLabel + '-Bench-Dock-fit'">
                    <BenchFitProblems :masStore="masStore" :dataTestLabel="dataTestLabel + '-Bench-Fit'" />
                </div>
            </div>
        </section>

        <!-- Spec sheet: requirements and MKF's findings, judged by MKF; "Go to" opens the part. -->
        <SpecSheet
            ref="sheet"
            v-model:folded="sheetFolded"
            @rows="sheetRows = $event"
            :masStore="masStore"
            :operatingPointIndex="operatingPointIndex"
            :dataTestLabel="dataTestLabel"
            @goTo="goTo"
        />
    </div>
</template>

<style scoped>
.bench {
    display: grid;
    --bench-structure-width: 27rem;
    --bench-sheet-width: 3.2rem;
    grid-template-columns: var(--bench-structure-width) minmax(0, 1fr) var(--bench-sheet-width);
    width: 100%;
    flex: 1;
    min-height: 0;
    background: var(--p-dark);
    color: var(--p-white);
}
/* Folded, the column is wide enough for its longest part name ("Arrangement") with the done tick after it. */
.bench-folded {
    --bench-structure-width: 9.5rem;
}
.bench-folded .bench-node {
    padding-left: 0.5rem;
    padding-right: 0.5rem;
}
.bench-folded .bench-node-title {
    white-space: nowrap;
}
.bench-sheet-open {
    --bench-sheet-width: 24rem;
}

.bench-kind {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.4rem 0.75rem;
    border-bottom: 1px solid var(--p-gray-800);
}
.bench-kind-label {
    color: var(--p-gray-500);
    font-size: 0.8rem;
}
.bench-kind-title {
    flex: 1;
    font-weight: 650;
}
.bench-kind-note {
    margin: 0;
    padding: 0.35rem 0.75rem;
    font-size: 0.8rem;
    color: var(--p-warning);
    border-bottom: 1px solid var(--p-gray-800);
}
.bench-kind-error {
    color: var(--p-danger);
}
.bench-modal-back {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: rgba(var(--p-black-rgb), 0.55);
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 10vh;
}
.bench-modal {
    width: min(40rem, 92vw);
    background: var(--p-gray-900);
    border: 1px solid var(--p-gray-700);
    border-radius: 6px;
    box-shadow: 0 18px 40px rgba(var(--p-black-rgb), 0.6);
    padding-bottom: 0.5rem;
}
.bench-modal-note {
    margin: 0;
    padding: 0.5rem 0.9rem;
    font-size: 0.85rem;
    color: var(--p-gray-500);
}
.bench-kind-option {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 100%;
    text-align: left;
    padding: 0.5rem 0.9rem;
    background: transparent;
    color: var(--p-white);
    border: 0;
    border-top: 1px solid var(--p-gray-800);
    cursor: pointer;
}
.bench-kind-option:hover:not(:disabled) {
    background: var(--p-light);
}
.bench-kind-option:disabled {
    cursor: default;
    opacity: 0.55;
}
.bench-kind-option-on {
    background: rgba(var(--p-primary-rgb), 0.2);
}
.bench-kind-option-title {
    font-weight: 650;
}
.bench-kind-option-mark {
    font-weight: 400;
    color: var(--p-gray-500);
}
.bench-kind-option-line {
    font-size: 0.8rem;
    color: var(--p-gray-500);
}

.bench-structure {
    border-right: 1px solid var(--p-gray-800);
    overflow-y: auto;
    min-height: 0;
}

.bench-bar {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.35rem 0.75rem;
    min-height: 2.4rem;
    background: var(--p-light);
    border-bottom: 1px solid var(--p-gray-800);
}
.bench-title {
    font-weight: 700;
    font-size: 1rem;
    flex: 1;
}

.bench-btn,
.bench-tab,
.bench-lens,
.bench-seg button {
    font: inherit;
    font-size: 0.8rem;
    color: var(--p-white);
    background: transparent;
    border: 1px solid var(--p-gray-700);
    border-radius: 5px;
    padding: 0.15rem 0.55rem;
    cursor: pointer;
    white-space: nowrap;
}
.bench-btn:hover,
.bench-lens:hover {
    border-color: var(--p-gray-500);
}
.bench-btn-on {
    border-color: var(--p-primary);
    background: rgba(var(--p-primary-rgb), 0.2);
}
.bench-fold {
    margin-left: auto;
}

.bench-node {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 100%;
    text-align: left;
    padding: 0.45rem 0.75rem;
    background: transparent;
    color: inherit;
    border: 0;
    cursor: pointer;
}
.bench-node:hover {
    background: var(--p-light);
}
.bench-node-on {
    background: rgba(var(--p-primary-rgb), 0.2);
}
.bench-node-title {
    font-weight: 650;
}
.bench-node-line {
    font-size: 0.8rem;
    color: var(--p-gray-500);
}
.bench-node-done .bench-node-title::after {
    content: "";
    display: inline-block;
    width: 0.7rem;
    height: 0.45rem;
    margin-left: 0.45rem;
    border: solid var(--p-primary);
    border-width: 0 0 2px 2px;
    transform: rotate(-45deg) translateY(-0.2rem);
}
/* The next step is read whole: on a narrow canvas the group takes a second row of the bar, and the line wraps
   there if it must (ABT #3276). */
.bench-next-group {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    margin-left: auto;
    min-width: 0;
}
.bench-next {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    font-size: 0.85rem;
}
.bench-next .pi {
    color: var(--p-primary);
    font-size: 0.75rem;
}
.bench-main-btn {
    border-color: var(--p-primary);
    background: var(--p-primary);
    color: var(--p-dark);
    font-weight: 650;
}
/* Focus mode: what is not being worked on fades; a missing part (a warning) never does. */
.bench-focus .bench-node:not(.bench-node-on):not(.bench-node-missing),
.bench-focus .bench-dock:not(:hover) {
    opacity: 0.5;
    transition: opacity 0.15s;
}
.bench-focus .bench-structure:hover .bench-node {
    opacity: 1;
}
.bench-node-failing .bench-node-title::after {
    content: "\00d7";
    margin-left: 0.45rem;
    color: var(--p-danger);
}
.bench-refused {
    margin: 0 0 0.5rem;
    color: var(--p-danger);
    font-size: 0.9rem;
}
.bench-draft {
    padding: 1.5rem 0.75rem;
}
.bench-node-missing .bench-node-line {
    color: var(--p-warning);
}

.bench-editor {
    border-bottom: 1px solid var(--p-gray-800);
    padding: 0.4rem 0.5rem 0.6rem;
}

.bench-mid {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.bench-canvas-bar {
    position: relative;
    flex-wrap: wrap;
    row-gap: 0.3rem;
}
.bench-view {
    position: relative;
}
.bench-view-summary {
    color: var(--p-gray-500);
    font-size: 0.8rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.bench-pop {
    position: absolute;
    top: 2rem;
    left: 0;
    z-index: 40;
    width: 30rem;
    background: var(--p-gray-900);
    border: 1px solid var(--p-gray-700);
    border-radius: 6px;
    box-shadow: 0 18px 40px rgba(var(--p-black-rgb), 0.6);
    padding: 0.4rem 0;
}
.bench-pop-row {
    display: grid;
    grid-template-columns: 6.5rem 1fr;
    gap: 0.5rem;
    align-items: start;
    padding: 0.3rem 0.75rem;
}
.bench-pop-label {
    color: var(--p-gray-500);
    font-size: 0.8rem;
    padding-top: 0.2rem;
}
.bench-seg {
    display: inline-flex;
}
.bench-seg button {
    border-radius: 0;
}
.bench-seg button:first-child {
    border-radius: 5px 0 0 5px;
}
.bench-seg button:last-child {
    border-radius: 0 5px 5px 0;
}
.bench-seg-on {
    background: var(--p-primary) !important;
    border-color: var(--p-primary) !important;
    color: var(--p-dark) !important;
    font-weight: 650;
}
.bench-lenses {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
}
.bench-lens-on {
    border-color: var(--p-primary);
    background: rgba(var(--p-primary-rgb), 0.2);
    font-weight: 650;
}

.bench-canvas {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    gap: 0;
    overflow: hidden;
}
.bench-drawing {
    flex: 1 1 0;
    min-width: 0;
    padding: 0.5rem 0.75rem;
    overflow: auto;
    position: relative;
    border-right: 1px solid var(--p-gray-800);
}
.bench-drawing:last-child {
    border-right: 0;
}
.bench-arrange {
    display: flex;
    flex-direction: column;
    overflow: hidden;
}
.bench-arrange-host {
    flex: 1 1 0;
    min-height: 0;
}
/* The editors' own buttons, without the glow and the pulse of the classic page: what is next is said by the bar's line. */
.bench-editor :deep([class*="-config-header-btn"]) {
    background: transparent;
    border: 1px solid var(--p-gray-700) !important;
    border-radius: 5px;
    box-shadow: none !important;
    text-shadow: none !important;
    animation: none !important;
    color: var(--p-white) !important;
}
/* The editor is part of its row in the structure, not a card inside it. */
.bench-editor :deep(:is(.core-config-panel, .wire-config-panel, .coil-config-panel)) {
    background: none;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    margin: 0;
}
.bench-editor :deep(:is(.core-config-header, .wire-config-header, .coil-config-header)) {
    background: none;
    border-bottom-color: var(--p-gray-800);
}
/* A field's name is read whole. */
.bench-editor :deep(.dim-label) {
    white-space: normal;
    line-height: 1.15;
}
/* The drawing is sized to this panel; the visualizer's own cap of half the screen's height is lower, and the
   drawing, centred in it, lost its top behind the bar above. */
.bench-drawing :deep(.scaling-svg-container) {
    max-height: none;
}

.bench-dock {
    flex: none;
    border-top: 1px solid var(--p-gray-700);
    display: flex;
    flex-direction: column;
    min-height: 0;
}
.bench-dock-open {
    flex: 0 0 45%;
}
/* With the structure and the spec sheet both open the middle column is narrow: the tabs wrap onto a second
   line rather than running under the spec sheet, where they could not be clicked (ABT #3276). */
.bench-dock-tabs {
    gap: 0.25rem;
    flex-wrap: wrap;
}
.bench-tab {
    border-color: transparent;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--p-gray-500);
}
.bench-tab-on {
    color: var(--p-white);
    border-bottom-color: var(--p-primary);
}
.bench-spacer {
    flex: 1;
}
.bench-dock-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0.5rem 0.75rem;
}
.bench-numbers {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
    gap: 0.5rem 2rem;
    align-items: start;
}
/* The three info panels as one list under three headings: name, symbol, value. */
.bench-numbers :deep(:is(.coreinfo-panel, .wireinfo-panel, .coilinfo-panel)) {
    background: none;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    margin: 0;
    overflow: visible;
}
.bench-numbers :deep(:is(.coreinfo-header, .wireinfo-header, .coilinfo-header)) {
    background: none;
    border-bottom: 1px solid var(--p-gray-700);
    padding: 0.25rem 0;
}
.bench-numbers :deep(:is(.coreinfo-header-left, .wireinfo-header-left, .coilinfo-header-left) i) {
    display: none;
}
.bench-numbers :deep(:is(.coreinfo-body, .wireinfo-body, .coilinfo-body)) {
    padding: 0;
}
.bench-numbers :deep(:is(.coreinfo-grid, .wireinfo-grid, .coilinfo-grid)) {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
}
.bench-numbers :deep(:is(.coreinfo-cell, .wireinfo-cell, .coilinfo-cell)) {
    border-radius: 0;
    border-bottom: 1px solid var(--p-gray-800);
    padding: 0.2rem 0;
}
.bench-numbers :deep(:is(.coreinfo-cell, .wireinfo-cell, .coilinfo-cell):not(:has(.dim-ro-row))) {
    display: none;
}
.bench-numbers :deep(.dim-ro-container) {
    padding: 0 !important;
}
.bench-numbers :deep(.dim-ro-value-wrap) {
    flex: 0 0 6.75rem;
    width: auto;
    max-width: none;
}

.bench-note {
    color: var(--p-gray-500);
    font-size: 0.85rem;
    margin: 0;
    padding: 1.5rem 0.75rem;
}

/* A phone (ABT #3605): one page that scrolls. The drawing, the next step and the results first, then the parts, the
   spec sheet and the dock as lines that open in place. Same width as onPhone(). */
@media (max-width: 767.98px) {
    .bench {
        position: relative;
        display: flex;
        flex-direction: column;
    }
    .bench-mid,
    .bench-canvas-bar,
    .bench-dock-tabs {
        display: contents;
    }
    .bench-view {
        position: absolute;
        top: 0.35rem;
        left: 0.75rem;
        z-index: 40;
    }
    .bench-pop {
        width: calc(100vw - 1.5rem);
    }
    .bench-view-summary {
        order: 0;
        min-height: 2.7rem;
        padding: 0.65rem 0.75rem 0 6.5rem;
    }
    .bench-canvas {
        order: 1;
        flex: none;
        height: 75vw;
    }
    .bench-canvas-bar > .bench-btn {
        order: 2;
        margin: 0.4rem 0.75rem 0;
        padding: 0.4rem 0.75rem;
    }
    .bench-canvas-bar > .bench-spacer,
    .bench-dock-tabs > .bench-spacer {
        display: none;
    }
    .bench-next-group {
        order: 3;
        margin: 0;
        justify-content: space-between;
        padding: 0.5rem 0.75rem;
        border-top: 1px solid var(--p-gray-800);
    }
    .bench-main-btn {
        padding: 0.4rem 0.75rem;
    }
    .bench-mid > :deep(.rstrip-frame) {
        order: 4;
    }
    .bench-structure {
        order: 5;
        border-right: 0;
        border-top: 1px solid var(--p-gray-700);
        overflow: visible;
    }
    .bench-structure .bench-title {
        display: block !important;
    }
    .bench-part,
    .bench > :deep(.sheet) {
        scroll-margin-top: calc(var(--om-header-height, 60px) + 0.5rem);
    }
    .bench-node,
    .bench-folded .bench-node {
        padding: 0.75rem;
        border-bottom: 1px solid var(--p-gray-800);
    }
    .bench > :deep(.sheet) {
        order: 6;
    }
    .bench-dock,
    .bench-dock-open {
        order: 7;
        flex: none;
        border-top: 0;
    }
    .bench-tab {
        order: calc(var(--dock-line) * 2);
        text-align: left;
        padding: 0.75rem;
        border: 0;
        border-bottom: 1px solid var(--p-gray-800);
        font-size: 1rem;
        color: var(--p-white);
    }
    .bench-tab-on {
        background: rgba(var(--p-primary-rgb), 0.2);
    }
    .bench-dock-hide {
        display: none;
    }
    .bench-dock-body {
        order: calc(var(--dock-open-line) * 2 + 1);
        flex: none;
        max-width: 100vw;
    }
    .bench-numbers {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
