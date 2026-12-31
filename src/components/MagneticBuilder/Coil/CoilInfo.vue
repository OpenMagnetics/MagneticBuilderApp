<script setup>
import { removeTrailingZeroes, deepCopy, isMobile, effectiveBobbin, formatPower } from '/WebSharedComponents/assets/js/utils.js'
import DimensionReadOnly from '/WebSharedComponents/DataInput/DimensionReadOnly.vue'
import CurrentSignOffer from '/WebSharedComponents/Common/CurrentSignOffer.vue'
import WindingSelector from '../Common/WindingSelector.vue'
import { tooltipsMagneticBuilder } from '/WebSharedComponents/assets/js/texts.js'
import { useTaskQueueStore } from '../../../stores/taskQueue'
import { useModelSettingsStore } from '../../../stores/modelSettings'
import { useSimulationFindingsStore, designSignature } from '../../../stores/simulationFindings'
import { usePendingWindsStore } from '../../../stores/pendingWinds'
import { useRefusedCoreMaterialStore } from '../../../stores/refusedCoreMaterial'
import RefusedCoreMaterialStatement from '../Common/RefusedCoreMaterialStatement.vue'
import * as Defaults from '/WebSharedComponents/assets/js/defaults.js'
</script>

<script>
// Warnings and errors go to the host's log when it has one (notices.js).
import { reportNotice, noticesShownInline } from '/WebSharedComponents/assets/js/notices.js'
import { engineMessageInFull, engineMessageFirstSentence } from '../engineMessage.js'
import { describeCoreHold } from '../coreHold.js'
import { currentEngineSettings, engineAbortMessage } from '/WebSharedComponents/assets/js/mkfRuntime.js'
import { coreInfoModels } from '../Core/coreInfoModels.js'
import { currentSignRefusalOf, CurrentSignCalculation } from '/WebSharedComponents/assets/js/currentSignRefusal.js'
import * as windingFit from './windingFit.js'
import { simulationNeedOf } from '../layouts/benchStructure.js'

