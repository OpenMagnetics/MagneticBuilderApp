<script setup>
import Dimension from '/WebSharedComponents/DataInput/Dimension.vue'
import { toTitleCase, checkAndFixMas, deepCopy, effectiveBobbin } from '/WebSharedComponents/assets/js/utils.js'
import SectionSelector from './SectionSelector.vue'
import { tooltipsMagneticBuilder } from '/WebSharedComponents/assets/js/texts.js'
import { useTaskQueueStore } from '../../../stores/taskQueue'
</script>

<script>

export default {
    emits: ['marginUpdated', 'closeInsulation'],
    props: {
        dataTestLabel: {
            type: String,
            default: '',
        },
        data: {
            type: Object,
            default: 0,
        },
        showInsulationOptions: {
            type: Boolean,
            default: false,
        },
        masStore: {
            type: Object,
            required: true,
        },
        readOnly: {
            type: Boolean,
            default: false,
        },
        // Without its card, inside another editor that has the section selected: 'thickness' shows the coil's two
        // insulation thicknesses, 'margins' the margins of the section at sectionIndex.
        plain: {
            type: String,
            default: null,
            validator: (value) => ['thickness', 'margins'].includes(value),
        },
        sectionIndex: {
            type: Number,
            default: 0,
        },
        // The names of the two margins where the host knows which walls they are.
        marginNames: {
            type: Array,
            default: () => ['Top Margin', 'Bottom Margin'],
        },
    },
    data() {
        const taskQueueStore = useTaskQueueStore();
        const forceUpdate = 0;
        const blockingRebounds = false;
        const selectedSectionIndex = 0;
        const topOrLeftMarginErrorMessage = "";
        const bottomOrRightMarginErrorMessage = "";

        return {
            taskQueueStore,
            forceUpdate,
            blockingRebounds,
            selectedSectionIndex,
            topOrLeftMarginErrorMessage,
            bottomOrRightMarginErrorMessage,
        }
    },
    computed: {
        selectedSectionMargins() {
            const s = this.data && this.data.dataPerSection
                ? this.data.dataPerSection[this.selectedSectionIndex]
                : null;
            return s ? `${s.topOrLeftMargin}|${s.bottomOrRightMargin}` : '';
        },
        // Which way the margins run is a property of the processed bobbin. This panel
        // is rendered (hidden, v-show) from the moment the builder mounts, and until
        // the core is complete (a wire chosen before a material, say) the bobbin is
        // still the "Dummy" placeholder: no margins exist yet, so there is nothing to
        // describe. Reading the orientation off it threw on every render.
        marginsOrientation() {
            const bobbin = this.masStore.mas.magnetic.coil.bobbin;
            if (bobbin == null || typeof bobbin === 'string') {
                return null;
            }
            const processed = effectiveBobbin(bobbin).processedDescription;
            if (processed == null) {
                return null;
            }
            return processed.windingWindows[0].sectionsOrientation;
        },
        topOrLeftMarginTooltip() {
            if (this.marginsOrientation == null) {
                return null;
            }
            if (this.marginsOrientation == 'contiguous') {
                return tooltipsMagneticBuilder.leftMargin;
            }
            else {
                return tooltipsMagneticBuilder.topMargin;
            }
        },
        bottomOrRightMarginTooltip() {
            if (this.marginsOrientation == null) {
                return null;
            }
            if (this.marginsOrientation == 'contiguous') {
                return tooltipsMagneticBuilder.rightMargin;
            }
            else {
                return tooltipsMagneticBuilder.bottomMargin;
            }
        },
    },
    watch: {
        sectionIndex: {
            immediate: true,
            handler(sectionIndex) {
                if (this.plain != null && sectionIndex !== this.selectedSectionIndex) this.sectionIndexChanged(sectionIndex);
            },
        },
        // The parent populates the section margins (assignLocalData) — for a
        // toroidal core the spacer is stored as the conduction sections' margin —
        // AFTER these Dimension inputs have read their value once. A Dimension
        // only re-reads on a forceUpdate bump, so without this it kept showing the
        // initial 0 and hid the spacer/margin. Bump whenever the selected
        // section's margins change to a NEW value. A refresh does not report back, so
        // the new margins are checked against the window and announced here
        // (marginUpdated -> the coil rewinds): a Winding Studio section drag re-flows
        // through this.
        selectedSectionMargins() {
            if (!this.blockingRebounds) {
                this.forceUpdate += 1;
                this.topOrInnerMarginUpdated(this.selectedSectionIndex);
                this.bottomOrOuterMarginUpdated(this.selectedSectionIndex);
            }
        },
    },
    mounted () {
        // If the margins were already populated before we mounted, the watcher
        // above sees no change, so force one re-read after the tree settles.
        this.$nextTick(() => {
            this.forceUpdate += 1;
        });
    },
    methods: {
        interlayerThicknessUpdated(value) {
            if (!this.blockingRebounds) {
                this.$emit('marginUpdated');
            }
        },
        intersectionThicknessUpdated(value) {
            if (!this.blockingRebounds) {
                this.$emit('marginUpdated');
            }
        },
        topOrInnerMarginUpdated(sectionIndex) {
            // Without a processed bobbin there is no winding window to fit a margin into;
            // the input's mount-time update is not an edit (the panel is hidden until a
            // coil with sections exists).
            if (!this.blockingRebounds && this.marginsOrientation != null) {
                const isMarginHorizontal = this.marginsOrientation == "contiguous";

                this.taskQueueStore.checkIfFits(this.masStore.mas.magnetic.coil.bobbin, this.data.dataPerSection[sectionIndex].topOrLeftMargin, isMarginHorizontal).then((fits) => {
                    if (fits) {
                        this.$emit('marginUpdated', sectionIndex);
                        this.topOrLeftMarginErrorMessage = "";
                    }
                    else{
                        this.topOrLeftMarginErrorMessage = "Margin is larger than winding window";
                    }
                })
                .catch(error => {
                    console.error(error);
                });
            }
        },
        bottomOrOuterMarginUpdated(sectionIndex) {
            // Without a processed bobbin there is no winding window to fit a margin into;
            // the input's mount-time update is not an edit (the panel is hidden until a
            // coil with sections exists).
            if (!this.blockingRebounds && this.marginsOrientation != null) {
                const isMarginHorizontal = this.marginsOrientation == "contiguous";
                this.taskQueueStore.checkIfFits(this.masStore.mas.magnetic.coil.bobbin, this.data.dataPerSection[sectionIndex].bottomOrRightMargin, isMarginHorizontal).then((fits) => {
                    if (fits) {
                        this.$emit('marginUpdated', sectionIndex);
                        this.bottomOrRightMarginErrorMessage = "";
                    }
                    else{
                        this.bottomOrRightMarginErrorMessage = "Margin is larger than winding window";
                    }
                })
                .catch(error => {
                    console.error(error);
                });
            }
        },
        sectionIndexChanged(sectionIndex) {
            this.selectedSectionIndex = sectionIndex;
            this.forceUpdate += 1;
            this.blockingRebounds = true;
            setTimeout(() => this.blockingRebounds = false, 10);
        },
    }
}
</script>

