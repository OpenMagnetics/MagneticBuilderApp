<script setup>
import ElementFromList from '/WebSharedComponents/DataInput/ElementFromList.vue'
import Dimension from '/WebSharedComponents/DataInput/Dimension.vue'
import BasicWireSubmenu from './BasicWireSubmenu.vue'
import WireInfo from './WireInfo.vue'
import WireTableModal, { buildWireRow } from './WireTableModal.vue'
import { unitSystem } from '/WebSharedComponents/assets/js/units.js'
import BasicTurnsSelector from './BasicTurnsSelector.vue'
import BasicLabelPinSelector from './BasicLabelPinSelector.vue'
import Wire2DVisualizer from '/WebSharedComponents/Common/Wire2DVisualizer.vue'
import CurrentSignOffer from '/WebSharedComponents/Common/CurrentSignOffer.vue'
import WindingSelector from '../Common/WindingSelector.vue'
import { deepCopy } from '/WebSharedComponents/assets/js/utils.js'
import { useHistoryStore } from '../../../stores/history'
import { tooltipsMagneticBuilder } from '/WebSharedComponents/assets/js/texts.js'
import { useTaskQueueStore } from '../../../stores/taskQueue'
import { mergeAdvisedWindings, WINDINGS_CHANGED_WHILE_ADVISING } from './advisedWindings.js'
</script>

<script>
// Warnings and errors go to the host's log when it has one (notices.js).
import { reportNotice, noticesShownInline } from '/WebSharedComponents/assets/js/notices.js'
import { describeFailure } from '/WebSharedComponents/assets/js/noticeText.js'
import { InsulationWireCoatingType } from '/WebSharedComponents/assets/ts/MAS.ts'
import { currentSignRefusalOf, CurrentSignCalculation } from '/WebSharedComponents/assets/js/currentSignRefusal.js'

// Whether a newly built wire is the one the winding already has (no rewind needed).
function isSameWire(currentWire, newWire) {
    return currentWire && typeof currentWire === 'object' && newWire && typeof newWire === 'object' &&
        currentWire.standardName === newWire.standardName &&
        currentWire.type === newWire.type &&
        currentWire.numberConductors === newWire.numberConductors;
}