export default {
    // The bench's Numbers tab: names in full (see DimensionReadOnly).
    inject: { numbersInFull: { default: false } },
    props: {
        dataTestLabel: {
            type: String,
            default: '',
        },
        masStore: {
            type: Object,
            required: true,
        },
        operatingPointIndex: {
            type: Number,
            default: 0,
        },
        advancedMode: {
            type: Boolean,
            default: true,
        },
        enableAutoSimulation: {
            type: Boolean,
            default: true,
        },
        fillingFactors: {
            type: Object,
            default: null,
        },
        sectionsOrientation: {
            type: String,
            default: null,
        },
        /** The winding the host's editor is on: the panel follows it; null leaves it to the panel's own selector. */
        windingIndex: {
            type: Number,
            default: null,
        },
    },
    data() {
        const taskQueueStore = useTaskQueueStore();
        const modelSettingsStore = useModelSettingsStore();
        const outputsData = {};
        const selectedWindingIndex = this.windingIndex ?? 0;
        const loading = false;
        const recentChange = false;
        const tryingToSend = false;
        const lastSimulatedInputs = "";
        const lastSimulatedMagnetics = "";
        const lastSimulatedModels = "";
        const dataUptoDate = false;
        const simulationError = '';
        const subscriptions = [];

        return {
            taskQueueStore,
            modelSettingsStore,
            outputsData,
            selectedWindingIndex,
            recentChange,
            tryingToSend,
            loading,
            lastSimulatedInputs,
            lastSimulatedMagnetics,
            lastSimulatedModels,
            dataUptoDate,
            simulationError,
            // Set while the engine refuses a winding's current for its sign: the offer to invert it says so itself, in place
            // of the error (ABT #3527). Kept apart from the text: two refusals may be worded the same.
            currentSignRefusal: null,
            subscriptions,
            _simTimer: null,
            _waitTimer: null,
            _simulateOnceWound: false,
            // Numbers the simulations asked for, so that a refusal can tell whether a later one is on its way.
            simulationRequest: 0,
            // What the simulation on its way computes, or null. The page asks again for several reasons as it opens.
            simulationRunning: null,
            // A/mm² in each winding's copper, of the design the outputs are for.
            currentDensityPerWinding: [],
            // On a held core: the core losses just before the hold (W), from the engine's core-loss calculation.
            lossesBeforeHold: null,
        }
    },
    computed: {
        simulationNeed() {
            return simulationNeedOf(this.masStore.mas);
        },
        simulationErrorShort() {
            return engineMessageFirstSentence(this.simulationError);
        },
        simulationErrorFull() {
            return engineMessageInFull(this.simulationError);
        },
        // ABT #2370: MKF held the core at its material's data limit for this operating point
        // (analyze_results' CORE_ABOVE_MATERIAL_DATA_LIMIT). The core losses of a held core are
        // not the design's: the total adds the losses just before the hold instead, marked.
        coreHeldFinding() {
            return useSimulationFindingsStore().of(this.masStore.$id).find((finding) =>
                finding.code == 'CORE_ABOVE_MATERIAL_DATA_LIMIT' && finding.operatingPointIndex == this.operatingPointIndex) ?? null;
        },
        // MKF's CORE_SATURATES finding on this operating point: the total is shown, marked (Alf, 2026-11-20).
        coreSaturatesFinding() {
            return useSimulationFindingsStore().of(this.masStore.$id).find((finding) =>
                finding.code == 'CORE_SATURATES' && finding.operatingPointIndex == this.operatingPointIndex) ?? null;
        },
        // The total shown: on a held core the winding losses plus the core losses just before the hold (Alf,
        // 2026-11-20), else the simulated total.
        shownTotalLosses() {
            if (this.coreHeldFinding != null) {
                return this.lossesBeforeHold == null || this.outputsData.windingLosses == null ? null
                    : this.outputsData.windingLosses + this.lossesBeforeHold;
            }
            return this.outputsData.totalLosses;
        },
        // Why the total is marked in the danger colour, shown on hover; null when it is not.
        totalLossesWarning() {
            return this.coreHeldFinding?.message ?? this.coreSaturatesFinding?.message ?? null;
        },
        // MKF refused the design's copy of its core material when it was loaded: nothing is
        // computed with it until it is updated (Alf, 2026-10-27).
        refusedCoreMaterial() {
            return useRefusedCoreMaterialStore().of(this.masStore.$id, this.masStore.mas.magnetic.core?.functionalDescription?.material);
        },
        windPending() {
            return usePendingWindsStore().isPending(this.masStore.$id);
        },
        hasCalculableData() {
            return this.masStore.mas.magnetic.coil?.turnsDescription != null;
        },
        contiguousLabel() {
            try {
                if (effectiveBobbin(this.masStore.mas.magnetic.coil.bobbin).processedDescription.windingWindows[0].shape == "rectangular") {
                    return "height";
                }
                else {
                    return "angle";
                }
            }
            catch (e) {
                return "height";
            }
        },
        overlappingLabel() {
            try {
                if (effectiveBobbin(this.masStore.mas.magnetic.coil.bobbin).processedDescription.windingWindows[0].shape == "rectangular") {
                    return "width";
                }
                else {
                    return "radial";
                }
            }
            catch (e) {
                return "width";
            }
        },
        // Fill factor above 100 % means the winding physically cannot fit this
        // core. The tinted number alone proved too subtle: the Core "Advise"
        // button keeps the existing wire while swapping the core, and shipped
        // designs ended up at >200 % with only an orange digit as feedback
        // (ABT #147).
        windingDoesNotFit() {
            return windingFit.windingDoesNotFit(this.fillingFactors, this.sectionsOrientation);
        },
        windingDoesNotFitMessage() {
            const stackingLabel = this.sectionsOrientation == 'contiguous' ? this.contiguousLabel : this.overlappingLabel;
            return windingFit.windingDoesNotFitMessage(this.fillingFactors, this.sectionsOrientation, stackingLabel == 'radial' ? 'radial height' : stackingLabel);
        },
    },
    watch: {
        windingIndex(index) {
            if (index != null) this.selectedWindingIndex = index;
        },
        windPending(pending) {
            if (!pending && this._simulateOnceWound) {
                this.simulateOnceWound();
            }
        },
        simulationError(message) {
            reportNotice('ERROR', 'Coil info', message);
        },
        // A held core's losses before the hold are not in the simulated outputs: the engine's core-loss
        // calculation states them, asked with Core Info's models.
        coreHeldFinding: {
            handler(finding) {
                this.lossesBeforeHold = null;
                if (finding == null) return;
                const models = coreInfoModels(this.$userStore, this.modelSettingsStore, null);
                const operatingPointIndex = this.operatingPointIndex;
                this.taskQueueStore.calculateCoreLosses(this.masStore.mas.magnetic, this.masStore.mas.inputs, operatingPointIndex, models)
                .then((data) => {
                    if (data == null) {
                        throw new Error('the core is not complete enough to compute its losses before the hold');
                    }
                    const hold = describeCoreHold(data.coreLossesData);
                    if (this.coreHeldFinding !== finding) return;
                    this.lossesBeforeHold = hold?.lossesBeforeHold ?? null;
                    if (this.lossesBeforeHold != null) {
                        useSimulationFindingsStore().lossesBeforeHoldSet(this.masStore.$id, operatingPointIndex, this.lossesBeforeHold);
                    }
                })
                .catch((error) => {
                    this.setSimulationError(`The losses before the hold could not be computed: ${error?.message || String(error)}`);
                });
            },
        },
        'operatingPointIndex': {
            handler(newValue, oldValue) {
                this.updateFields(this.masStore.mas.outputs);
                this.updateCurrentDensities(this.simulationRequest);
            },
          deep: true
        },
        'enableAutoSimulation': {
            handler(newValue, oldValue) {
                // When auto-simulation is turned off, mark data as outdated
                // so the user knows they need to manually resimulate
                if (!newValue) {
                    this.dataUptoDate = false;
                }
            },
        },
    },
    mounted () {
        // Reset simulation cache when component is mounted to ensure fresh simulation
        // This handles the case when returning from operating points or other views
        this.lastSimulatedInputs = "";
        this.lastSimulatedMagnetics = "";
        this.lastSimulatedModels = "";

        this.subscriptions.push(this.taskQueueStore.$onAction(({name, args, after}) => {
            // Mark as outdated immediately when wind starts
            if (name == "wind" || name == "windPlanar") {
                this.dataUptoDate = false;
            }
            after(() => {
                // The coil is in the design now, and `wound` simulates it a moment later. Until then the numbers shown
                // are an earlier state's, not none (ABT #4370).
                if ((name == "wind" || name == "windPlanar") && this.enableAutoSimulation) {
                    useSimulationFindingsStore().simulationDueSet(this.masStore.$id, true);
                }
                if (name == "wound" || name == "planarWound" || name == "coreShapeProcessed" || name == "coreMaterialProcessed" || name == "coreProcessed") {
                    if (args[0]) {
                        this.dataUptoDate = false;
                        // Skip simulation on coreProcessed if bobbin is being regenerated —
                        // wound action will trigger simulation after winding with the new bobbin.
                        const skipSim = name == "coreProcessed" && this.taskQueueStore.bobbinRegenerationPending;
                        if (!skipSim && this.enableAutoSimulation) {
                            this.simulate();
                        }
                    }
                    else {
                        console.error(args[1])
                        this.dataUptoDate = false;
                    }
                    if (name == "wound" || name == "planarWound") {
                        useSimulationFindingsStore().simulationDueSet(this.masStore.$id, false);
                    }
                }
                // When builder is ready with an existing design, run simulation
                if (name == "magneticBuilderReady") {
                    if (this.masStore.mas.magnetic?.coil?.turnsDescription != null && this.enableAutoSimulation) {
                        this.loading = true;
                        this.dataUptoDate = false;
                        this.simulate();
                    }
                }
            });
        }))

        // Listen for global resimulate action from stateStore
        this.subscriptions.push(this.$stateStore.$onAction(({name, after}) => {
            after(() => {
                if (name == "resimulate") {
                    this.loading = true;
                    this.simulateOnceWound();
                }
            });
        }))

        // Wait for modelSettings to be initialized before starting simulation
        this.waitForModelSettingsAndSimulate();
    },
    beforeUnmount () {
        if (this._simTimer) clearTimeout(this._simTimer);
        if (this._waitTimer) clearTimeout(this._waitTimer);
        useSimulationFindingsStore().simulationDueSet(this.masStore.$id, false);
        this.subscriptions.forEach((subscription) => {subscription();})
    },
    methods: {
        setSimulationError(message, currentSignRefusal = null) {
            this.simulationError = message;
            this.currentSignRefusal = currentSignRefusal;
        },
        overfilledText(factorName) {
            return windingFit.overfilledCellText(this.fillingFactors, this.sectionsOrientation, factorName);
        },
        inlineNotices() {
            return noticesShownInline();
        },
        waitForModelSettingsAndSimulate() {
            // Wait for modelSettings to be initialized AND have valid models before calculating
            if (this.modelSettingsStore.isInitialized &&
                Object.keys(this.modelSettingsStore.availableMagneticFieldStrengthModels).length > 0) {
                if (this.enableAutoSimulation) {
                    this.loading = true;
                    this.recentChange = true;
                    this.tryToSimulate();
                } else {
                    this.loading = false;
                    this.dataUptoDate = false;
                }
            } else {
                // Check again in 100ms
                this._waitTimer = setTimeout(() => {
                    this._waitTimer = null;
                    this.waitForModelSettingsAndSimulate();
                }, 100);
            }
        },
        // A simulation asked for by hand answers for the coil the pending winds leave (ABT #3499).
        simulateOnceWound() {
            this._simulateOnceWound = this.windPending;
            if (!this._simulateOnceWound) {
                this.simulate();
            }
        },
        tryToSimulate() {
            if (!this.tryingToSend) {
                this.recentChange = false
                this.dataUptoDate = false
                this.tryingToSend = true
                if (this._simTimer) clearTimeout(this._simTimer);
                this._simTimer = setTimeout(() => {
                    this._simTimer = null;
                    if (this.recentChange) {
                        this.tryingToSend = false
                        this.tryToSimulate()
                    }
                    else {
                        if (this.enableAutoSimulation) {
                            this.simulate();
                            this.loading = true;
                        } else {
                            this.loading = false;
                        }
                        this.tryingToSend = false;
                    }
                }
                , this.$settingsStore.waitingTimeAfterChange);
            }
        },
        powerLabel(watts) {
            const { label, unit } = formatPower(watts);
            return `${Number(Number(label).toPrecision(3))} ${unit}`;
        },
        /** Each winding's current density, for the simulation `request`: a later one replaces it. */
        async updateCurrentDensities(request) {
            const operatingPoint = this.masStore.mas.inputs.operatingPoints[this.operatingPointIndex];
            const windings = this.masStore.mas.magnetic.coil.functionalDescription;
            try {
                const densities = await Promise.all(windings.map((winding, index) => this.taskQueueStore.calculateEffectiveCurrentDensity(winding, operatingPoint, index)));
                if (request === this.simulationRequest) this.currentDensityPerWinding = densities;
            }
            catch (error) {
                if (request === this.simulationRequest) this.currentDensityPerWinding = [];
                reportNotice('ERROR', 'Coil info', `The current density of the windings could not be computed: ${error?.message ?? error}`);
            }
        },
        updateFields(outputs) {
            this.outputsData.proximityLosses = 0;
            this.outputsData.ohmicLosses = 0;
            this.outputsData.acLosses = 0;
            this.outputsData.skinLosses = 0;
            this.outputsData.dcResistancePerWinding = [];
            this.outputsData.effectiveResistancePerWinding = [];
            this.outputsData.proximityLossesPerWinding = [];
            this.outputsData.ohmicLossesPerWinding = [];
            this.outputsData.skinLossesPerWinding = [];
            this.outputsData.windingLossesPerWinding = [];
            this.outputsData.leakageInductancePerWinding = [0];
            for (let windingIndex = 0; windingIndex < this.masStore.mas.magnetic.coil.functionalDescription.length; windingIndex++) {
                const proximityLosses = outputs[this.operatingPointIndex].windingLosses.windingLossesPerWinding[windingIndex].proximityEffectLosses.lossesPerHarmonic.reduce((a, c) => {return a + c}, 0);
                this.outputsData.proximityLossesPerWinding.push(proximityLosses);
                const skinLosses = outputs[this.operatingPointIndex].windingLosses.windingLossesPerWinding[windingIndex].skinEffectLosses.lossesPerHarmonic.reduce((a, c) => {return a + c}, 0);
                const ohmicLosses = outputs[this.operatingPointIndex].windingLosses.windingLossesPerWinding[windingIndex].ohmicLosses.losses;
                this.outputsData.proximityLosses += proximityLosses;
                this.outputsData.ohmicLosses += ohmicLosses;
                this.outputsData.skinLosses += skinLosses;
                this.outputsData.acLosses += skinLosses + proximityLosses;
                this.outputsData.ohmicLossesPerWinding.push(ohmicLosses);
                this.outputsData.skinLossesPerWinding.push(skinLosses);
                this.outputsData.windingLossesPerWinding.push(proximityLosses + skinLosses + ohmicLosses);
                this.outputsData.dcResistancePerWinding.push(outputs[this.operatingPointIndex].windingLosses.dcResistancePerWinding[windingIndex]);
            }

            // An output without inductance or core losses (an engine that computed none for the point) has no
            // leakage inductance and no total to show.
            if (outputs[this.operatingPointIndex].inductance == null) {
                this.outputsData.leakageInductancePerWinding = null;
            }
            else if (outputs[this.operatingPointIndex].inductance.leakageInductance?.leakageInductancePerWinding) {
                const perWinding = outputs[this.operatingPointIndex].inductance.leakageInductance.leakageInductancePerWinding;
                const numberWindings = this.masStore.mas.magnetic.coil.functionalDescription.length;
                // The engine emits a winding-indexed array (N entries, 0 at the primary slot);
                // outputs saved by older versions carry a legacy secondaries-only (N-1) shape.
                const windingIndexed = perWinding.length === numberWindings;
                for (let windingIndex = 1; windingIndex < numberWindings; windingIndex++) {
                    const entry = perWinding[windingIndexed ? windingIndex : windingIndex - 1];
                    if (entry != null) {
                        this.outputsData.leakageInductancePerWinding.push(entry.nominal);
                    }
                }
            }
            for (let windingIndex = 0; windingIndex < this.masStore.mas.magnetic.coil.functionalDescription.length; windingIndex++) {
                this.outputsData.effectiveResistancePerWinding.push(this.outputsData.windingLossesPerWinding[windingIndex] / Math.pow(this.masStore.mas.inputs.operatingPoints[this.operatingPointIndex].excitationsPerWinding[windingIndex].current.processed.rms, 2));
            }
            // this.outputsData.proximityLossesPerWinding = outputs[this.operatingPointIndex].windingLosses.windingLossesPerWinding[];
            this.outputsData.windingLosses = outputs[this.operatingPointIndex].windingLosses.windingLosses;
            this.outputsData.totalLosses = outputs[this.operatingPointIndex].coreLosses == null ? null
                : outputs[this.operatingPointIndex].windingLosses.windingLosses + outputs[this.operatingPointIndex].coreLosses.coreLosses;
        },
        simulate() {
            
            if (this.masStore.mas.magnetic.coil['turnsDescription'] == null) {
                // turnsDescription not available yet, stop loading state
                this.loading = false;
                this.dataUptoDate = false;
                return;
            }
            
            if (this.simulationNeed != null) {
                // A design started empty on the bench has no operating point yet (ABT #3511), or a semi-shielded drum
                // has no complete shell material (ABT #3680): MKF has nothing to compute with. The bench's results strip
                // and the core panel say what to give.
                useSimulationFindingsStore().clear(this.masStore.$id);
                this.setSimulationError('');
                this.loading = false;
                this.dataUptoDate = false;
                return;
            }

            if (this.refusedCoreMaterial != null) {
                // MKF refuses this copy of the core material; computing with it only repeats that
                // refusal. The panel says it must be updated; a new material simulates again.
                useSimulationFindingsStore().clear(this.masStore.$id);
                this.setSimulationError('');
                this.loading = false;
                this.dataUptoDate = false;
                return;
            }

            if (this.masStore.mas.magnetic.coil['turnsDescription'] != null) {

                // Check if there are pending simulation models from the state store
                const pendingModels = this.$stateStore.pendingSimulationModels;
                
                // Use pending models if available, otherwise fall back to store values
                const magneticFieldStrength = pendingModels?.magneticFieldStrengthModel || this.modelSettingsStore.magneticFieldStrengthModel;
                const magneticFieldStrengthFringingEffect = pendingModels?.magneticFieldStrengthFringingEffectModel || this.modelSettingsStore.magneticFieldStrengthFringingEffectModel;
                // The field-strength models are loaded from the engine asynchronously on first open; until
                // they are, there is nothing to simulate with (MKF throws on a null model name). Their load
                // resimulates, which runs this again.
                if (!magneticFieldStrength || !magneticFieldStrengthFringingEffect) {
                    this.loading = false;
                    this.dataUptoDate = false;
                    return;
                }
                
                const modelsData = {
                    coreLosses: this.$userStore.selectedModels['coreLosses'] || Defaults.coreLossesModelDefault,
                    coreTemperature: this.$userStore.selectedModels['coreTemperature'] || Defaults.coreTemperatureModelDefault,
                    gapReluctance: this.$userStore.selectedModels['gapReluctance'] || Defaults.reluctanceModelDefault,
                    windingSkinEffectLosses: pendingModels?.windingSkinEffectLossesModel || this.modelSettingsStore.windingSkinEffectLossesModel,
                    windingProximityEffectLosses: pendingModels?.windingProximityEffectLossesModel || this.modelSettingsStore.windingProximityEffectLossesModel,
                    magneticFieldStrength: magneticFieldStrength,
                    magneticFieldStrengthFringingEffect: magneticFieldStrengthFringingEffect
                };
                
                // Clear pending models after using them
                if (pendingModels) {
                    this.$stateStore.pendingSimulationModels = null;
                }


                const inputsString = JSON.stringify(this.masStore.mas.inputs);
                const magneticsString = JSON.stringify(this.masStore.mas.magnetic);
                const modelsString = JSON.stringify(modelsData);


                // The simulate path eventually reaches LeakageInductance, which
                // requires BOTH turns AND layers descriptions to be populated.
                // Without the layers gate, CoilInfo throws [COIL_NOT_PROCESSED]
                // for coils that have turns but not layers (e.g. between wire
                // assignment and full Coil::process()).
                const coil = this.masStore.mas.magnetic.coil;
                // The core's processed description is cleared while the core is being
                // (re)processed; MKF reads the effective area from it, and simulating
                // without it divides the flux by 0 ("Waveform data contains NaN"). The
                // coreProcessed event simulates again once it is back.
                const coreReady = this.masStore.mas.magnetic.core?.processedDescription?.effectiveParameters != null;
                const coilReady = coreReady && coil.turnsDescription != null && coil.layersDescription != null;
                const asked = JSON.stringify([inputsString, magneticsString, modelsString, currentEngineSettings()]);
                if (coilReady && asked === this.simulationRunning) {
                    // The same simulation is on its way: its answer is this one's (ABT #4339).
                    return;
                }
                if (coilReady && (inputsString != this.lastSimulatedInputs || magneticsString != this.lastSimulatedMagnetics || modelsString != this.lastSimulatedModels)) {

                    // The findings shown were for the design before this change.
                    useSimulationFindingsStore().clear(this.masStore.$id);
                    useSimulationFindingsStore().simulationStarted(this.masStore.$id);
                    const simulatedDesign = designSignature(this.masStore.mas);
                    const request = ++this.simulationRequest;
                    this.simulationRunning = asked;
                    this.taskQueueStore.simulate(this.masStore.mas, modelsData).finally(() => {
                        if (request === this.simulationRequest) this.simulationRunning = null;
                    }).then((mas) => {

                        this.lastSimulatedInputs = inputsString;
                        this.lastSimulatedMagnetics = magneticsString;
                        this.lastSimulatedModels = modelsString;

                        this.updateFields(mas.outputs);
                        this.masStore.mas.outputs = deepCopy(mas.outputs);
                        useSimulationFindingsStore().simulationEnded(this.masStore.$id, simulatedDesign);
                        this.updateCurrentDensities(request);
                        this.loading = false;
                        this.dataUptoDate = true;
                        this.setSimulationError('');
                        // MKF's verdict on these outputs, per operating point (ABT #1855). Asked
                        // for this simulation only: a later one replaces it, a failed one drops it.
                        const findingsStore = useSimulationFindingsStore();
                        this.taskQueueStore.analyzeResults(mas).then((findings) => {
                            if (inputsString == this.lastSimulatedInputs && magneticsString == this.lastSimulatedMagnetics) {
                                findingsStore.set(this.masStore.$id, findings);
                            }
                        })
                        .catch((error) => {
                            findingsStore.clear(this.masStore.$id);
                            this.setSimulationError(`The engine could not check the simulated results for problems: ${error?.message || String(error)}`);
                        });
                    })
                    .catch(error => {
                        // A later simulation answers for the design. An engine restart rejects the queued one before the
                        // one that ran, so this one would overwrite its reason, or drop its outputs (ABT #4322).
                        if (request !== this.simulationRequest) {
                            useSimulationFindingsStore().simulationEnded(this.masStore.$id, null);
                            return;
                        }
                        const currentSignRefusal = currentSignRefusalOf(error);
                        // A current was refused that the design no longer has: the user inverted it, or edited it, while
                        // this ran (ABT #3527). Offering to invert it would be about the old one, and no later simulation
                        // is on its way, so it is asked for here: one that starts during the inversion hides the offer,
                        // and then nobody hears that it is done.
                        if (currentSignRefusal != null && designSignature(this.masStore.mas) !== simulatedDesign) {
                            useSimulationFindingsStore().simulationEnded(this.masStore.$id, null);
                            // Asked of every panel, as the offer's own `inverted` does: the others were refused too.
                            this.$stateStore.resimulate();
                            return;
                        }
                        // Show the real MKF error in the panel — a console-only
                        // error made simulation failures look like a silent hang.
                        // A simulation the runtime stopped is not one MKF refused (ABT #4322): said as what it is.
                        const stopped = engineAbortMessage(error, 'The simulation');
                        const reason = stopped ?? (error?.message || String(error));
                        this.setSimulationError(reason, currentSignRefusal);
                        useSimulationFindingsStore().simulationRefused(this.masStore.$id, simulatedDesign, reason, stopped != null);
                        this.dataUptoDate = false;
                        // The stored outputs were computed for an earlier state of this
                        // design (a loaded file's, or the last edit's). Kept, they read as
                        // the answer for what is on screen: user report #185 kept 147 W of
                        // core loss computed for another coil. Drop them; the panel shows
                        // the error instead.
                        this.masStore.mas.outputs = [];
                        // ... and the panel's own copy of them (ABT #2277: after a core change the
                        // panel went on showing the previous core's losses next to the error).
                        this.outputsData = {};
                        this.currentDensityPerWinding = [];
                        useSimulationFindingsStore().clear(this.masStore.$id);
                        useSimulationFindingsStore().simulationEnded(this.masStore.$id, null);
                        console.error('[CoilInfo] Simulation error:', error);
                        this.loading = false;
                    });
                }
                else if (!coilReady) {
                    // Core or coil still being processed: the shown values are not
                    // for this design yet. The coreProcessed / wound event that ends
                    // the processing simulates again.
                    useSimulationFindingsStore().clear(this.masStore.$id);
                    this.dataUptoDate = false;
                    this.loading = false;
                }
                else {
                    // Inputs match the last successful simulation — the shown
                    // values are valid, so any lingering error is stale.
                    this.setSimulationError('');
                    this.dataUptoDate = true;
                    this.loading = false;
                }
            
            }
        },
        windingIndexChanged(windingIndex) {
            this.selectedWindingIndex = windingIndex;
        },
    }
}
</script>