<template>
    <div v-show="showInsulationOptions && masStore.mas.magnetic.coil.sectionsDescription != null" :class="plain == null ? 'insulation-panel' : 'insulation-plain'">
        <div v-if="plain == null" class="insulation-header">
            <div class="insulation-header-left">
                <i class="pi pi-shield"></i>
                <span>Insulation Settings</span>
            </div>
            <button
                type="button"
                class="insulation-close-btn"
                aria-label="Close insulation settings"
                @click="$emit('closeInsulation')"
            >
                <i class="pi pi-times"></i>
            </button>
        </div>

        <div :class="plain == null ? 'insulation-body' : null">
            <Dimension
                v-show="plain !== 'margins'"
                v-tooltip="tooltipsMagneticBuilder.interlayerThickness"
                :disabled="readOnly"
                class="col-12 mb-2 text-left"
                :name="'interlayerThickness'"
                :replaceTitle="plain == null ? 'Inter-layer ins. thickness' : 'Insulation between layers'"
                :unit="'m'"
                :defaultZeroUnit="0.001"
                :dataTestLabel="dataTestLabel + '-InterlayerThickness'"
                :numberDecimals="6"
                :min="1e-6"
                :max="1"
                :allowNegative="false"
                :allowZero="true"
                :modelValue="data"
                :forceUpdate="forceUpdate"
                :labelWidthProportionClass="'col-12 md:col-7'"
                :valueWidthProportionClass="'col-12 md:col-5'"
                :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                :textColor="$styleStore.magneticBuilder.inputTextColor"
                @update="interlayerThicknessUpdated"
            />
            <Dimension
                v-show="plain !== 'margins'"
                v-tooltip="tooltipsMagneticBuilder.intersectionThickness"
                :disabled="readOnly"
                class="col-12 mb-2 text-left"
                :name="'intersectionThickness'"
                :replaceTitle="plain == null ? 'Inter-section ins. thickness' : 'Insulation between sections'"
                :unit="'m'"
                :defaultZeroUnit="0.001"
                :dataTestLabel="dataTestLabel + '-IntersectionThickness'"
                :numberDecimals="6"
                :min="1e-6"
                :max="1"
                :allowNegative="false"
                :allowZero="true"
                :modelValue="data"
                :forceUpdate="forceUpdate"
                :labelWidthProportionClass="'col-12 md:col-7'"
                :valueWidthProportionClass="'col-12 md:col-5'"
                :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                :textColor="$styleStore.magneticBuilder.inputTextColor"
                @update="intersectionThicknessUpdated"
            />
            
            <SectionSelector
                v-if="plain == null"
                :sectionIndex="selectedSectionIndex"
                :masStore="masStore"
                @sectionIndexChanged="sectionIndexChanged"
            />

            <Dimension
                v-show="plain !== 'thickness'"
                v-tooltip="topOrLeftMarginTooltip"
                :disabled="readOnly"
                class="col-12 mb-2 text-left"
                :name="'topOrLeftMargin'"
                :replaceTitle="marginNames[0]"
                :unit="'m'"
                :defaultZeroUnit="0.001"
                :dataTestLabel="dataTestLabel + '-TopOrLeftMargin'"
                :numberDecimals="6"
                :min="1e-6"
                :max="1"
                :allowNegative="false"
                :allowZero="true"
                :modelValue="data.dataPerSection[selectedSectionIndex]"
                :forceUpdate="forceUpdate"
                :labelWidthProportionClass="'col-12 md:col-7'"
                :valueWidthProportionClass="'col-12 md:col-5'"
                :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                :textColor="$styleStore.magneticBuilder.inputTextColor"
                @update="topOrInnerMarginUpdated(selectedSectionIndex)"
            />
            <label v-show="plain !== 'thickness'" :data-cy="dataTestLabel + '-TopOrLeftMarginErrorMessage'" class="text-danger m-0" style="font-size: 0.9em"> {{topOrLeftMarginErrorMessage}}</label>

            <Dimension
                v-show="plain !== 'thickness'"
                v-tooltip="bottomOrRightMarginTooltip"
                :disabled="readOnly"
                class="col-12 mb-2 text-left"
                :name="'bottomOrRightMargin'"
                :replaceTitle="marginNames[1]"
                :unit="'m'"
                :defaultZeroUnit="0.001"
                :dataTestLabel="dataTestLabel + '-BottomOrRightMargin'"
                :numberDecimals="6"
                :min="1e-6"
                :max="1"
                :allowNegative="false"
                :allowZero="true"
                :modelValue="data.dataPerSection[selectedSectionIndex]"
                :forceUpdate="forceUpdate"
                :labelWidthProportionClass="'col-12 md:col-7'"
                :valueWidthProportionClass="'col-12 md:col-5'"
                :valueFontSize="$styleStore.magneticBuilder.inputFontSize"
                :labelFontSize="$styleStore.magneticBuilder.inputTitleFontSize"
                :labelBgColor="$styleStore.magneticBuilder.inputLabelBgColor"
                :valueBgColor="$styleStore.magneticBuilder.inputValueBgColor"
                :textColor="$styleStore.magneticBuilder.inputTextColor"
                @update="bottomOrOuterMarginUpdated(selectedSectionIndex)"
            />
            <label v-show="plain !== 'thickness'" :data-cy="dataTestLabel + '-BottomOrRightMarginErrorMessage'" class="text-danger m-0" style="font-size: 0.9em"> {{bottomOrRightMarginErrorMessage}}</label>
        </div>
    </div>