export default {
    // A <script setup> component is closed to its parent: what the bench's next step asks for is opened here (ABT #3920).
    expose: ['adviseAllWiresRequested'],
    props: {
        /**
         * The panel's own info card. A layout that gives the results a cell of
         * their own (the bands layout) turns this off and mounts the info
         * component itself — same component, different place (ABT #1121).
         */
        showInfoPanel: {
            type: Boolean,
            default: true,
        },
        dataTestLabel: {
            type: String,
            default: '',
        },
        windingIndex: {
            type: Number,
            default: 0,
        },
        masStore: {
            type: Object,
            required: true,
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
        enableAdvise: {
            type: Boolean,
            default: true,
        },
        readOnly: {
            type: Boolean,
            default: false,
        },
        operatingPointIndex: {
            type: Number,
            default: 0,
        },
        useVisualizers: {
            type: Boolean,
            default: true,
        },
        imageUpToDate: {
            type: Boolean,
            default: true,
        },
        forceUpdateVisualizer: {
            type: Number,
            default: 0,
        },
    },
    data() {
        const taskQueueStore = useTaskQueueStore();
        const historyStore = useHistoryStore();
        const loading = false; 
        const forceUpdate = 0; 
        const wireTypes = {};
        const wireConductingDiameters = [];
        const wireHeights = [];
        const wireWidths = [];
        const wireCoatings = []; 
        const wireTableVisible = false;
        const wireTableLoading = false;
        const wireSummaryRows = null;
        const errorMessage = ""; 
        const localData = {
            type: null,
            standard: "IEC 60317",
            roundConductingDiameter: null,
            litzStrandConductingDiameter: null,
            coating: null,
            numberConductors: 13,
            // Given by the wire: the design's, or the one of this type equivalent to it (wireTypeUpdated).
            rectangularConductingHeight: null,
            rectangularConductingWidth: null,
            foilConductingHeight: null,
            foilConductingWidth: null,
        };
        if (typeof(this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire) == 'string' && this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire != "" && this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire != "Dummy") {
            taskQueueStore.processWire(this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex]);
        }

        const blockingRebounds = false;
        const wireHash = "";
        const subscriptions = [];

        return {
            panelUnmounted: false,
            taskQueueStore,
            blockingRebounds,
            wireHash,
            historyStore,
            localData,
            wireTypes,
            wireConductingDiameters,
            // How a size of the other unit system is written: "23 AWG (0.574 mm)" among millimetres.
            wireDiameterLabels: {},
            // Why the last edit was not made, or what it still needs; the design keeps its wire meanwhile.
            editRefusal: null,
            wireHeights,
            wireWidths,
            wireCoatings,
            wireTableVisible,
            wireTableLoading,
            wireSummaryRows,
            forceUpdate,
            loading,
            errorMessage,
            // Set when the engine refused a current for its sign: the panel offers to invert it (ABT #3527).
            currentSignRefusal: null,
            // Whether that refusal answered Advise all.
            refusedAdvisingAll: false,
            subscriptions,
        }
    },
    computed: {
        activeUnitSystem() {
            return unitSystem();
        },
        /**
         * The wire standard is not a user field any more (ABT #1110): it follows
         * the profile unit system — IEC 60317 (mm sizes) under SI, NEMA MW 1000 C
         * (AWG) under imperial — for the size list and for the advisers.
         */
        preferredWireStandard() {
            return this.activeUnitSystem === 'imperial' ? 'NEMA MW 1000 C' : 'IEC 60317';
        },
        isCurrentWireIncomplete() {
            // Returns true when the wire of the currently visible winding is
            // missing or incomplete — used to highlight the "Advise" button.
            const winding = this.masStore?.mas?.magnetic?.coil?.functionalDescription?.[this.windingIndex];
            if (winding == null) return true;
            const wire = winding.wire;
            if (wire == null) return true;
            if (typeof wire === 'string') return wire === '' || wire === 'Dummy';
            if (typeof wire === 'object') {
                // A wire given by its dimensions has no catalogue name, and is complete.
                if (wire.type == null || wire.name === 'Dummy') return true;
            }
            return false;
        },
        anyWireIncomplete() {
            // True if ANY winding's wire is incomplete (drives the "Advise all" button).
            const windings = this.masStore?.mas?.magnetic?.coil?.functionalDescription;
            if (!Array.isArray(windings) || windings.length === 0) return true;
            for (let i = 0; i < windings.length; i++) {
                const wire = windings[i]?.wire;
                if (wire == null) return true;
                if (typeof wire === 'string') {
                    if (wire === '' || wire === 'Dummy') return true;
                } else if (typeof wire === 'object') {
                    if (wire.type == null || wire.name === 'Dummy') return true;
                }
            }
            return false;
        },
    },
    watch: {
        errorMessage(message) {
            reportNotice('ERROR', 'Wire', message);
        },
        loading(value) {
            this.taskQueueStore.wireAdviseBusy = value;
        },
        activeUnitSystem() {
            this.localData.standard = this.preferredWireStandard;
            this.getWireDiameters();
        },
        // 'masStore.mas.magnetic.coil.functionalDescription': {
        //     handler(newValue, oldValue) {
        //         const newWireHash = JSON.stringify(newValue[this.windingIndex].wire);
        //         if (!this.blockingRebounds && newWireHash != this.wireHash) {
        //             this.assignLocalData(newValue[this.windingIndex].wire)
        //             this.blockingRebounds = true;
        //             this.wireHash = newWireHash;
        //             setTimeout(() => this.blockingRebounds = false, 10);
        //         }
        //     },
        //   deep: true
        // },
    },
    mounted () {

        this.subscriptions.push(this.taskQueueStore.$onAction(({name, args, after}) => {
            after(() => {
                if (name == "wireProcessed") {
                    if (args[0]) {
                        if (!this.taskQueueStore.windingIndexChangeBlock) {
                            this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire = args[1];
                            this.assignLocalData(args[1]);
                        }
                    }
                    else {
                        console.error(args[1])
                    }
                }
                // A wire built for another winding (this panel was switched to while it was being
                // built) is never written here: assignWire commits it to its own winding.
                if (name == "newWireCreated" && args[2] === this.windingIndex) {
                    if (args[0]) {
                        if (!this.$stateStore.loadingDesign && !this.taskQueueStore.windingIndexChangeBlock) {
                            const newWire = args[1];
                            const currentWire = this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire;
                            const wireUnchanged = isSameWire(currentWire, newWire);
                            this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire = newWire;
                            if (!wireUnchanged) {
                                this.cleanCoil();
                                this.$emit("wireUpdated", this.windingIndex);
                            }
                        }
                    }
                    else {
                        console.error(args[1])
                    }
                }
            });
        }))

        if (this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire != null) {
            this.assignLocalData(this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire);
        }
        this.subscriptions.push(this.historyStore.$onAction((action) => {
            if (action.name == "historyPointerUpdated") {
                this.assignLocalData(this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire);
            }
        }));
    },
    beforeUnmount () {
        this.panelUnmounted = true;
        if (this.loading) this.taskQueueStore.wireAdviseBusy = false;
        this.subscriptions.forEach((subscription) => {subscription();})
    },
    methods: {
        inlineNotices() {
            return noticesShownInline();
        },
        cleanCoil() {
            this.masStore.mas.magnetic.coil.turnsDescription = null;
            this.masStore.mas.magnetic.coil.layersDescription = null;
            this.masStore.mas.magnetic.coil.sectionsDescription = null;
        },
        assignLocalData(wire) {
            this.errorMessage = "";
            this.editRefusal = null;
            if (wire && wire != "" && wire.type != null) {

                this.localData["type"] = wire.type;
                this.localData["standard"] = this.preferredWireStandard;


                if (wire.type == "round") {
                    this.localData["roundConductingDiameter"] = wire.standardName;
                    this.localData["numberConductors"] = 1;
                }
                else if (wire.type == "litz") {
                    if (typeof(wire.strand) == 'string') {
                        this.taskQueueStore.getWireByName(wire.strand).then((strandJson) => {
                            if (!this.taskQueueStore.windingIndexChangeBlock) {
                                if (typeof strandJson === 'string' && strandJson.startsWith('Exception')) {
                                    console.error('Failed to resolve strand wire:', wire.strand, strandJson);
                                    return;
                                }
                                const strandObj = typeof strandJson === 'string' ? JSON.parse(strandJson) : strandJson;
                                this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire.strand = strandObj;
                                this.localData["litzStrandConductingDiameter"] = strandObj.standardName;
                                this.getWireDiameters();
                                this.forceUpdate += 1;
                            }
                        });
                    }
                    else {
                        this.localData["litzStrandConductingDiameter"] = wire.strand.standardName;
                    }
                    this.localData["numberConductors"] = wire.numberConductors;
                }
                else if (wire.type == "rectangular") {
                    // Handle both dimension object and simple numeric value
                    const heightValue = wire.conductingHeight?.nominal || wire.conductingHeight;
                    const widthValue = wire.conductingWidth?.nominal || wire.conductingWidth;
                    this.localData["rectangularConductingHeight"] = heightValue;
                    this.localData["rectangularConductingWidth"] = widthValue;
                    this.localData["numberConductors"] = 1;
                }
                else if (wire.type == "foil") {
                    // Handle both dimension object and simple numeric value
                    const heightValue = wire.conductingHeight?.nominal || wire.conductingHeight;
                    const widthValue = wire.conductingWidth?.nominal || wire.conductingWidth;
                    this.localData["foilConductingHeight"] = heightValue;
                    this.localData["foilConductingWidth"] = widthValue;
                    this.localData["numberConductors"] = 1;
                }
                this.taskQueueStore.getWireCoatingLabel(wire).then((coatingLabel) => {
                    this.localData["coating"] = coatingLabel;
                    this.getWireDiameters();
                });
                this.forceUpdate += 1;
            }
            this.getWireTypes();
            this.getWireDiameters();
            this.getWireCoatings();
        },
        /** Builds the wire the fields describe into the design; a wire the engine refuses is said, and the design's comes back. */
        async assignWire() {
            this.editRefusal = null;
            const windingIndex = this.windingIndex;
            try {
                if (await this.needsInsulatedSize()) {
                    await this.askForInsulatedSize();
                    return;
                }
                await this.buildWire();
            }
            catch (error) {
                console.error(error);
                this.editWasRefused(error, windingIndex);
            }
        },
        editWasRefused(error, windingIndex) {
            if (this.panelUnmounted || this.windingIndex !== windingIndex) {
                // Nobody is looking at these fields any more: the log keeps it.
                reportNotice('ERROR', 'Wire', `The wire edited for winding ${windingIndex + 1} was not changed: ${error?.message ?? error}`);
                return;
            }
            this.assignLocalData(this.masStore.mas.magnetic.coil.functionalDescription[windingIndex].wire);
            this.editRefusal = `The wire was not changed. ${describeFailure(error?.message ?? String(error)).message}`;
        },
        /**
         * Insulated (TIW and the like) round wire is made in AWG sizes only: a millimetre size has no insulated wire, and
         * the engine cannot build one. The size is then asked for again, from the sizes there are.
         */
        async needsInsulatedSize() {
            if (!await this.isCoatingInsulated()) return false;
            const awgSizes = await this.taskQueueStore.getUniqueWireDiameters('NEMA MW 1000 C');
            return !awgSizes.includes(this.localData.roundConductingDiameter);
        },
        /** Whether the fields describe a round wire with an insulated coating. */
        async isCoatingInsulated() {
            if (this.localData.type !== 'round' || this.localData.coating == null) return false;
            return (await this.taskQueueStore.getCoatingByLabel(this.localData.coating)).type === InsulationWireCoatingType.Insulated;
        },
        async askForInsulatedSize() {
            this.localData.roundConductingDiameter = null;
            await this.getWireDiameters();
            this.editRefusal = 'Insulated wire comes in AWG sizes only. Choose its conducting diameter; the design keeps its wire until then.';
        },
        async buildWire() {
            this.errorMessage = "";
            const windingIndex = this.windingIndex;
            const designWire = this.masStore.mas.magnetic.coil.functionalDescription[windingIndex].wire;
            const designWireBefore = JSON.stringify(designWire);
            const wire = await this.taskQueueStore.createNewWire(this.localData, designWire, windingIndex);
            if (wire !== designWire) {
                this.commitWireIfPanelMissesIt(wire, windingIndex, false);
            }
            else if (JSON.stringify(wire) !== designWireBefore) {
                // The design's own wire object, rebuilt in place by createNewWire.
                this.commitWireIfPanelMissesIt(wire, windingIndex, true);
            }
            // Otherwise the design's wire was kept as it was, and createNewWire announced nothing.
            return wire;
        },
        /**
         * The design takes a new wire when its delayed newWireCreated reaches this panel's
         * handler. A switch to another winding unmounts this panel and raises the
         * winding-switch block, so an edit made just before the switch reached nobody: the
         * winding kept its old wire (or none, and Continue stayed blocked), and the coil was
         * not wound again. Reported in #5. When the panel can no longer take it, the wire is
         * committed here to the winding it was built for, with the same consequences as in
         * the handler, and announced again once the block lifts so the coil is wound with it.
         */
        commitWireIfPanelMissesIt(wire, windingIndex, rebuiltInPlace) {
            // Registered after the build returned and before its newWireCreated, which is
            // scheduled task_standard_response_delay later. Detached: it outlives this panel.
            const stop = this.taskQueueStore.$onAction(({name, args, after}) => {
                if (name != "newWireCreated" || args[1] !== wire || args[2] !== windingIndex) {
                    return;
                }
                stop();
                after(() => {
                    // A design being loaded replaces the coil: the edit is dropped, as in the handler.
                    if (!args[0] || this.$stateStore.loadingDesign) {
                        return;
                    }
                    // The panel's own handler committed it.
                    if (!this.panelUnmounted && !this.taskQueueStore.windingIndexChangeBlock) {
                        return;
                    }
                    const winding = this.masStore.mas.magnetic.coil.functionalDescription[windingIndex];
                    if (winding == null) {
                        throw new Error(`The wire edited for winding ${windingIndex + 1} cannot be saved: the design has no winding ${windingIndex + 1} any more`);
                    }
                    if (rebuiltInPlace) {
                        // The winding holds this very object already. As on the panel's path
                        // the coil is not cleared; the listeners that wind it ignored the
                        // announcement (block up, or the winding not on screen).
                        this.taskQueueStore.announceWireAfterWindingSwitch(wire, windingIndex);
                        return;
                    }
                    const wireUnchanged = isSameWire(winding.wire, wire);
                    winding.wire = wire;
                    if (!wireUnchanged) {
                        this.cleanCoil();
                        this.taskQueueStore.announceWireAfterWindingSwitch(wire, windingIndex);
                    }
                });
            }, true);
        },
        getWireTypes() {
            this.taskQueueStore.getAvailableWires().then((wireTypes) => {
                this.wireTypes = wireTypes;
            });
        },
        /** The sizes to choose from: those of the user's unit system, or of the insulated wires when the coating is insulated. */
        async getWireDiameters() {
            this.localData.standard = this.preferredWireStandard;
            // A list asked for later, with another coating or type, replaces this one.
            const request = this.diametersRequest = (this.diametersRequest ?? 0) + 1;
            const standard = await this.isCoatingInsulated() ? 'NEMA MW 1000 C' : this.preferredWireStandard;
            const wireConductingDiameters = await this.taskQueueStore.getUniqueWireDiameters(standard);
            // A design may carry a wire of the other standard (loaded, or picked from the table): keep its size
            // selectable at the top so the dropdown never shows a value that is not in its list.
            const current = this.localData.type === 'litz' ? this.localData.litzStrandConductingDiameter : this.localData.roundConductingDiameter;
            const missing = current != null && current !== '' && !wireConductingDiameters.includes(current);
            const sizes = missing ? [current, ...wireConductingDiameters] : wireConductingDiameters;
            // With metric units an AWG size says its millimetres too. Known before the sizes are offered, so none changes its text.
            const labels = {};
            if (this.preferredWireStandard === 'IEC 60317') {
                const awg = sizes.filter((size) => size.endsWith('AWG') && !(size in this.wireDiameterLabels));
                await Promise.all(awg.map(async (size) => {
                    labels[size] = `${size}, ${Number((await this.taskQueueStore.getConductingDiameterOfSize(size) * 1000).toPrecision(3))} mm`;
                }));
            }
            if (request !== this.diametersRequest) return;
            this.wireDiameterLabels = { ...this.wireDiameterLabels, ...labels };
            this.wireConductingDiameters = sizes;
        },
        getWireCoatings() {
            if (this.localData.type != null) {

                this.taskQueueStore.getCoatingLabelsByType(this.localData.type).then((labels) => {
                    this.wireCoatings = labels;
                    if (this.wireCoatings.length > 0 && !this.wireCoatings.includes(this.localData["coating"])) {
                        this.localData["coating"] = this.wireCoatings[0];
                    }
                });
            }
        },
        async wireCoatingUpdated() {
            // Insulated and enamelled wire come in different sizes.
            this.getWireDiameters();
            await this.assignWire();
        },
        async wireUpdated() {
            await this.assignWire();
        },
        isAnyLitzLoaded() {
            return this.localData["litzStrandConductingDiameter"] != null
        },
        isAnyRoundLoaded() {
            return this.localData["roundConductingDiameter"] != null
        },
        isAnyRectangularLoaded() {
            return this.localData["rectangularConductingWidth"] != null
        },
        isAnyFoilLoaded() {
            return this.localData["foilConductingWidth"] != null
        },
        /** Whether the fields of this type hold a wire's dimensions already (chosen before, or the design's). */
        hasDimensionsOf(type) {
            const loaded = { round: this.isAnyRoundLoaded, litz: this.isAnyLitzLoaded, rectangular: this.isAnyRectangularLoaded, foil: this.isAnyFoilLoaded };
            if (!(type in loaded)) throw new Error(`The wire editor has no fields for a ${type} wire`);
            return loaded[type]();
        },
        /** How tall a foil fits in the section this winding has now, to a tenth of a millimetre. */
        sheetHeightOfWinding() {
            const coil = this.masStore.mas.magnetic.coil;
            const { name } = coil.functionalDescription[this.windingIndex];
            const sections = (coil.sectionsDescription ?? []).filter((section) => section.type === 'conduction'
                && section.partialWindings.some((partial) => partial.winding === name));
            if (sections.length === 0) {
                throw new Error('The foil is cut to the height of its winding, and this winding is not wound yet. Choose a core first.');
            }
            const height = Math.min(...sections.map((section) => section.dimensions[1]));
            return Math.floor(height * 0.95 * 1e4) / 1e4;
        },
        /** The fields a wire of this type is chosen with, from a wire of the engine. */
        takeDimensionsOf(wire) {
            const nominal = (dimension) => dimension?.nominal ?? dimension;
            if (wire.type === 'round') {
                this.localData.roundConductingDiameter = wire.standardName;
            }
            else if (wire.type === 'litz') {
                this.localData.litzStrandConductingDiameter = wire.strand.standardName;
                this.localData.numberConductors = wire.numberConductors;
            }
            else if (wire.type === 'foil') {
                // The engine's foils come in thicknesses; how tall one is cut is for the coil it goes in.
                this.localData.foilConductingHeight = this.sheetHeightOfWinding();
                this.localData.foilConductingWidth = nominal(wire.conductingWidth);
            }
            else {
                this.localData[`${wire.type}ConductingHeight`] = nominal(wire.conductingHeight);
                this.localData[`${wire.type}ConductingWidth`] = nominal(wire.conductingWidth);
            }
            this.forceUpdate += 1;
        },
        /**
         * Another type of wire: with the dimensions already given for it, or else those of the engine's equivalent of the
         * design's wire, and with the coating if this type has it. Without a wire to start from, a rectangular or foil
         * one starts at a size to edit; a round or litz one waits for its size to be chosen.
         */
        async wireTypeUpdated() {
            const newType = this.localData.type;
            const windingIndex = this.windingIndex;
            this.editRefusal = null;
            // The answers of a type left meanwhile are dropped.
            const left = () => this.panelUnmounted || this.windingIndex !== windingIndex || this.localData.type !== newType;
            try {
                const wire = this.masStore.mas.magnetic.coil.functionalDescription[windingIndex].wire;
                const hasWire = wire != null && wire !== '' && wire.type != null;
                let coating = this.localData.coating;
                if (!this.hasDimensionsOf(newType)) {
                    if (hasWire) {
                        const effectiveFrequency = this.masStore.mas.inputs.operatingPoints[0]?.excitationsPerWinding?.[0]?.current?.processed?.effectiveFrequency;
                        if (effectiveFrequency == null) {
                            throw new Error(`The equivalent ${newType} wire depends on the frequency of the current: add an operating point first.`);
                        }
                        const equivalent = await this.taskQueueStore.calculateEquivalentWire(wire, newType, effectiveFrequency);
                        if (left()) return;
                        this.takeDimensionsOf(equivalent);
                        coating = await this.taskQueueStore.getWireCoatingLabel(equivalent);
                    }
                    else if (newType === 'rectangular') {
                        Object.assign(this.localData, { rectangularConductingHeight: 0.001, rectangularConductingWidth: 0.002 });
                    }
                    else if (newType === 'foil') {
                        Object.assign(this.localData, { foilConductingHeight: 0.005, foilConductingWidth: 0.0001 });
                    }
                }
                const labels = await this.taskQueueStore.getCoatingLabelsByType(newType);
                if (left()) return;
                this.wireCoatings = labels;
                this.localData.coating = labels.includes(coating) ? coating : labels[0];
                await this.getWireDiameters();
                if (left()) return;
                if (this.hasDimensionsOf(newType)) await this.assignWire();
            }
            catch (error) {
                console.error(error);
                this.editWasRefused(error, windingIndex);
            }
        },
        adviseWireRequested() {
            this.currentSignRefusal = null;
            this.loading = true;
            setTimeout(() => this.adviseWire(), 100);
        },
        adviseAllWiresRequested() {
            this.currentSignRefusal = null;
            this.loading = true;
            setTimeout(() => this.adviseAllWires(), 100);
        },
        // True when the adviser failed on a current's sign, which the panel answers with the offer (ABT #3527).
        refusedForCurrentSign(error, advisingAll) {
            this.currentSignRefusal = currentSignRefusalOf(error);
            this.refusedAdvisingAll = advisingAll;
            return this.currentSignRefusal != null;
        },
        // The advised windings on the design as it is now (advisedWindings.js), or null, said in the panel, when the
        // answer is about other windings than the design's.
        advisedOnCurrentDesign(asked, advised) {
            const merged = mergeAdvisedWindings(asked, this.masStore.mas.magnetic.coil.functionalDescription, advised);
            if (merged == null) {
                this.errorMessage = WINDINGS_CHANGED_WHILE_ADVISING;
                setTimeout(() => {this.errorMessage = ""}, 10000);
                this.loading = false;
            }
            return merged;
        },
        adviseAllWires() {
            if (this.masStore.mas.inputs.operatingPoints.length > 0) {

                // this.taskQueueStore.checkAndFixMas(this.masStore.mas).then(() => {
                // });

                const asked = deepCopy(this.masStore.mas.magnetic.coil.functionalDescription);
                this.taskQueueStore.adviseAllWires(this.masStore.mas)
                .then(async (coil) => {
                    // An answer that lands while the windings are being switched waits for it, instead of being dropped (ABT #3861).
                    await this.taskQueueStore.windingSwitchSettled();
                    this.errorMessage = "";
                    
                    const merged = this.advisedOnCurrentDesign(asked, coil.functionalDescription);
                    if (merged == null) return;
                    const wire = merged.functionalDescription[this.windingIndex].wire;

                    // Always update UI (localData) regardless of block
                    this.assignLocalData(wire);
                    
                    // Only update coil and trigger actions if not blocked
                    if (!this.taskQueueStore.windingIndexChangeBlock) {
                        this.masStore.mas.magnetic.coil.functionalDescription = merged.functionalDescription;
                        // Preserve sections/layers/turns layout from adviser (e.g. CMC spacers); only wipe if absent.
                        // The layers carry the interlayer insulation, which cannot be rebuilt from sections and turns (ABT #1892)
                        // A layout wound for windings edited since is not this coil's: it is wound again (ABT #3862).
                        if (coil.sectionsDescription && !merged.edited) {
                            this.masStore.mas.magnetic.coil.sectionsDescription = coil.sectionsDescription;
                            this.masStore.mas.magnetic.coil.layersDescription = coil.layersDescription ?? null;
                            this.masStore.mas.magnetic.coil.turnsDescription = coil.turnsDescription ?? null;
                            // Propagate bobbin sectionsOrientation so subsequent wind() calls
                            // inherit CONTIGUOUS for CMC toroids instead of resetting to OVERLAPPING
                            // Per-column array bobbins: window 0 lives on the centre part.
                            const srcBobbin = Array.isArray(coil.bobbin) ? coil.bobbin[0] : coil.bobbin;
                            const dstBobbin = Array.isArray(this.masStore.mas.magnetic.coil.bobbin)
                                ? this.masStore.mas.magnetic.coil.bobbin[0]
                                : this.masStore.mas.magnetic.coil.bobbin;
                            const srcWw = srcBobbin?.processedDescription?.windingWindows?.[0];
                            const dstWw = dstBobbin?.processedDescription?.windingWindows?.[0];
                            if (srcWw?.sectionsOrientation && dstWw) {
                                dstWw.sectionsOrientation = srcWw.sectionsOrientation;
                            }
                        } else {
                            this.cleanCoil();
                        }
                        this.$emit("wireUpdated", this.windingIndex);

                        this.$stateStore.wire2DVisualizerState.plotCurrentViews = {};

                        // Trigger rewinding and resimulation
                        this.taskQueueStore.newWireCreated(true, wire, this.windingIndex);
                    }
                    
                    setTimeout(() => this.loading = false, 100);

                })
                .catch(error => {
                    if (this.refusedForCurrentSign(error, true)) {
                        this.loading = false;
                        return;
                    }
                    this.errorMessage = "The wire adviser found no wire for this winding that fits. Choose a wire by hand.";
                    setTimeout(() => {this.errorMessage = ""}, 10000);
                    this.loading = false;
                    console.error(error);
                })
            }
            else {
                console.error("No operating points found")
                this.loading = false;
            }
        },
        adviseWire() {
            if (this.masStore.mas.inputs.operatingPoints.length > 0) {
                const asked = deepCopy(this.masStore.mas.magnetic.coil.functionalDescription);
                this.taskQueueStore.adviseWire(this.masStore.mas, this.windingIndex)
                .then(async (result) => {
                    // An answer that lands while the windings are being switched waits for it, instead of being dropped (ABT #3861).
                    await this.taskQueueStore.windingSwitchSettled();
                    if (!result) {
                        this.errorMessage = "The wire adviser found no wire for this winding that fits. Choose a wire by hand.";
                        this.loading = false;
                        setTimeout(() => {this.errorMessage = ""}, 10000);
                        return;
                    }
                    this.errorMessage = "";
                    
                    // Only this winding is taken from the answer (below), with what was edited since kept.
                    const merged = this.advisedOnCurrentDesign(asked, result.coil.functionalDescription);
                    if (merged == null) return;
                    const winding = merged.functionalDescription[this.windingIndex];
                    
                    // Always update UI (localData) regardless of block
                    this.assignLocalData(winding.wire);
                    
                    // Only update coil and trigger actions if not blocked
                    if (!this.taskQueueStore.windingIndexChangeBlock) {
                        this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex] = winding;
                        // Preserve sections/layers/turns layout from adviser (e.g. CMC spacers); only wipe if absent.
                        // The layers carry the interlayer insulation, which cannot be rebuilt from sections and turns (ABT #1892)
                        // The adviser winds its layout with its own copy of the OTHER windings too (on a new
                        // magnetic it gave the "Dummy" secondary two parallels), and only this winding is kept
                        // here. That layout then described turns the coil does not have, and core losses
                        // failed with a bare "Exception: vector" (Alf, 2026-11-05). It is kept only when
                        // every other winding is the one the coil holds; otherwise the coil is rewound.
                        const windingKey = (each) => JSON.stringify([each.name, each.numberTurns, each.numberParallels,
                            typeof each.wire === 'string' ? each.wire : (each.wire?.name ?? each.wire)]);
                        const otherWindingsUnchanged = result.coil?.functionalDescription?.length == this.masStore.mas.magnetic.coil.functionalDescription.length &&
                            result.coil.functionalDescription.every((advised, index) => index == this.windingIndex ||
                                windingKey(advised) == windingKey(this.masStore.mas.magnetic.coil.functionalDescription[index]));
                        if (result.coil?.sectionsDescription && otherWindingsUnchanged && !merged.edited) {
                            this.masStore.mas.magnetic.coil.sectionsDescription = result.coil.sectionsDescription;
                            this.masStore.mas.magnetic.coil.layersDescription = result.coil.layersDescription ?? null;
                            this.masStore.mas.magnetic.coil.turnsDescription = result.coil.turnsDescription ?? null;
                        } else {
                            this.cleanCoil();
                        }
                        this.$emit("wireUpdated", this.windingIndex);

                        this.$stateStore.wire2DVisualizerState.plotCurrentViews[this.windingIndex] = null;

                        // Trigger rewinding and resimulation
                        this.taskQueueStore.newWireCreated(true, winding.wire, this.windingIndex);
                    }
                    
                    setTimeout(() => this.loading = false, 100);

                })
                .catch(error => {
                    if (this.refusedForCurrentSign(error, false)) {
                        this.loading = false;
                        return;
                    }
                    this.errorMessage = "The wire adviser found no wire for this winding that fits. Choose a wire by hand.";
                    this.loading = false;
                    setTimeout(() => {this.errorMessage = ""}, 10000);
                })
            }
            else {
                this.loading = false;
            }
        },
        customizeWire() {
        },
        loadWire() {
        },
        async openWireTable() {
            this.wireTableVisible = true;
            if (this.wireSummaryRows == null) {
                this.wireTableLoading = true;
                try {
                    const summary = await this.taskQueueStore.getWiresSummary();
                    this.wireSummaryRows = summary.map((row) => buildWireRow(row));
                }
                finally {
                    this.wireTableLoading = false;
                }
            }
        },
        /** A row of the wire table: the catalogue wire replaces the winding's wire. */
        async wireSelectedFromTable(row) {
            this.errorMessage = "";
            const wire = await this.taskQueueStore.getWireByName(row.name);
            if (typeof wire === 'string' && wire.startsWith('Exception')) {
                this.errorMessage = wire;
                setTimeout(() => {this.errorMessage = ""}, 10000);
                throw new Error(wire);
            }
            const wireObj = typeof wire === 'string' ? JSON.parse(wire) : wire;
            this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex].wire = wireObj;
            this.assignLocalData(wireObj);
            this.cleanCoil();
            this.$emit("wireUpdated", this.windingIndex);
            this.$stateStore.wire2DVisualizerState.plotCurrentViews[this.windingIndex] = null;
            this.taskQueueStore.newWireCreated(true, wireObj, this.windingIndex);
        },
    }
}
</script>

