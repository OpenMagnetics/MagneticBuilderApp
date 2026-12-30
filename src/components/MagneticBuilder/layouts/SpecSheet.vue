<script>
import { useTaskQueueStore } from '../../../stores/taskQueue'
import { useSimulationFindingsStore } from '../../../stores/simulationFindings'
import { useCoilRefusalsStore } from '../../../stores/coilRefusals'
import { BenchPart, simulationNeedOf } from './benchStructure.js'
import { judgeFit, fitCounts } from './fitProblems.js'
import { engineMessageInFull } from '../engineMessage.js'
import { formatUnit, formatTemperature } from '/WebSharedComponents/assets/js/utils.js'
import { formatInUnitSystem } from '/WebSharedComponents/assets/js/units.js'
import {
    Verdict, EngineCheck, requirementRows, requirementVerdict, findingRows, conditionRows, engineCheckRows, unsimulatedFitRow, marginToLimit, checkKey, verdictCounts, groupRows,
} from './specSheet.js'

/**
 * The bench's spec sheet (design-flow plan 1, P3): the design's requirements with their simulated values,
 * judged by MKF's check_requirement, and MKF's findings on the last simulation (analyze_results). A read
 * zone: the only control on a row is "Go to", on a row that needs a look. Folded by default to a slim
 * strip with the verdict counts.
 */
const VERDICT_MARKS = Object.freeze({
    [Verdict.Pass]: { icon: 'pi-check-circle', label: 'Passes' },
    [Verdict.Thin]: { icon: 'pi-exclamation-circle', label: 'Passes, close to its limit' },
    [Verdict.Fail]: { icon: 'pi-times-circle', label: 'Fails' },
    [Verdict.Model]: { icon: 'pi-question-circle', label: 'Needs a look: outside what the model or the data covers' },
    [Verdict.None]: { icon: 'pi-minus-circle', label: 'Not checked' },
});

// The counts shown. THIN is left out until MKF judges it (ABT #2995): a "0 thin" would read as checked.
const SHOWN_COUNTS = Object.freeze([Verdict.Fail, Verdict.Model, Verdict.Pass]);

// The word beside each count.
const COUNT_WORDS = Object.freeze({ [Verdict.Fail]: ['fails', 'fail'], [Verdict.Model]: ['needs a look', 'need a look'], [Verdict.Pass]: ['passes', 'pass'] });

const PART_NAMES = Object.freeze({ core: 'core', windings: 'windings', arrangement: 'arrangement' });

function formatQuantity(value, unit) {
    if (unit === '\u00b0C') {
        const { label, unit: shownUnit } = formatTemperature(value);
        return `${label} ${shownUnit}`;
    }
    if (unit === '') return String(Number(value.toPrecision(4)));
    const shown = (unit === 'm' ? formatInUnitSystem(value, 'm') : null) ?? formatUnit(value, unit);
    return `${shown.label} ${shown.unit}`;
}

/** A requirement's target as people read it: "100 µH (90 µH to 110 µH)", "at most 12 µH", ... */
function formatTarget(requirement, unit) {
    const f = (v) => formatQuantity(v, unit);
    const { nominal, minimum, maximum } = requirement;
    if (nominal != null && minimum != null && maximum != null) return `${f(nominal)} (${f(minimum)} to ${f(maximum)})`;
    if (nominal != null && minimum != null) return `${f(nominal)}, at least ${f(minimum)}`;
    if (nominal != null && maximum != null) return `${f(nominal)}, at most ${f(maximum)}`;
    if (nominal != null) return f(nominal);
    if (minimum != null && maximum != null) return `${f(minimum)} to ${f(maximum)}`;
    if (minimum != null) return `at least ${f(minimum)}`;
    if (maximum != null) return `at most ${f(maximum)}`;
    throw new Error('A design requirement states no nominal, minimum or maximum');
}

