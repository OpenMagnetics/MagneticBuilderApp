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
import Magnetic2DVisualizer from '/WebSharedComponents/Common/Magnetic2DVisualizer.vue'
import Magnetic3DVisualizer from '/WebSharedComponents/Common/Magnetic3DVisualizer.vue'
</script>

<script>
import { BUILDER_LAYOUT_PROPS, BUILDER_LAYOUT_EMITS } from './layoutProps.js'
import { PLOT_MODES } from '/WebSharedComponents/Common/Magnetic2DVisualizer.vue'
import { benchStructure, BenchPart } from './benchStructure.js'
import { firstGraphOfDomains } from '../Graphs/graphRegistry.js'
import { useTaskQueueStore } from '../../../stores/taskQueue'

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
 * under the drawing, always in view. Not here yet: the kind-of-magnetic selector, the
 * history and the B-in-core and loss-map views (they wait on an engine binding).
 */
const LENSES = {
    [PLOT_MODES.BASIC]: 'Geometry',
    [PLOT_MODES.MAGNETIC_FIELD]: 'H field',
    [PLOT_MODES.ELECTRIC_FIELD]: 'Electric field',
    [PLOT_MODES.TEMPERATURE_FIELD]: 'Temperature',
    [PLOT_MODES.CONNECTIONS_YZ]: 'Connections',
};

const LOOK_FROM = Object.freeze({ Section: 'section', Solid: 'solid' });

const DOCK_TABS = {
    numbers: 'Numbers',
    graphs: 'Graphs',
};