<template>
    <div class="container">
        <WireTableModal
            v-model:visible="wireTableVisible"
            :dataTestLabel="dataTestLabel + 'Wire'"
            :wireData="wireSummaryRows ?? []"
            :loading="wireTableLoading"
            @wireSelected="wireSelectedFromTable"
        />
        <div
            class="wire-config-panel"
            :style="{ '--wire-config-value-font-size': $styleStore.magneticBuilder.inputFontSize?.['font-size'] ?? $styleStore.magneticBuilder.inputFontSize?.fontSize }"
        >
            <div class="wire-config-header">
                <div class="wire-config-header-left">
                    <i class="pi pi-bolt"></i>
                    <span>Wire Configuration</span>
                </div>
                <div v-if="!readOnly" class="wire-config-header-right">
                    <button
                        type="button"
                        :data-cy="dataTestLabel + 'Wire-WireTable-button'"
                        class="wire-config-header-btn wire-config-header-btn-secondary"
                        v-tooltip="'Browse every wire in a table: filter and order by type, standard, size, diameter, strands…'"
                        @click="openWireTable"
                    >
                        <i class="pi pi-table"></i>
                        <span>Wires</span>
                    </button>
                    <button
                        v-if="enableAdvise && enableSubmenu && masStore.mas.magnetic.coil.functionalDescription.length > 1"
                        type="button"
                        :disabled="loading || taskQueueStore.coreAdviseBusy"
                        :data-cy="dataTestLabel + 'Wire-Advise-button'"
                        :class="['wire-config-header-btn', 'wire-config-header-btn-primary', { 'wire-config-header-btn-needs-attention': isCurrentWireIncomplete }]"
                        v-tooltip="isCurrentWireIncomplete ? 'Wire not configured for this winding — click to get a recommendation' : 'Get a recommended wire for this winding'"
                        @click="adviseWireRequested"
                    >
                        <i class="pi pi-sparkles"></i>
                        <span>Advise</span>
                    </button>
                    <button
                        v-if="enableAdvise && enableSubmenu && masStore.mas.magnetic.coil.functionalDescription.length > 1"
                        type="button"
                        :disabled="loading || taskQueueStore.coreAdviseBusy"
                        :data-cy="dataTestLabel + 'Wire-Advise-All-button'"
                        :class="['wire-config-header-btn', 'wire-config-header-btn-primary', { 'wire-config-header-btn-needs-attention': anyWireIncomplete }]"
                        v-tooltip="anyWireIncomplete ? 'Some wires are not configured — click to get a recommendation for every winding' : 'Get a recommendation for every winding'"
                        @click="adviseAllWiresRequested"
                    >
                        <i class="pi pi-sparkles"></i>
                        <span>Advise all</span>
                    </button>
                    <button
                        v-if="enableAdvise && enableSubmenu && masStore.mas.magnetic.coil.functionalDescription.length == 1"
                        type="button"
                        :disabled="loading || taskQueueStore.coreAdviseBusy"
                        :data-cy="dataTestLabel + 'Wire-Advise-button'"
                        :class="['wire-config-header-btn', 'wire-config-header-btn-primary', { 'wire-config-header-btn-needs-attention': isCurrentWireIncomplete }]"
                        v-tooltip="isCurrentWireIncomplete ? 'Wire not configured — click to get a recommendation' : 'Get a recommended wire'"
                        @click="adviseWireRequested"
                    >
                        <i class="pi pi-sparkles"></i>
                        <span>Advise</span>
                    </button>
                </div>
            </div>
            <div class="wire-config-body">
                <CurrentSignOffer
                    v-if="currentSignRefusal != null"
                    :dataTestLabel="dataTestLabel + 'Wire'"
                    :refusal="currentSignRefusal"
                    :calculation="CurrentSignCalculation.coilAdviser"
                    :masStore="masStore"
                    :taskQueueStore="taskQueueStore"
                    @inverted="refusedAdvisingAll ? adviseAllWiresRequested() : adviseWireRequested()"
                    @outdated="currentSignRefusal = null"
                />
                <img :data-cy="dataTestLabel + '-BasicWireSelector-loading'" v-if="loading" class="mx-auto d-block col-12" alt="loading" style="width: 60%; height: auto;" :src="$settingsStore.loadingGif">
                <div
                    v-if="useVisualizers && masStore.mas.magnetic.coil.functionalDescription[windingIndex] != null"
                    class="row mb-3"
                    style="max-height: 20vh"
                    :style="imageUpToDate? 'opacity: 100%;' : 'opacity: 20%;'"
                >
                    <Wire2DVisualizer
                        v-if="masStore.mas.magnetic.coil.functionalDescription[windingIndex].wire != null && masStore.mas.magnetic.coil.functionalDescription[windingIndex].wire.type != null"
                        :dataTestLabel="`${dataTestLabel}-Wire2DVisualizer`"
                        :wire="masStore.mas.magnetic.coil.functionalDescription[windingIndex].wire"
                        :forceUpdate="forceUpdateVisualizer"
                        :windingIndex="windingIndex"
                        :operatingPoint="masStore.mas.inputs.operatingPoints[operatingPointIndex]"
                        :includeCurrentDensity="false"
                        :loadingGif="$settingsStore.loadingGif"
                        :backgroundColor="$styleStore.magneticBuilder.main['background-color'] || $styleStore.magneticBuilder.main['background'] || 'var(--p-dark)'"
                    />
                </div>
                <div
                    v-if="!masStore.hasMirroredWindings"
                    class="wire-config-winding-bar"
                >
                    <WindingSelector
                        :dataTestLabel="`${dataTestLabel}-WindingSelector`"
                        :coil="masStore.mas.magnetic.coil"
                        :masStore="masStore"
                        :selectedWindingIndex="windingIndex"
                        @windingIndexChanged="$emit('windingIndexChanged', $event)"
                    />
                </div>
            <p v-if="editRefusal != null" class="wire-config-refusal" role="alert" :data-cy="dataTestLabel + '-WireEdit-refused'">{{ editRefusal }}</p>
            <div class="wire-config-grid">
                <div v-if="!loading" class="wire-config-cell wire-config-cell-wide">
                    <BasicTurnsSelector
                        :readOnly="readOnly"
                        :masStore="masStore"
                        :windingIndex="windingIndex"
                        @turnsUpdated="$emit('turnsUpdated', windingIndex)"
                    />
                </div>
                <div v-if="!loading" class="wire-config-cell wire-config-cell-wide">
                    <ElementFromList
                        v-tooltip="tooltipsMagneticBuilder.wireType"
                            :disabled="readOnly"
                            class="text-left"
                            :dataTestLabel="dataTestLabel + '-WireType'"
                            :name="'type'"
                            :titleSameRow="true"
                            :justifyContent="true"
                            v-model="localData"
                            :options="wireTypes"
                            :labelWidthProportionClass="'col-12 md:col-5'"
                            :selectStyleClass="'col-12 md:col-7'"
                            :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                            @update="wireTypeUpdated"
                        />
                    </div>
                    <h5 v-if="!loading && localData.type == null" class="text-danger my-2 col-12">Select a type for the wire</h5>

                    <!-- The wire standard follows the profile unit system (ABT #1110); no field. -->
                    <div v-if="!loading && localData.type == 'round'" class="wire-config-cell wire-config-cell-wide">
                        <ElementFromList
                            v-tooltip="tooltipsMagneticBuilder.wireRoundConductingDiameter"
                            :disabled="readOnly"
                            class="text-left"
                            :dataTestLabel="dataTestLabel + '-WireConductingDiameter'"
                            :replaceTitle="'Cond. diameter'"
                            :name="'roundConductingDiameter'"
                            :titleSameRow="true"
                            :justifyContent="true"
                            :labelWidthProportionClass="'col-12 md:col-5'"
                            :selectStyleClass="'col-12 md:col-7'"
                            :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                            v-model="localData"
                            :options="wireConductingDiameters"
                            :optionLabels="wireDiameterLabels"
                            @update="wireUpdated"
                        />
                    </div>
                    <div v-if="!loading && localData.type == 'litz'" class="wire-config-cell wire-config-cell-wide">
                        <ElementFromList
                            v-tooltip="tooltipsMagneticBuilder.wireLitzStrandConductingDiameter"
                            :disabled="readOnly"
                            class="text-left"
                            :dataTestLabel="dataTestLabel + '-StrandConductingDiameter'"
                            :replaceTitle="'Cond. diameter'"
                            :name="'litzStrandConductingDiameter'"
                            :labelWidthProportionClass="'col-12 md:col-5'"
                            :selectStyleClass="'col-12 md:col-7'"
                            :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                            :titleSameRow="true"
                            :justifyContent="true"
                            v-model="localData"
                            :options="wireConductingDiameters"
                            :optionLabels="wireDiameterLabels"
                            @update="wireUpdated"
                        />
                    </div>
                    <div v-if="!loading && localData.type != null" class="wire-config-cell wire-config-cell-wide">
                        <ElementFromList
                            v-tooltip="tooltipsMagneticBuilder.wireCoating"
                            :disabled="readOnly"
                            class="text-left"
                            :dataTestLabel="dataTestLabel + '-WireCoating'"
                            :name="'coating'"
                            :titleSameRow="true"
                            :justifyContent="true"
                            :labelWidthProportionClass="'col-12 md:col-5'"
                            :selectStyleClass="'col-12 md:col-7'"
                            :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                            v-model="localData"
                            :options="wireCoatings"
                            @update="wireCoatingUpdated"
                        />
                    </div>
                    <div v-if="!loading && localData.type == 'litz'" class="wire-config-cell wire-config-cell-wide">
                        <Dimension class="text-left"
                            v-tooltip="tooltipsMagneticBuilder.wireLitzNumberConductors"
                            :disabled="readOnly"
                            :name="'numberConductors'"
                            :replaceTitle="'No. Strands'"
                            :unit="null"
                            :dataTestLabel="dataTestLabel + '-NumberConductors'"
                            :numberDecimals="0"
                            :min="1"
                            :max="1000000"
                            :allowNegative="false"
                            :modelValue="localData"
                            :forceUpdate="forceUpdate"
                            :labelWidthProportionClass="'col-12 md:col-5'"
                            :valueWidthProportionClass="'col-12 md:col-7'"
                            :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                            @update="wireUpdated"
                        />
                    </div>
                    <div v-if="!loading && localData.type == 'rectangular'" class="wire-config-cell wire-config-cell-wide">
                        <Dimension class="text-left"
                            v-tooltip="tooltipsMagneticBuilder.wireRectangularConductingHeight"
                            :disabled="readOnly"
                            :name="'rectangularConductingHeight'"
                            :replaceTitle="'Cond. Height'"
                            :unit="'m'"
                            :defaultZeroUnit="0.001"
                            :dataTestLabel="dataTestLabel + '-WireConductingHeight'"
                            :min="1e-9"
                            :max="0.1"
                            :allowNegative="false"
                            :modelValue="localData"
                            :forceUpdate="forceUpdate"
                            :labelWidthProportionClass="'col-12 md:col-5'"
                            :valueWidthProportionClass="'col-12 md:col-7'"
                            :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                            @update="wireUpdated"
                        />
                    </div>
                    <div v-if="!loading && localData.type == 'rectangular'" class="wire-config-cell wire-config-cell-wide">
                        <Dimension class="text-left"
                            v-tooltip="tooltipsMagneticBuilder.wireRectangularConductingWidth"
                            :disabled="readOnly"
                            :name="'rectangularConductingWidth'"
                            :replaceTitle="'Cond. Width'"
                            :unit="'m'"
                            :defaultZeroUnit="0.001"
                            :dataTestLabel="dataTestLabel + '-WireConductingWidth'"
                            :min="1e-9"
                            :max="0.1"
                            :allowNegative="false"
                            :modelValue="localData"
                            :forceUpdate="forceUpdate"
                            :labelWidthProportionClass="'col-12 md:col-5'"
                            :valueWidthProportionClass="'col-12 md:col-7'"
                            :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                            @update="wireUpdated"
                        />
                    </div>
                    <div v-if="!loading && localData.type == 'foil'" class="wire-config-cell wire-config-cell-wide">
                        <Dimension class="text-left"
                            v-tooltip="tooltipsMagneticBuilder.wireFoilConductingHeight"
                            :disabled="readOnly"
                            :name="'foilConductingHeight'"
                            :replaceTitle="'Cond. Height'"
                            :unit="'m'"
                            :defaultZeroUnit="0.001"
                            :dataTestLabel="dataTestLabel + '-WireConductingHeight'"
                            :min="1e-9"
                            :max="0.1"
                            :allowNegative="false"
                            :modelValue="localData"
                            :forceUpdate="forceUpdate"
                            :labelWidthProportionClass="'col-12 md:col-5'"
                            :valueWidthProportionClass="'col-12 md:col-7'"
                            :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                            @update="wireUpdated"
                        />
                    </div>
                    <div v-if="!loading && localData.type == 'foil'" class="wire-config-cell wire-config-cell-wide">
                        <Dimension class="text-left"
                            v-tooltip="tooltipsMagneticBuilder.wireFoilConductingWidth"
                            :disabled="readOnly"
                            :name="'foilConductingWidth'"
                            :replaceTitle="'Cond. Width'"
                            :unit="'m'"
                            :defaultZeroUnit="0.001"
                            :dataTestLabel="dataTestLabel + '-WireConductingWidth'"
                            :min="1e-9"
                            :max="0.1"
                            :allowNegative="false"
                            :modelValue="localData"
                            :forceUpdate="forceUpdate"
                            :labelWidthProportionClass="'col-12 md:col-5'"
                            :valueWidthProportionClass="'col-12 md:col-7'"
                            :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                            :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                            :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                            :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                            :textColor="$styleStore.magneticBuilder.inputTextColor"
                            @update="wireUpdated"
                        />
                    </div>
                    <div v-if="!loading" class="wire-config-cell wire-config-cell-wide wire-config-cell-terminals">
                        <BasicLabelPinSelector
                            :readOnly="readOnly"
                            :masStore="masStore"
                            :windingIndex="windingIndex"
                            :dataTestLabel="dataTestLabel + '-LabelPin'"
                        />
                    </div>
                </div>

                <WireInfo
                    v-if="showInfoPanel && !loading && enableSimulation"
                    ref="wireInfo"
                    :dataTestLabel="dataTestLabel + '-WireInfo'"
                    :advancedMode="$settingsStore.magneticBuilderSettings.advancedMode"
                    :masStore="masStore"
                    :operatingPointIndex="operatingPointIndex"
                    :windingIndex="windingIndex"
                    :enableAutoSimulation="enableAutoSimulation"
                />

                <BasicWireSubmenu
                    v-if="enableSubmenu && !readOnly"
                    class="col-12 mb-1 text-left"
                    :dataTestLabel="dataTestLabel + '-BasicWireSubmenu'"
                    :enableCustomize="false"
                    @customizeCore="customizeWire"
                    @loadCore="loadWire"
                />

                <label v-if="inlineNotices()" class="text-danger col-12 pt-1" style="font-size: 1em">{{errorMessage}}</label>
            </div>
        </div>
    </div>
</template>

<style scoped>
.wire-config-refusal {
    margin: 0.4rem 0;
    font-size: 0.85rem;
    color: var(--p-danger);
}
.wire-config-panel {
    background: linear-gradient(145deg, color-mix(in srgb, var(--p-gray-600) 6%, transparent) 0%, color-mix(in srgb, var(--p-gray-600) 2%, transparent) 100%);
    border: 1px solid color-mix(in srgb, var(--p-gray-600) 20%, transparent);
    border-radius: 14px;
    padding: 0;
    margin: 0.15rem 0 0.25rem 0;
    box-shadow: 0 4px 20px rgba(var(--p-black-rgb), 0.12), inset 0 1px 0 rgba(var(--p-white-rgb), 0.04);
    overflow: hidden;
}

.wire-config-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    /* The action buttons do not fit beside the title in a narrow column:
     * let them wrap under it rather than spill past the card (ABT #1121). */
    flex-wrap: wrap;
    row-gap: 0.35rem;
    padding: 0.6rem 0.9rem;
    background: color-mix(in srgb, var(--p-gray-600) 10%, transparent);
    border-bottom: 1px solid color-mix(in srgb, var(--p-gray-600) 15%, transparent);
    font-weight: 600;
    font-size: 0.9rem;
    color: var(--p-primary);
    letter-spacing: 0.02em;
}