export default {
    props: {
        masStore: { type: Object, required: true },
        operatingPointIndex: { type: Number, required: true },
        dataTestLabel: { type: String, required: true },
        folded: { type: Boolean, required: true },
    },
    // 'rows': the sheet's rows on every change, [{ id, name, part, view, verdict }]: the bench's next step and ticks follow them.
    emits: ['update:folded', 'goTo', 'rows'],
    data() {
        return {
            taskQueueStore: useTaskQueueStore(),
            findingsStore: useSimulationFindingsStore(),
            coilRefusalsStore: useCoilRefusalsStore(),
            COUNT_WORDS,
            VERDICT_MARKS,
            SHOWN_COUNTS,
            PART_NAMES,
            // checkKey(row) -> MKF's answer (a boolean, or one per axis for the dimensions).
            checks: {},
            checkError: null,
            maximumDimensions: null,
            dimensionsError: null,
            // MKF's fit problems of a design that cannot be simulated yet (no simulation to find them).
            fit: null,
            fitError: null,
        };
    },
    computed: {
        /** Whether mas.outputs are this design's (simulationFindings.outputsState). */
        outputsCurrent() {
            return this.findingsStore.outputsState(this.masStore.$id, this.masStore.mas) === 'current';
        },
        requirementRowsRaw() {
            // Outputs of an earlier state of the design are not this design's values: its rows wait instead.
            const mas = this.outputsCurrent ? this.masStore.mas : { ...this.masStore.mas, outputs: [] };
            return requirementRows(mas, this.operatingPointIndex, this.maximumDimensions);
        },
        rows() {
            const requirements = this.requirementRowsRaw.map((row) => ({
                id: `${row.key}-${row.index}`,
                name: row.name,
                part: row.part,
                verdict: requirementVerdict(row, this.checks),
                statements: [{ operatingPointName: null, message: this.requirementDetail(row) }],
                value: this.requirementValue(row),
            }));
            // The coil MKF refused to wind or to draw as it would be wound.
            const refusals = this.coilRefusalsStore.of(this.masStore.$id).map((refusal) => ({
                id: `refused-${refusal.source}`,
                code: refusal.code,
                name: refusal.stopped ? 'The engine was stopped before it finished this coil' : 'The engine refused this coil',
                part: BenchPart.Arrangement,
                verdict: Verdict.Fail,
                statements: [{ operatingPointName: null, message: refusal.message }],
                value: '',
            }));
            // A design MKF could not simulate has no results to check: said as a failing row, not as "waiting" (ABT #3680).
            const refusedSimulation = this.findingsStore.refusalOf(this.masStore.$id, this.masStore.mas);
            if (refusedSimulation != null) {
                refusals.push({
                    id: 'refused-simulation',
                    name: this.findingsStore.simulationStopped(this.masStore.$id, this.masStore.mas)
                        ? 'The simulation was stopped before it finished'
                        : 'The engine could not simulate this design',
                    part: null,
                    verdict: Verdict.Fail,
                    statements: [{ operatingPointName: null, message: engineMessageInFull(refusedSimulation) }],
                    value: '',
                });
            }
            const raw = this.outputsCurrent && this.findingsStore.answered(this.masStore.$id) ? this.findingsStore.of(this.masStore.$id) : null;
            const findings = conditionRows(findingRows(raw ?? [], this.masStore.mas)).map((finding, i) => ({
                id: `finding-${i}`,
                code: finding.code,
                name: finding.title,
                part: finding.part,
                view: finding.view ?? null,
                verdict: finding.verdict,
                statements: finding.statements,
                value: '',
            }));
            const wound = this.masStore.mas?.magnetic?.coil?.turnsDescription != null;
            const checks = !wound ? [] : engineCheckRows(this.outputsCurrent ? this.masStore.mas : null, raw)
                // A refused coil has no fit to pass: its own row says why.
                .filter((check) => this.coilRefusalsStore.of(this.masStore.$id).length === 0 || check.part !== BenchPart.Arrangement)
                .map((check) => ({
                    id: `check-${check.key}`,
                    name: check.name,
                    part: check.part,
                    verdict: check.verdict,
                    statements: [{ operatingPointName: null, message: check.detail }],
                    value: check.value == null ? '' : formatQuantity(check.value, check.unit),
                }));
            const fitCheck = checks.find((check) => check.id === `check-${EngineCheck.Fit}`);
            if (this.unsimulatedFitSignature != null && fitCheck != null) {
                if (this.fit != null) {
                    const { name, part, view, verdict, detail } = unsimulatedFitRow(this.fit, fitCounts(this.fit));
                    Object.assign(fitCheck, { name, part, view, verdict, statements: [{ operatingPointName: null, message: detail }] });
                }
                else fitCheck.statements = [{ operatingPointName: null, message: this.fitError == null ? 'Judging the fit...' : `The engine could not judge the fit: ${this.fitError}` }];
            }
            return [...refusals, ...findings, ...requirements, ...checks];
        },
        /** A wound coil whose design lacks what a simulation needs: its fit is judged on its own (ABT #3680). */
        unsimulatedFitSignature() {
            const { mas } = this.masStore;
            if (mas?.magnetic?.coil?.turnsDescription == null || mas.magnetic.core?.processedDescription == null || simulationNeedOf(mas) == null) return null;
            return JSON.stringify({ magnetic: mas.magnetic, realWinding: this.$settingsStore.magneticBuilderSettings.useRealWindingGeometry });
        },
        groups() {
            return groupRows(this.rows);
        },
        counts() {
            return verdictCounts(this.rows);
        },
        /** What the checks depend on: the requirement rows with a value. */
        checkSignature() {
            return this.requirementRowsRaw.filter((row) => row.checked && row.value != null).map(checkKey);
        },
        /** What the dimensions depend on: the wound magnetic. */
        dimensionsSignature() {
            const magnetic = this.masStore.mas?.magnetic;
            if (magnetic?.coil?.turnsDescription == null || magnetic?.core?.processedDescription == null) return null;
            if (this.masStore.mas.inputs?.designRequirements?.maximumDimensions == null) return null;
            return JSON.stringify({ core: magnetic.core, coil: magnetic.coil });
        },
    },
    watch: {
        rows: {
            immediate: true,
            handler(rows) {
                this.$emit('rows', rows.map(({ id, name, part, view, verdict }) => ({ id, name, part, view: view ?? null, verdict })));
            },
        },
        checkSignature: { handler: 'runChecks', immediate: true },
        dimensionsSignature: { handler: 'fetchDimensions', immediate: true },
        unsimulatedFitSignature: { handler: 'fetchFit', immediate: true },
    },
    methods: {
        requirementDetail(row) {
            if (!row.checked) return 'Not checked on the bench yet';
            if (row.key === 'maximumDimensions') {
                return `At most ${row.requirement.map((r, i) => `${formatQuantity(r.maximum, 'm')} ${row.axes[i]}`).join(', ')}`;
            }
            const target = formatTarget(row.requirement, row.unit);
            const margin = marginToLimit(row.requirement, row.value);
            if (margin == null) return target;
            const share = `${Number((Math.abs(margin.share) * 100).toPrecision(2))} %`;
            const inside = margin.share >= 0;
            const where = margin.side === 'minimum' ? (inside ? 'above' : 'below') : (inside ? 'below' : 'above');
            return `${target}; ${share} ${where} its ${margin.side}`;
        },
        requirementValue(row) {
            if (!row.checked) return '';
            if (row.value == null) return row.key === 'maximumDimensions' && this.dimensionsError != null ? 'not available' : 'waiting';
            if (Array.isArray(row.value)) return row.value.map((v) => formatQuantity(v, 'm')).join(' x ');
            return formatQuantity(row.value, row.unit);
        },
        async runChecks() {
            const rows = this.requirementRowsRaw.filter((row) => row.checked && row.value != null && !(checkKey(row) in this.checks));
            try {
                for (const row of rows) {
                    const key = checkKey(row);
                    const answer = Array.isArray(row.requirement)
                        ? await Promise.all(row.requirement.map((requirement, i) => this.taskQueueStore.checkRequirement(requirement, row.value[i])))
                        : await this.taskQueueStore.checkRequirement(row.requirement, row.value);
                    this.checks = { ...this.checks, [key]: answer };
                }
                this.checkError = null;
            } catch (error) {
                this.checkError = `The engine could not check a requirement: ${error?.message ?? String(error)}`;
            }
        },
        async fetchFit(signature) {
            this.fit = null;
            this.fitError = null;
            if (signature == null) return;
            const { magnetic, realWinding } = JSON.parse(signature);
            try {
                const fit = await judgeFit(magnetic, realWinding);
                if (signature === this.unsimulatedFitSignature) this.fit = fit;
            } catch (error) {
                if (signature === this.unsimulatedFitSignature) this.fitError = error?.message ?? String(error);
            }
        },
        async fetchDimensions(signature) {
            this.maximumDimensions = null;
            this.dimensionsError = null;
            if (signature == null) return;
            try {
                const dimensions = await this.taskQueueStore.getMaximumDimensions(this.masStore.mas.magnetic);
                if (signature === this.dimensionsSignature) this.maximumDimensions = dimensions;
            } catch (error) {
                if (signature === this.dimensionsSignature) this.dimensionsError = error?.message ?? String(error);
            }
        },
    },
}
</script>