<template>
    <h5 v-if="masStore.mas.magnetic.core['functionalDescription']['material'] == null" class="text-danger my-2">Select core material</h5>

    <div v-else class="coilinfo-panel">
        <div class="coilinfo-header">
            <div class="coilinfo-header-left">
                <i class="pi pi-bolt"></i>
                <span>Coil Info</span>
            </div>
            <div v-if="!dataUptoDate && !loading && hasCalculableData" class="coilinfo-outdated-badge">Outdated</div>
        </div>

        <div class="coilinfo-body">
            <RefusedCoreMaterialStatement
                v-if="refusedCoreMaterial != null"
                :refusal="refusedCoreMaterial"
                :dataCy="dataTestLabel + '-CoilInfo-RefusedCoreMaterial'"
            />
            <!-- Shown here as well as in the Engine log (Alf, 2026-11-05, ABT #2277). First sentence
                 inline, all of it on hover. -->
            <CurrentSignOffer
                v-if="currentSignRefusal != null && !loading"
                :dataTestLabel="dataTestLabel + '-CoilInfo'"
                :refusal="currentSignRefusal"
                :calculation="CurrentSignCalculation.simulation"
                :masStore="masStore"
                :taskQueueStore="taskQueueStore"
                @inverted="$stateStore.resimulate()"
                @outdated="$stateStore.resimulate()"
            />
            <h6
                v-else-if="simulationError && currentSignRefusal == null"
                :data-cy="dataTestLabel + '-CoilInfo-SimulationError'"
                v-tooltip="simulationErrorFull"
                :aria-label="simulationErrorFull"
                class="text-danger my-2"
            >{{ simulationErrorShort }}</h6>
            <img
                :data-cy="dataTestLabel + '-BasicCoilInfo-loading'"
                v-if="loading"
                class="mx-auto d-block col-12"
                alt="loading"
                style="width: 60%; height: auto;"
                :src="$settingsStore.loadingGif"
            />

            <template v-else-if="advancedMode">
                <div class="coilinfo-grid" :class="{ 'coilinfo-dimmed': !dataUptoDate }">
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.windingLosses"
                            v-if="outputsData.windingLosses != null"
                            class="text-left"
                            :name="'P'"
                            :fullName="'Winding losses'"
                            :subscriptName="'winding'"
                            :unit="'W'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-WindingLosses'"
                            :numberDecimals="2"
                            :value="outputsData.windingLosses"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="totalLossesWarning ?? tooltipsMagneticBuilder.totalLosses"
                            v-if="shownTotalLosses != null"
                            class="text-left"
                            :name="'P'"
                            :fullName="'Total losses'"
                            :subscriptName="'total'"
                            :unit="'W'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-TotalLosses'"
                            :numberDecimals="2"
                            :value="shownTotalLosses"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="totalLossesWarning != null ? $styleStore.magneticBuilder.inputLabelDangerBgColor : $styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.ohmicLosses"
                            v-if="outputsData.ohmicLosses != null"
                            class="text-left"
                            :name="'P'"
                            :fullName="'DC losses'"
                            :subscriptName="'DC'"
                            :unit="'W'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-OhmicLosses'"
                            :numberDecimals="2"
                            :value="outputsData.ohmicLosses"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.acLosses"
                            v-if="outputsData.acLosses != null"
                            class="text-left"
                            :name="'P'"
                            :fullName="'AC losses'"
                            :subscriptName="'AC'"
                            :unit="'W'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-AcLosses'"
                            :numberDecimals="2"
                            :value="outputsData.acLosses"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div v-if="fillingFactors != null" class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.areaFillingFactor"
                            class="text-left"
                            :name="'Fill. F'"
                            :fullName="'Window filled, by area'"
                            :subscriptName="'area'"
                            :unit="'%'"
                            :power="1"
                            :visualScale="100"
                            :dataTestLabel="dataTestLabel + '-FillingFactor'"
                            :numberDecimals="2"
                            :value="fillingFactors.areaFillingFactor"
                            :valueText="overfilledText('areaFillingFactor')"
                            :useTitleCase="false"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="fillingFactors.areaFillingFactor < 0.8? $styleStore.magneticBuilder.inputTextColor : $styleStore.magneticBuilder.inputLabelDangerBgColor"
                        />
                    </div>
                    <div v-if="fillingFactors != null && sectionsOrientation == 'contiguous'" class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.contiguousFillingFactor"
                            class="text-left"
                            :name="'Fill. F'"
                            :fullName="`Window filled, by ${contiguousLabel}`"
                            :subscriptName="contiguousLabel"
                            :unit="'%'"
                            :power="1"
                            :visualScale="100"
                            :dataTestLabel="dataTestLabel + '-FillingFactor'"
                            :numberDecimals="2"
                            :value="fillingFactors.contiguousFillingFactor"
                            :valueText="overfilledText('contiguousFillingFactor')"
                            :useTitleCase="false"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="fillingFactors.contiguousFillingFactor < 0.8? $styleStore.magneticBuilder.inputTextColor : $styleStore.magneticBuilder.inputLabelDangerBgColor"
                        />
                    </div>
                    <div v-if="fillingFactors != null && sectionsOrientation == 'overlapping'" class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.overlappingFillingFactor"
                            class="text-left"
                            :name="'Fill. F'"
                            :fullName="`Window filled, by ${overlappingLabel}`"
                            :subscriptName="overlappingLabel"
                            :unit="'%'"
                            :power="1"
                            :visualScale="100"
                            :dataTestLabel="dataTestLabel + '-FillingFactor'"
                            :numberDecimals="2"
                            :value="fillingFactors.overlappingFillingFactor"
                            :valueText="overfilledText('overlappingFillingFactor')"
                            :useTitleCase="false"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="fillingFactors.overlappingFillingFactor < 0.8? $styleStore.magneticBuilder.inputTextColor : $styleStore.magneticBuilder.inputLabelDangerBgColor"
                        />
                    </div>
                </div>

                <label
                    v-if="windingDoesNotFit"
                    :data-cy="dataTestLabel + '-WindingDoesNotFit-warning'"
                    class="coilinfo-nofit-warning"
                    :style="{ color: $styleStore.magneticBuilder.inputLabelDangerBgColor }"
                >
                    {{ windingDoesNotFitMessage }}
                </label>

                <!-- One winding has no selector to say whose numbers follow. -->
                <h6 v-if="numbersInFull && masStore.mas.magnetic.coil.functionalDescription.length === 1" class="coilinfo-winding-name">{{ masStore.mas.magnetic.coil.functionalDescription[0].name }}</h6>
                <div class="coilinfo-winding-bar">
                    <WindingSelector
                        :masStore="masStore"
                        :dataTestLabel="`${dataTestLabel}-WindingSelector`"
                        :coil="masStore.mas.magnetic.coil"
                        :selectedWindingIndex="selectedWindingIndex"
                        @windingIndexChanged="windingIndexChanged"
                    />
                </div>

                <div class="coilinfo-grid" :class="{ 'coilinfo-dimmed': !dataUptoDate }">
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.ohmicLossesPerWinding"
                            v-if="outputsData.ohmicLossesPerWinding != null"
                            class="text-left"
                            :name="'P'"
                            :fullName="'DC losses'"
                            :subscriptName="'DC'"
                            :unit="'W'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-OhmicLossesPerWinding'"
                            :numberDecimals="2"
                            :value="outputsData.ohmicLossesPerWinding[selectedWindingIndex]"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.skinLossesPerWinding"
                            v-if="outputsData.skinLossesPerWinding != null"
                            class="text-left"
                            :name="'P'"
                            :fullName="'Skin effect losses'"
                            :subscriptName="'skin'"
                            :unit="'W'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-SkinLossesPerWinding'"
                            :numberDecimals="2"
                            :value="outputsData.skinLossesPerWinding[selectedWindingIndex]"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.proximityLossesPerWinding"
                            v-if="outputsData.proximityLossesPerWinding != null"
                            class="text-left"
                            :name="'P'"
                            :fullName="'Proximity effect losses'"
                            :subscriptName="'prox.'"
                            :unit="'W'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-ProximityLossesPerWinding'"
                            :numberDecimals="2"
                            :value="outputsData.proximityLossesPerWinding[selectedWindingIndex]"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.windingLossesPerWinding"
                            v-if="outputsData.windingLossesPerWinding != null"
                            class="text-left"
                            :name="'P'"
                            :fullName="'All losses'"
                            :subscriptName="'winding'"
                            :unit="'W'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-WindingLossesPerWinding'"
                            :numberDecimals="2"
                            :value="outputsData.windingLossesPerWinding[selectedWindingIndex]"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.dcResistancePerWinding"
                            v-if="outputsData.dcResistancePerWinding != null"
                            class="text-left"
                            :name="'R'"
                            :fullName="'DC resistance'"
                            :subscriptName="'DC'"
                            :unit="'Ω'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-DcResistancePerWinding'"
                            :numberDecimals="2"
                            :value="outputsData.dcResistancePerWinding[selectedWindingIndex]"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.effectiveResistancePerWinding"
                            v-if="outputsData.effectiveResistancePerWinding != null"
                            class="text-left"
                            :name="'R'"
                            :fullName="'Effective resistance'"
                            :subscriptName="'eff'"
                            :unit="'Ω'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-EffectiveResistancePerWinding'"
                            :numberDecimals="2"
                            :value="outputsData.effectiveResistancePerWinding[selectedWindingIndex]"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.effectiveCurrentDensityPerWinding"
                            v-if="currentDensityPerWinding[selectedWindingIndex] != null"
                            class="text-left"
                            :name="'J'"
                            :fullName="'Effective current density'"
                            :subscriptName="'eff'"
                            :unit="'A/mm²'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-EffectiveCurrentDensityPerWinding'"
                            :numberDecimals="2"
                            :value="currentDensityPerWinding[selectedWindingIndex]"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                    <div v-if="outputsData.leakageInductancePerWinding != null && selectedWindingIndex > 0" class="coilinfo-cell">
                        <DimensionReadOnly
                            v-tooltip="tooltipsMagneticBuilder.leakageInductanceReflectedToPrimary"
                            class="text-left"
                            :name="'L'"
                            :fullName="'Leakage inductance, seen from the primary'"
                            :subscriptName="'lk'"
                            :unit="'H'"
                            :power="1"
                            :dataTestLabel="dataTestLabel + '-LeakageInductancePerWinding'"
                            :numberDecimals="2"
                            :value="outputsData.leakageInductancePerWinding[selectedWindingIndex]"
                            :disableShortenLabels="true"
                            :labelWidthProportionClass="'col-4'"
                            :valueWidthProportionClass="'col-8'"
                            :inputStyleClass="'col-6'"
                            :valueFontSize="$styleStore.magneticBuilder.infoValueFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                        />
                    </div>
                </div>
            </template>

            <template v-else>
                <div class="coilinfo-simple" :class="{ 'coilinfo-dimmed': !dataUptoDate }">
                    <DimensionReadOnly
                        v-tooltip="tooltipsMagneticBuilder.windingLosses"
                        v-if="outputsData.windingLosses != null"
                        class="text-left pl-4 pr-4"
                        :name="'Winding losses'"
                        :fullName="'Winding losses'"
                        :unit="'W'"
                        :power="1"
                        :dataTestLabel="dataTestLabel + '-WindingLosses'"
                        :numberDecimals="2"
                        :value="outputsData.windingLosses"
                        :disableShortenLabels="true"
                        :labelWidthProportionClass="'col-7'"
                        :valueWidthProportionClass="'col-5'"
                        :inputStyleClass="'col-6'"
                        :valueFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                        :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                        :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                        :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                        :textColor="$styleStore.magneticBuilder.inputTextColor"
                    />
                    <!-- Where the winding losses come from (ABT #203): the per-winding
                         breakdown lives in Advanced mode, so say what the total is made of here. -->
                    <div
                        v-if="outputsData.windingLosses != null && outputsData.ohmicLosses != null"
                        class="coilinfo-loss-breakdown text-left pl-4 pr-4"
                        :style="[$styleStore.magneticBuilder.inputTextColor, $styleStore.magneticBuilder.infoLabelFontSize]"
                        :data-cy="dataTestLabel + '-WindingLossesBreakdown'"
                    >
                        <span>DC {{ powerLabel(outputsData.ohmicLosses) }}</span>
                        <span>· skin {{ powerLabel(outputsData.skinLosses) }}</span>
                        <span>· proximity {{ powerLabel(outputsData.proximityLosses) }}</span>
                        <span class="coilinfo-loss-breakdown-hint">Per winding: Settings → Advanced mode</span>
                    </div>
                    <DimensionReadOnly
                        v-tooltip="totalLossesWarning ?? tooltipsMagneticBuilder.totalLosses"
                        v-if="shownTotalLosses != null"
                        class="text-left pl-4 pr-4"
                        :name="'Total losses'"
                        :fullName="'Total losses'"
                        :unit="'W'"
                        :power="1"
                        :dataTestLabel="dataTestLabel + '-TotalLosses'"
                        :numberDecimals="2"
                        :value="shownTotalLosses"
                        :disableShortenLabels="true"
                        :labelWidthProportionClass="'col-7'"
                        :valueWidthProportionClass="'col-5'"
                        :inputStyleClass="'col-6'"
                        :valueFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                        :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                        :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                        :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                        :textColor="totalLossesWarning != null ? $styleStore.magneticBuilder.inputLabelDangerBgColor : $styleStore.magneticBuilder.inputTextColor"
                    />
                    <div
                        v-if="masStore.mas.magnetic.coil.functionalDescription.length > 2 && !masStore.hasMirroredWindings"
                        class="coilinfo-winding-bar"
                    >
                        <WindingSelector
                            :dataTestLabel="`${dataTestLabel}-WindingSelector`"
                            :masStore="masStore"
                            :coil="masStore.mas.magnetic.coil"
                            :selectedWindingIndex="selectedWindingIndex"
                            @windingIndexChanged="windingIndexChanged"
                        />
                    </div>
                    <DimensionReadOnly
                        v-tooltip="tooltipsMagneticBuilder.leakageInductanceReflectedToPrimary"
                        v-if="outputsData.leakageInductancePerWinding != null && masStore.mas.magnetic.coil.functionalDescription.length > 1"
                        class="text-left pl-4 pr-4"
                        :name="'Leakage Inductance'"
                        :fullName="'Leakage inductance, seen from the primary'"
                        :unit="'H'"
                        :power="1"
                        :dataTestLabel="dataTestLabel + '-LeakageInductancePerWinding'"
                        :numberDecimals="2"
                        :value="outputsData.leakageInductancePerWinding[selectedWindingIndex == 0? 1 : selectedWindingIndex]"
                        :disableShortenLabels="true"
                        :labelWidthProportionClass="'col-7'"
                        :valueWidthProportionClass="'col-5'"
                        :inputStyleClass="'col-6'"
                        :valueFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                        :labelFontSize="$styleStore.magneticBuilder.infoLabelFontSize"
                        :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                        :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                        :textColor="$styleStore.magneticBuilder.inputTextColor"
                    />
                </div>
            </template>
        </div>
    </div>
</template>

<style scoped>

.coilinfo-panel {
    background: linear-gradient(145deg, color-mix(in srgb, var(--p-gray-600) 6%, transparent) 0%, color-mix(in srgb, var(--p-gray-600) 2%, transparent) 100%);
    border: 1px solid color-mix(in srgb, var(--p-gray-600) 20%, transparent);
    border-radius: 14px;
    padding: 0;
    margin: 0.05rem 0 0.5rem 0;
    box-shadow: 0 4px 20px rgba(var(--p-black-rgb), 0.12), inset 0 1px 0 rgba(var(--p-white-rgb), 0.04);
    overflow: hidden;
}

.coilinfo-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem 1rem;
    background: color-mix(in srgb, var(--p-gray-600) 10%, transparent);
    border-bottom: 1px solid color-mix(in srgb, var(--p-gray-600) 15%, transparent);
    font-weight: 600;
    font-size: 0.92rem;
    color: var(--p-primary);
    letter-spacing: 0.02em;
}

.coilinfo-header-left {
    display: flex;
    align-items: center;
    gap: 0.6rem;
}

.coilinfo-header-left i {
    font-size: 1rem;
    filter: drop-shadow(0 0 3px rgba(var(--p-black-rgb), 0.12));
}

.coilinfo-outdated-badge {
    font-size: 0.7rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    background: rgba(var(--p-warning-rgb), 0.2);
    color: var(--p-warning);
    border: 1px solid rgba(var(--p-warning-rgb), 0.35);
}

.coilinfo-body {
    padding: 0.2rem 0.4rem;
}

.coilinfo-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 0.5rem;
}