.wire-config-header-left {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
}

.wire-config-header-left span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.wire-config-header-left i {
    font-size: 0.95rem;
    filter: drop-shadow(0 0 3px rgba(var(--p-black-rgb), 0.12));
}

.wire-config-header-right {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
    justify-content: flex-end;
    row-gap: 0.3rem;
    min-width: 0;
}

.wire-config-header-btn {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.3rem 0.6rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    cursor: pointer;
    border: 1px solid transparent;
    transition: filter 0.15s, box-shadow 0.2s, transform 0.1s, background 0.15s, color 0.15s;
    white-space: nowrap;
}

.wire-config-header-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}

.wire-config-header-btn:not(:disabled):hover {
    filter: brightness(1.12);
    transform: translateY(-1px);
}

.wire-config-header-btn-secondary {
    background: transparent;
    color: var(--p-primary);
    border: 1px solid rgba(var(--p-primary-rgb), 0.45);
}

.wire-config-header-btn-secondary:not(:disabled):hover {
    background: rgba(var(--p-primary-rgb), 0.12);
}

.wire-config-header-btn-primary {
    background: linear-gradient(135deg,
        color-mix(in srgb, var(--p-primary) 115%, transparent 0%) 0%,
        var(--p-primary) 55%,
        rgba(var(--p-primary-rgb), 0.85) 100%);
    color: var(--p-white);
    border: 1px solid color-mix(in srgb, var(--p-primary) 70%, var(--p-white) 30%);
    box-shadow:
        0 0 0 1px rgba(var(--p-primary-rgb), 0.35),
        0 2px 8px rgba(var(--p-primary-rgb), 0.4),
        inset 0 1px 0 rgba(var(--p-white-rgb), 0.3);
    text-shadow: 0 1px 1px rgba(var(--p-black-rgb), 0.25);
}