export default {
    emits: BUILDER_LAYOUT_EMITS,
    props: { ...BUILDER_LAYOUT_PROPS },
    data() {
        return {
            taskQueueStore: useTaskQueueStore(),
            BenchPart,
            LOOK_FROM,
            PLOT_MODES,
            DOCK_TABS,
            selectedPart: BenchPart.Core,
            structureFolded: false,
            sheetFolded: true,
            viewOpen: false,
            lookFrom: LOOK_FROM.Section,
            lenses: [PLOT_MODES.BASIC],
            dockTab: null,
            windingIndex: 0,
            fillingFactors: null,
            graph: firstGraphOfDomains(['magnetic']),
            redraw: 0,
            subscriptions: [],
        };
    },
    computed: {
        structure() {
            return benchStructure(this.masStore.mas);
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
                if (mode === PLOT_MODES.TEMPERATURE_FIELD) return this.enableTemperaturePlot && this.enableSimulation;
                if (mode === PLOT_MODES.CONNECTIONS_YZ) return this.realWinding;
                return true;
            }));
        },
        shownLenses() {
            const shown = this.lenses.filter((mode) => mode in this.availableLenses);
            return shown.length > 0 ? shown : [PLOT_MODES.BASIC];
        },
        viewSummary() {
            if (this.lookFrom === LOOK_FROM.Solid) return '3D model';
            return `Section, ${this.shownLenses.map((mode) => LENSES[mode]).join(' and ')}`;
        },
    },
    mounted() {
        this.subscriptions.push(this.taskQueueStore.$onAction(({ name, args, after }) => {
            after(() => {
                if ((name === 'magneticBuilderReady' || name === 'masAutocompleted' || name === 'coreProcessed') && args[0] !== false) {
                    this.redraw += 1;
                }
            });
        }));
    },
    beforeUnmount() {
        this.subscriptions.forEach((unsubscribe) => unsubscribe());
    },
    methods: {
        selectPart(part) {
            this.selectedPart = part;
            this.structureFolded = false;
        },
        chooseLens(mode) {
            if (!(mode in LENSES)) throw new Error(`Unknown bench view '${mode}'`);
            this.lookFrom = LOOK_FROM.Section;
            this.lenses = this.lenses.length === 2 ? [this.lenses[0], mode] : [mode];
            if (this.lenses[0] === this.lenses[1]) this.lenses = [mode];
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
    <div class="bench" :class="{ 'bench-folded': structureFolded, 'bench-sheet-open': !sheetFolded }" :data-cy="dataTestLabel + '-LayoutBench'">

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
                    @click="structureFolded = !structureFolded"
                >
                    <i class="pi" :class="structureFolded ? 'pi-angle-double-right' : 'pi-angle-double-left'"></i>
                </button>
            </div>

            <div v-for="node in structure" :key="node.part" class="bench-part">
                <button
                    type="button"
                    class="bench-node"
                    :class="{ 'bench-node-on': selectedPart === node.part, 'bench-node-missing': !node.set }"
                    :data-cy="dataTestLabel + '-Bench-node-' + node.part"
                    :title="structureFolded ? node.title + ': ' + node.lines.join('; ') : null"
                    :aria-expanded="selectedPart === node.part && !structureFolded"
                    @click="selectPart(node.part)"
                >
                    <span class="bench-node-title">{{ structureFolded ? node.title.split(' ')[0] : node.title }}</span>
                    <template v-if="!structureFolded">
                        <span v-for="(line, i) in node.lines" :key="i" class="bench-node-line">{{ line }}</span>
                    </template>
                </button>

                <div
                    v-show="selectedPart === node.part && !structureFolded"
                    class="bench-editor"
                    :data-cy="dataTestLabel + '-Bench-editor-' + node.part"
                >
                    <BasicCoreSelector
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
                            @fillingFactorsChanged="fillingFactors = $event"
                        />
                        <p v-else class="bench-note">This builder has no coil editor.</p>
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
            </div>

            <div class="bench-canvas" :data-cy="dataTestLabel + '-Bench-Canvas'">
                <template v-if="lookFrom === LOOK_FROM.Section">
                    <div
                        v-for="mode in shownLenses"
                        :key="mode"
                        class="bench-drawing"
                        :data-cy="dataTestLabel + '-Bench-drawing-' + mode"
                    >
                        <Magnetic2DVisualizer
                            :dataTestLabel="dataTestLabel + '-Bench-Magnetic2DVisualizer-' + mode"
                            :modelValue="masStore.mas"
                            :forceUpdate="redraw"
                            :operatingPointIndex="operatingPointIndex"
                            :enableZoom="false"
                            :enableOptions="false"
                            :enableFringingOption="mode === PLOT_MODES.MAGNETIC_FIELD"
                            :enableHideOnFitting="enableSimulation"
                            :coilFits="true"
                            :plotModeInit="mode"
                            :availablePlotModes="Object.keys(availableLenses)"
                            :includeFringingInit="$stateStore.magnetic2DVisualizerState.includeFringing"
                            :enableTemperaturePlot="enableTemperaturePlot"
                            :backgroundColor="'var(--p-dark)'"
                            :textColor="'var(--p-white)'"
                            :loadingGif="$settingsStore.loadingGif"
                        />
                    </div>
                </template>
                <div v-else class="bench-drawing" :data-cy="dataTestLabel + '-Bench-drawing-solid'">
                    <Magnetic3DVisualizer
                        v-if="masStore.mas?.magnetic?.coil?.turnsDescription != null"
                        :dataTestLabel="dataTestLabel + '-Bench-Magnetic3DVisualizer'"
                        :magnetic="masStore.mas.magnetic"
                        :forceUpdate="redraw"
                        :showCore="true"
                        :showTurns="true"
                        :showBobbin="true"
                        :buttonColor="'var(--p-white)'"
                        :loadingGif="$settingsStore.loadingGif"
                        :backgroundColor="'var(--p-dark)'"
                    />
                    <p v-else class="bench-note" :data-cy="dataTestLabel + '-Bench-no-solid'">
                        The 3D model needs a wound coil. Choose a wire and its turns under Windings and wires.
                    </p>
                </div>
            </div>

            <!-- Results: the numbers watched on every change, read only, always under the drawing. -->
            <ResultsStrip
                v-if="enableSimulation"
                :masStore="masStore"
                :operatingPointIndex="operatingPointIndex"
                :dataTestLabel="dataTestLabel"
            />

            <!-- Dock: the numbers and graphs of today's info panels, closed until a tab is chosen.
                 The panels stay mounted while it is closed: Core Info runs the simulation. -->
            <div class="bench-dock" :class="{ 'bench-dock-open': dockTab != null }" :data-cy="dataTestLabel + '-Bench-Dock'">
                <div class="bench-bar bench-dock-tabs">
                    <button
                        v-for="(label, key) in DOCK_TABS"
                        :key="key"
                        type="button"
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
                        class="bench-btn"
                        :data-cy="dataTestLabel + '-Bench-Dock-hide'"
                        @click="dockTab = null"
                    >Hide</button>
                </div>

                <div v-show="dockTab === 'numbers'" class="bench-dock-body bench-numbers" :data-cy="dataTestLabel + '-Bench-Dock-numbers'">
                    <template v-if="enableSimulation">
                        <CoreInfo
                            :dataTestLabel="dataTestLabel + '-CoreInfo'"
                            :advancedMode="$settingsStore.magneticBuilderSettings.advancedMode"
                            :masStore="masStore"
                            :operatingPointIndex="operatingPointIndex"
                            :enableAutoSimulation="enableAutoSimulation"
                        />
                        <WireInfo
                            :dataTestLabel="dataTestLabel + '-WireInfo'"
                            :advancedMode="$settingsStore.magneticBuilderSettings.advancedMode"
                            :masStore="masStore"
                            :operatingPointIndex="operatingPointIndex"
                            :windingIndex="windingIndex"
                            :enableAutoSimulation="enableAutoSimulation"
                        />
                        <CoilInfo
                            v-if="enableCoil"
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
                    <p v-else-if="!enableGraphs" class="bench-note">Graphs are off. Turn them on in the builder's Settings.</p>
                    <p v-else class="bench-note">The graphs need a wound coil: a core, a wire and its turns.</p>
                </div>
            </div>
        </section>

        <!-- Spec sheet: requirements and MKF's findings, judged by MKF; "Go to" opens the part. -->
        <SpecSheet
            v-model:folded="sheetFolded"
            :masStore="masStore"
            :operatingPointIndex="operatingPointIndex"
            :dataTestLabel="dataTestLabel"
            @goTo="selectPart"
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
.bench-folded {
    --bench-structure-width: 6.5rem;
}
.bench-sheet-open {
    --bench-sheet-width: 24rem;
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
    border-left: 3px solid transparent;
    cursor: pointer;
}
.bench-node:hover {
    background: var(--p-light);
}
.bench-node-on {
    background: rgba(var(--p-primary-rgb), 0.2);
    border-left-color: var(--p-primary);
}
.bench-node-title {
    font-weight: 650;
}
.bench-node-line {
    font-size: 0.8rem;
    color: var(--p-gray-500);
}
.bench-node-missing .bench-node-line {
    color: var(--p-warning);
}

.bench-editor {
    border-left: 3px solid var(--p-primary);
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
    border-right: 1px solid var(--p-gray-800);
}
.bench-drawing:last-child {
    border-right: 0;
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
.bench-dock-tabs {
    gap: 0.25rem;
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
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    align-items: start;
}

.bench-note {
    color: var(--p-gray-500);
    font-size: 0.85rem;
    margin: 0;
    padding: 1.5rem 0.75rem;
}
</style>