@media (max-width: 576px) {
    .coilinfo-grid {
        grid-template-columns: 1fr;
    }
}

.coilinfo-cell {
    background: transparent;
    border: 0;
    border-radius: 10px;
    padding: 0.05rem 0.4rem;
    margin: 0;
    transition: opacity 0.3s ease;
    line-height: 1.25;
    font-size: 0.9rem;
}

.coilinfo-cell :deep(.row),
.coilinfo-cell :deep(.grid),
.coilinfo-cell :deep(.dim-ro-row),
.coilinfo-cell :deep(.dim-ro-value-row),
.coilinfo-cell :deep(.dim-ro-container) {
    margin: 0 !important;
    padding: 0 !important;
    --p-gutter-x: 0;
    --p-gutter-y: 0;
    min-height: 0 !important;
    line-height: 1.25 !important;
}
.coilinfo-cell :deep(.row > *),
.coilinfo-cell :deep(.grid > *),
.coilinfo-cell :deep(.dim-ro-row > *) {
    margin: 0 !important;
    padding: 0 !important;
    min-height: 0 !important;
    line-height: 1.25 !important;
}
.coilinfo-cell :deep(.form-label),
.coilinfo-cell :deep(label),
.coilinfo-cell :deep(.dim-ro-label) {
    padding: 0 0 0 0.35rem !important;
    margin: 0 !important;
    line-height: 1.25 !important;
    text-align: start !important;
}
.coilinfo-cell :deep(.p-inputnumber),
.coilinfo-cell :deep(.p-inputnumber > input),
.coilinfo-cell :deep(.p-select),
.coilinfo-cell :deep(.p-inputtext),
.coilinfo-cell :deep(.dim-ro-input),
.coilinfo-cell :deep(.dim-ro-value),
.coilinfo-cell :deep(.dim-ro-unit) {
    padding: 0 !important;
    margin: 0 !important;
    min-height: 0 !important;
    height: auto !important;
    line-height: 1.25 !important;
}

.coilinfo-nofit-warning {
    display: block;
    grid-column: 1 / -1;
    width: 100%;
    text-align: center;
    font-weight: 600;
    font-size: 0.85rem;
    padding: 0.2rem 0.4rem;
}
.coilinfo-winding-bar {
    margin: 0.5rem 0;
}

.coilinfo-simple {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
}

.coilinfo-loss-breakdown {
    display: flex;
    flex-wrap: wrap;
    column-gap: 0.4rem;
    opacity: 0.85;
}
.coilinfo-loss-breakdown-hint {
    flex-basis: 100%;
    font-size: 0.9em;
    opacity: 0.75;
}

.coilinfo-dimmed {
    opacity: 0.35;
    transition: opacity 0.3s ease;
}

.coilinfo-winding-name {
    margin: 0.75rem 0 0;
    padding-bottom: 0.2rem;
    font-size: 0.875rem;
    font-weight: 600;
    text-align: start;
    color: var(--p-gray-400);
}
</style>