<template>
    <aside class="sheet" :class="{ 'sheet-folded': folded }" :data-cy="dataTestLabel + '-Bench-SpecSheet'" aria-label="Spec sheet, read only">
        <div class="sheet-bar">
            <button
                type="button"
                class="sheet-fold"
                :data-cy="dataTestLabel + '-Bench-SpecSheet-fold'"
                :title="folded ? 'Open the spec sheet' : 'Fold the spec sheet'"
                :aria-expanded="!folded"
                @click="$emit('update:folded', !folded)"
            >
                <i class="pi" :class="folded ? 'pi-angle-double-left' : 'pi-angle-double-right'"></i>
            </button>
            <span v-if="!folded" class="sheet-title">Spec sheet</span>
        </div>

        <div class="sheet-counts" :data-cy="dataTestLabel + '-Bench-SpecSheet-counts'">
            <span
                v-for="verdict in SHOWN_COUNTS"
                :key="verdict"
                class="sheet-count"
                :class="'sheet-' + verdict"
                :title="VERDICT_MARKS[verdict].label"
                :data-cy="dataTestLabel + '-Bench-SpecSheet-count-' + verdict"
            ><i class="pi" :class="VERDICT_MARKS[verdict].icon"></i><b>{{ counts[verdict] }}</b><span v-if="!folded"> {{ COUNT_WORDS[verdict][counts[verdict] === 1 ? 0 : 1] }}</span></span>
        </div>
        <span v-if="folded" class="sheet-slim-title">Spec sheet</span>

        <div v-if="!folded" class="sheet-body" :data-cy="dataTestLabel + '-Bench-SpecSheet-body'">
            <p v-if="rows.length === 0" class="sheet-note">This design states no requirements, and the last simulation found nothing to report.</p>
            <p v-if="checkError" class="sheet-note sheet-error">{{ checkError }}</p>
            <p v-if="dimensionsError" class="sheet-note sheet-error">The engine could not give the dimensions: {{ dimensionsError }}</p>
            <section v-for="group in groups" :key="group.group" class="sheet-group" :data-cy="dataTestLabel + '-Bench-SpecSheet-group-' + group.group">
                <h4 class="sheet-group-title">{{ group.title }}</h4>
                <div
                    v-for="row in group.rows"
                    :key="row.id"
                    class="sheet-row"
                    :class="'sheet-row-' + row.verdict"
                    :data-cy="dataTestLabel + '-Bench-SpecSheet-row-' + row.id"
                    :data-verdict="row.verdict"
                    :data-code="row.code ?? null"
                >
                    <i class="pi sheet-mark" :class="[VERDICT_MARKS[row.verdict].icon, 'sheet-' + row.verdict]" :title="VERDICT_MARKS[row.verdict].label"></i>
                    <div class="sheet-text">
                        <div class="sheet-name">{{ row.name }}</div>
                        <!-- One condition, said once: the first operating point in full, the others by name (their text on hover). -->
                        <div class="sheet-detail"><template v-if="row.statements[0].operatingPointName != null">{{ row.statements[0].operatingPointName }}: </template>{{ row.statements[0].message }}</div>
                        <div v-if="row.statements.length > 1" class="sheet-detail" :data-cy="dataTestLabel + '-Bench-SpecSheet-also-' + row.id">
                            Also: <span v-for="(statement, i) in row.statements.slice(1)" :key="i" class="sheet-also" :title="statement.message">{{ statement.operatingPointName ?? statement.message }}</span>
                        </div>
                    </div>
                    <div class="sheet-value" :data-cy="dataTestLabel + '-Bench-SpecSheet-value-' + row.id">{{ row.value }}</div>
                    <button
                        v-if="row.part != null && row.verdict !== 'pass' && row.verdict !== 'none'"
                        type="button"
                        class="sheet-go"
                        :data-cy="dataTestLabel + '-Bench-SpecSheet-go-' + row.id"
                        @click="$emit('goTo', row.part, row.view ?? null)"
                    >Go to {{ PART_NAMES[row.part] }}</button>
                </div>
            </section>
            <p class="sheet-foot">Every value is from the last simulation of the selected operating point; MKF judges each one.</p>
        </div>
    </aside>