/* Highlight the Advise / Advise all buttons in danger color while a wire is
   incomplete, so the user is reminded they can use it as a shortcut. */
.wire-config-header-btn.wire-config-header-btn-needs-attention {
    color: var(--p-danger) !important;
    border-color: rgba(var(--p-danger-rgb), 0.6) !important;
    text-shadow: 0 1px 1px rgba(var(--p-black-rgb), 0.35);
    box-shadow:
        0 0 0 1px rgba(var(--p-danger-rgb), 0.4),
        0 2px 10px rgba(var(--p-danger-rgb), 0.4),
        inset 0 1px 0 rgba(var(--p-white-rgb), 0.3);
    animation: wire-advise-pulse 1.8s ease-in-out infinite;
}

.wire-config-header-btn.wire-config-header-btn-needs-attention i {
    color: var(--p-danger);
}

@keyframes wire-advise-pulse {
    0%, 100% {
        filter: brightness(1);
    }
    50% {
        filter: brightness(1.18);
    }
}

.wire-config-body {
    padding: 0.5rem 0.6rem;
}

.wire-config-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.15rem;
    background: var(--p-dark);
    border-radius: 10px;
    padding: 0.35rem;
    box-sizing: border-box;
    width: 100%;
    max-width: 100%;
    overflow: hidden;
}