</template>

<style scoped>
.insulation-panel {
    background: linear-gradient(145deg, color-mix(in srgb, var(--p-gray-600) 8%, transparent) 0%, color-mix(in srgb, var(--p-gray-600) 2%, transparent) 100%);
    border: 1px solid color-mix(in srgb, var(--p-gray-600) 20%, transparent);
    border-radius: 14px;
    padding: 0;
    margin: 0.15rem 0 0.5rem 0;
    box-shadow: 0 4px 20px rgba(var(--p-black-rgb), 0.15), inset 0 1px 0 rgba(var(--p-white-rgb), 0.05);
    overflow: hidden;
    animation: slideDown 0.25s ease-out;
}

@keyframes slideDown {
    from {
        opacity: 0;
        transform: translateY(-8px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

.insulation-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem 1rem;
    background: color-mix(in srgb, var(--p-gray-600) 12%, transparent);
    border-bottom: 1px solid color-mix(in srgb, var(--p-gray-600) 15%, transparent);
    font-weight: 600;
    font-size: 0.92rem;
    color: var(--p-primary);
    letter-spacing: 0.02em;
}

.insulation-header-left {
    display: flex;
    align-items: center;
    gap: 0.6rem;
}

.insulation-header-left i {
    font-size: 1rem;
    filter: drop-shadow(0 0 3px rgba(var(--p-black-rgb), 0.12));
}

.insulation-close-btn {
    appearance: none;
    background: transparent;
    border: none;
    color: var(--p-primary);
    font-size: 1rem;
    width: 1.75rem;
    height: 1.75rem;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
}

.insulation-close-btn:hover {
    background: color-mix(in srgb, var(--p-gray-600) 15%, transparent);
    color: var(--p-white);
}

.insulation-body {
    padding: 0.5rem 0.6rem 0.5rem 1.15rem;
    background-color: var(--p-dark);
}

.insulation-body :deep(.form-label),
.insulation-body :deep(label) {
    padding-left: 0.35rem !important;
}

/* Align every row: fixed-width labels so all inputs start at the same x, and
   value rows that fill the remaining width so their right edges line up too.
   (The Dimension component otherwise sizes each label to its text, which left
   the inter-layer / inter-section / margin rows ragged.) */
.insulation-body :deep(.dim-label) {
    flex: 0 0 10rem;
    width: 10rem;
    max-width: 10rem;
}
.insulation-body :deep(.dim-value-row) {
    flex: 1 1 0;
    min-width: 0;
}
</style>
