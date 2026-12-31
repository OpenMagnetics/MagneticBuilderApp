<script setup>
import { withOwnMaterial } from '../Core/ownMaterial.js'
import BasicCoilSelector from './BasicCoilSelector.vue'
import PlanarCoilSelector from './PlanarCoilSelector.vue'
import ArrangementEditor from './ArrangementEditor.vue'
import { deepCopy } from '/WebSharedComponents/assets/js/utils.js'
import { useTaskQueueStore } from '../../../stores/taskQueue'
</script>

<script>
import { PLOT_MODES } from '/WebSharedComponents/Common/Magnetic2DVisualizer.vue'

export default {
    emits: ['fillingFactorsChanged', 'arrange', 'showTemperature'],
    props: {
        /** The Build bench edits the arrangement on its own canvas: { drawIn, shows, temperatureShown }, see ArrangementEditor. */
        onCanvas: {
            type: Object,
            default: null,
        },
        /** Passed through: a layout may place the coil's numbers elsewhere. */
        showInfoPanel: {
            type: Boolean,
            default: true,
        },
        dataTestLabel: {
            type: String,
            default: '',
        },
        masStore: {
            type: Object,
            required: true,
        },
        useVisualizers: {
            type: Boolean,
            default: true,
        },
        enableSimulation: {
            type: Boolean,
            default: true,
        },
        enableAutoSimulation: {
            type: Boolean,
            default: true,
        },
        enableSubmenu: {
            type: Boolean,
            default: true,
        },
        enableOptions: {
            type: Boolean,
            default: true,
        },
        enableAdvise: {
            type: Boolean,
            default: true,
        },
        readOnly: {
            type: Boolean,
            default: false,
        },
        showInterleavingOrder: {
            type: Boolean,
            default: true,
        },
        operatingPointIndex: {
            type: Number,
            default: 0,
        },
        enableTemperaturePlot: {
            type: Boolean,
            default: true,
        },
    },
    data() {
        const taskQueueStore = useTaskQueueStore();
        const coilFits = true;
        const imageUpToDate = false;
        const coilHash = "";
        const inputsHash = "";
        const retries = 0;
        const forceUpdate = 0;
        const subscriptions = [];
        const plotError = '';

        return {
            plotError,
            taskQueueStore,
            coilFits,
            imageUpToDate,
            coilHash,
            retries,
            inputsHash,
            forceUpdate,
            subscriptions,
            _retryTimer: null,
        }
    },
    computed: {
        /** Wound wire, not a printed (planar) coil. */
        isWound() {
            const { wiringTechnology } = this.masStore.mas.inputs.designRequirements;
            return wiringTechnology == null || wiringTechnology.toLowerCase() == 'wound';
        },
        // The coil needs a bobbin, and a bobbin needs a complete core. A core with a
        // shape but no material yet (the isolated app lets a wire be chosen first) is
        // not processed and has only the "Dummy" bobbin placeholder; the coil panel
        // mounted on it threw on every render and on every margin update. Same test
        // as BasicCoreSelector's coreIncomplete.
        missingMaterial() {
            const fd = this.masStore.mas.magnetic.core?.functionalDescription;
            if (fd == null) return true;
            const material = Array.isArray(fd.material) ? fd.material[0] : fd.material;
            return material == null
                || (typeof material === 'string' && material === '')
                || (typeof material === 'object' && (material.name == null || material.name === ''));
        },
        missingWires() {
            let isMissingWires = false;
            this.masStore.mas.magnetic.coil.functionalDescription.forEach((winding, index) => {
                if (winding.wire == "Dummy" || winding.wire == "" || winding.wire == null) {
                    isMissingWires = true;
                }
                else {
                    if (winding.wire.type == null) {
                        isMissingWires = true;
                    }
                }
            })
            return isMissingWires;
        }
    },
    watch: {
    },
    mounted () {
        // Reset hashes on mount to force fresh plot when returning to builder
        this.coilHash = "";
        this.inputsHash = "";
        this.imageUpToDate = false;

        this.subscriptions.push(this.$stateStore.$onAction(({name, args, after}) => {
            after(() => {
                if (name == "redraw") {
                    if (!this.taskQueueStore.windingIndexChangeBlock) {
                        this.retries = 1;
                        this.imageUpToDate = false;
                        this.tryPlot(false);
                    }
                }
            });
        }))

        this.subscriptions.push(this.taskQueueStore.$onAction(({name, args, after}) => {
            // Mark image as outdated immediately when wire creation or winding starts
            if (name == "createNewWire") {
                if (!this.taskQueueStore.windingIndexChangeBlock) {
                    this.imageUpToDate = false;
                }
            }
            after(() => {
                if (name == "wind" || name == "windPlanar") {
                    if (!this.taskQueueStore.windingIndexChangeBlock) {
                        this.imageUpToDate = false;
                    }
                }
                if (name == "wound" || name == "planarWound" || name == "coreShapeProcessed" || name == "coreMaterialProcessed" || name == "coreProcessed") {
                    if (args[0]) {
                        // If coreMaterialProcessed, update MAS with full material object
                        if (name == "coreMaterialProcessed" && args[1]) {
                            const coreMaterial = args[1];
                            const functionalDescription = this.masStore?.mas?.magnetic?.core?.functionalDescription;
                            if (functionalDescription) {
                                functionalDescription.material = withOwnMaterial(functionalDescription, coreMaterial);
                            }
                        }
                        // Skip plot on coreProcessed if bobbin regen is pending —
                        // wound action will trigger the final plot after winding completes.
                        const skipPlot = name == "coreProcessed" && this.taskQueueStore.bobbinRegenerationPending;
                        if (!skipPlot && this.$settingsStore.magneticBuilderSettings.autoRedraw && !this.taskQueueStore.windingIndexChangeBlock) {
                            this.imageUpToDate = false;
                            this.tryPlot(false);
                        }
                        else {
                            this.imageUpToDate = false;
                        }
                    }
                    else {
                        console.error(args[1])
                    }
                }

                if (name == "newWireCreated") {
                    if (this.$settingsStore.magneticBuilderSettings.autoRedraw && !this.taskQueueStore.windingIndexChangeBlock) {
                        this.imageUpToDate = false;
                        this.tryPlot(false);
                    }
                }
                // When builder is ready with an existing design, refresh the visualizer
                if (name == "magneticBuilderReady") {
                    if (this.masStore.mas.magnetic?.coil?.turnsDescription != null) {
                        this.imageUpToDate = false;
                        this.tryPlot(true);
                    }
                }
            });
        }))
    },
    beforeUnmount () {
        if (this._retryTimer) clearTimeout(this._retryTimer);
        this.subscriptions.forEach((subscription) => {subscription();})
    },
    methods: {
        tryPlot(force) {
            const newCoilHash = JSON.stringify(this.masStore.mas.magnetic.coil);
            let newInputsHash = "";
            if (this.masStore.mas.inputs.operatingPoints.length > 0) {
                newInputsHash = JSON.stringify(this.masStore.mas.inputs.operatingPoints[0].excitationsPerWinding[0].voltage) + JSON.stringify(this.masStore.mas.inputs.operatingPoints[0].excitationsPerWinding[0].current);
            }
            if (force || !this.imageUpToDate || newCoilHash != this.coilHash || newInputsHash != this.inputsHash) {
                this.coilHash = newCoilHash;
                this.inputsHash = newInputsHash;
                this.forceUpdate += 1;
                this.imageUpToDate = true;
            }
        },
        plotModeChange(newMode) {
            this.$stateStore.magnetic2DVisualizerState.plotMode = newMode;
            this.forceUpdate += 1;
        },
        swapIncludeFringing(newValue) {
            this.$stateStore.magnetic2DVisualizerState.includeFringing = newValue == '1';
        },
        fits(coilFits) {
            this.coilFits = coilFits;
        },
        errorInImage(message) {
            this.imageUpToDate = false;

            // Web bug reports #165 / #167. This used to retry every failure on a 1 s timer.
            // For a transient one (the plot fired before the turns existed) that is right;
            // for a deterministic engine refusal -- a wire the thermal model cannot read,
            // say -- it re-runs the same doomed call once a second and the app feels like
            // it is hanging, which is exactly what both reporters described. A failure that
            // came with a reason is not going to fix itself, so stop retrying it.
            if (message) {
                this.plotError = String(message);
                // A failed temperature plot says why in the plot area and leaves no drawing behind:
                // that is the view's current state, not a stale image, so it is not dimmed.
                if (this.$stateStore.magnetic2DVisualizerState.plotMode === PLOT_MODES.TEMPERATURE_FIELD) {
                    this.imageUpToDate = true;
                }
                return;
            }
            this.plotError = '';

            if (this.retries > 0) {
                if (this._retryTimer) clearTimeout(this._retryTimer);
                this._retryTimer = setTimeout(() => {
                    this._retryTimer = null;
                    this.imageUpToDate = false;
                    this.tryPlot(true);
                    this.retries -= 1;
                }, 1000);
            }
        },
    }
}
</script>