@media (max-width: 576px) {
    .wire-config-grid {
        grid-template-columns: 1fr;
    }
}

.wire-config-cell {
    border-radius: 10px;
    padding: 0.1rem 0.35rem;
    box-sizing: border-box;
    min-width: 0;
    overflow: hidden;
}

/* The winding name and terminals sit below the wire fields, set apart from them. */
.wire-config-cell-terminals {
    margin-top: 0.75rem;
}

.wire-config-cell-wide {
    grid-column: 1 / -1;
}

.wire-config-winding-bar {
    margin: 0.5rem 0;
}

.wire-config-cell :deep(.form-label),
.wire-config-cell :deep(label) {
    padding-left: 0.35rem !important;
    text-align: start !important;
}

/* Match input value/unit font size to the Wire Info card values below. */
.wire-config-cell :deep(.p-select-label),
.wire-config-cell :deep(.p-select .p-select-label),
.wire-config-cell :deep(.p-inputnumber-input),
.wire-config-cell :deep(.p-inputnumber input),
.wire-config-cell :deep(input.p-inputtext),
.wire-config-cell :deep(.dwt-unit-addon),
.wire-config-cell :deep(.dim-unit),
.wire-config-cell :deep(.dim-input),
.wire-config-cell :deep(.dim-input input) {
    font-size: var(--wire-config-value-font-size, 1.15rem) !important;
}

/* One fixed label-column width for every wire field so the input boxes share a
 * single left edge regardless of label text / row gutters (matches the core
 * panel). Labels longer than this clip instead of shoving the inputs. */
.wire-config-panel :deep(.efl-label),
.wire-config-panel :deep(.dim-label) {
    flex: 0 0 9rem !important;
    width: 9rem !important;
    max-width: 9rem !important;
    box-sizing: border-box;
}

/* Constant vertical rhythm between wire fields (No. Turns / No. Parallels were
 * tighter than the rest). Drop the grid row-gap + per-cell/col vertical padding
 * and give every field one uniform bottom margin — same approach as the core
 * panel. */
.wire-config-grid { row-gap: 0 !important; }
.wire-config-cell { padding-top: 0 !important; padding-bottom: 0 !important; }
.wire-config-cell :deep([class*="col-"]) {
    padding-top: 0 !important;
    padding-bottom: 0 !important;
}
.wire-config-cell :deep(.efl-container),
.wire-config-cell :deep(.dim-container) {
    margin-top: 0 !important;
    margin-bottom: 0.4rem !important;
}
</style>