</template>

<style scoped>
.sheet {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-left: 1px solid var(--p-gray-800);
    background: var(--p-dark);
    color: var(--p-white);
}
.sheet-bar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.6rem;
    border-bottom: 1px solid var(--p-gray-800);
}
.sheet-title {
    font-weight: 650;
}
.sheet-fold {
    font: inherit;
    color: var(--p-white);
    background: transparent;
    border: 1px solid var(--p-gray-700);
    border-radius: 4px;
    padding: 0.1rem 0.4rem;
    cursor: pointer;
}
.sheet-counts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    padding: 0.4rem 0.7rem;
    font-size: 0.85rem;
}
.sheet-folded .sheet-counts {
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
}
.sheet-count {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
}
.sheet-count b {
    color: var(--p-white);
}
.sheet-slim-title {
    writing-mode: vertical-rl;
    margin: 0.6rem auto;
    color: var(--p-gray-500);
}
.sheet-pass { color: var(--p-success); }
.sheet-thin { color: var(--p-warning); }
.sheet-fail { color: var(--p-danger); }
.sheet-model { color: var(--p-info); }
.sheet-none { color: var(--p-gray-500); }
.sheet-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0 0.7rem 0.7rem;
}
.sheet-group-title {
    font-size: 0.8rem;
    font-weight: 650;
    color: var(--p-gray-500);
    margin: 0.8rem 0 0.3rem;
}
.sheet-row {
    display: grid;
    grid-template-columns: 1.2rem minmax(0, 1fr) auto;
    column-gap: 0.5rem;
    align-items: start;
    padding: 0.3rem 0;
    border-bottom: 1px solid var(--p-gray-800);
}
.sheet-mark {
    margin-top: 0.15rem;
}
.sheet-name {
    font-size: 0.9rem;
}
.sheet-detail {
    font-size: 0.8rem;
    color: var(--p-gray-500);
}
.sheet-also:not(:last-child)::after {
    content: ", ";
}
.sheet-value {
    font-size: 0.9rem;
    text-align: right;
    white-space: nowrap;
}
.sheet-go {
    grid-column: 2 / 4;
    justify-self: start;
    margin-top: 0.3rem;
    font: inherit;
    font-size: 0.8rem;
    color: var(--p-white);
    background: transparent;
    border: 1px solid var(--p-gray-700);
    border-radius: 4px;
    padding: 0.1rem 0.6rem;
    cursor: pointer;
}
.sheet-note {
    font-size: 0.85rem;
    color: var(--p-gray-500);
}
.sheet-error {
    color: var(--p-danger);
}
.sheet-foot {
    font-size: 0.75rem;
    color: var(--p-gray-500);
    margin-top: 0.8rem;
}

/* On a phone the folded sheet is one line of the page, pressed anywhere to open it (ABT #3605). */
@media (max-width: 767.98px) {
    .sheet {
        position: relative;
        border-left: 0;
        border-bottom: 1px solid var(--p-gray-800);
    }
    .sheet-fold .pi {
        transform: rotate(-90deg);
    }
    .sheet-folded {
        flex-direction: row;
        align-items: center;
    }
    .sheet-folded .sheet-bar {
        order: 3;
        border-bottom: 0;
    }
    .sheet-folded .sheet-fold::after {
        content: '';
        position: absolute;
        inset: 0;
    }
    .sheet-folded .sheet-counts {
        order: 2;
        flex-direction: row;
    }
    .sheet-slim-title {
        order: 1;
        flex: 1;
        writing-mode: horizontal-tb;
        margin: 0.75rem;
        font-weight: 600;
        color: var(--p-white);
    }
}
</style>