<template>
    <h5 v-if="masStore.mas.magnetic.core == null || masStore.mas.magnetic.core.functionalDescription.shape == ''" class="text-danger my-2">Select a core first</h5>
    <h5 v-else-if="missingMaterial" class="text-danger my-2">Select a core material</h5>
    <h5 v-if="missingWires" class="text-danger my-2">Select wires</h5>
    <div v-if="!missingWires && !missingMaterial && masStore.mas.magnetic.core != null && masStore.mas.magnetic.core.functionalDescription.shape != ''" class="container">
        <div class="row">
            <ArrangementEditor
                v-if="isWound && onCanvas != null"
                :dataTestLabel="dataTestLabel"
                :masStore="masStore"
                :readOnly="readOnly"
                :operatingPointIndex="operatingPointIndex"
                :enableSimulation="enableSimulation"
                :enableAutoSimulation="enableAutoSimulation"
                :enableSubmenu="enableSubmenu"
                :showInterleavingOrder="showInterleavingOrder"
                :enableTemperaturePlot="enableTemperaturePlot"
                :drawIn="onCanvas.drawIn"
                :drawingShows="onCanvas.shows"
                :temperatureShown="onCanvas.temperatureShown"
                @fillingFactorsChanged="$emit('fillingFactorsChanged', $event)"
                @fits="fits"
                @arrange="$emit('arrange')"
                @showTemperature="$emit('showTemperature', $event)"
            />
            <BasicCoilSelector
                :showInfoPanel="showInfoPanel"
                @fillingFactorsChanged="$emit('fillingFactorsChanged', $event)"
                v-else-if="isWound"
                :masStore="masStore"
                :readOnly="readOnly"
                :operatingPointIndex="operatingPointIndex"
                :enableSimulation="enableSimulation"
                :enableAutoSimulation="enableAutoSimulation"
                :enableSubmenu="enableSubmenu"
                :useVisualizers="useVisualizers"
                :imageUpToDate="imageUpToDate"
                :forceUpdateVisualizer="forceUpdate"
                :showInterleavingOrder="showInterleavingOrder"
                :enableTemperaturePlot="enableTemperaturePlot"
                @fits="fits"
                @plotModeChange="plotModeChange"
                @swapIncludeFringing="swapIncludeFringing"
                @errorInImage="errorInImage"
            />
            <PlanarCoilSelector
                v-else
                :masStore="masStore"
                :readOnly="readOnly"
                :operatingPointIndex="operatingPointIndex"
                :enableSimulation="enableSimulation"
                :enableAutoSimulation="enableAutoSimulation"
                :enableSubmenu="enableSubmenu"
                :useVisualizers="useVisualizers"
                :imageUpToDate="imageUpToDate"
                :forceUpdateVisualizer="forceUpdate"
                :showInterleavingOrder="showInterleavingOrder"
                :enableTemperaturePlot="enableTemperaturePlot"
                @fits="fits"
                @plotModeChange="plotModeChange"
                @swapIncludeFringing="swapIncludeFringing"
                @errorInImage="errorInImage"
            />
        </div>
    </div>
</template>

<style scoped>
</style>
