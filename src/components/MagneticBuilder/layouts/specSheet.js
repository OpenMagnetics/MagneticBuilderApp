/**
 * The Build bench's spec sheet (design-flow plan 1, P3): the design's requirements as rows, each with
 * its simulated value and a verdict, and MKF's findings on the last simulation as rows of their own.
 * Every judgement is MKF's: a requirement passes or fails by its check_requirement, a finding is what
 * analyze_results returned. This module only reads them and puts them in order; pure functions of the
 * MAS, the findings and the checks, so the rows can be checked without a browser.
 *
 * A value that is not there yet (no simulation, a winding without turns) gives no verdict, never an
 * invented one; a requirement the bench does not check yet says so.
 */
import { BenchPart, BenchView } from './benchStructure.js'

/** The verdict of a row. THIN (passes, close to its limit) waits for MKF's margin verdict (ABT #2995). */
export const Verdict = Object.freeze({
    Pass: 'pass',
    Thin: 'thin',
    Fail: 'fail',
    Model: 'model',
    // The row has no verdict: no value yet, or a requirement the bench does not check.
    None: 'none',
});

/** The groups of the sheet, in the order they are shown: what needs a look first. */
export const SheetGroup = Object.freeze({
    Fails: 'fails',
    NeedsALook: 'needsALook',
    Passing: 'passing',
    NotChecked: 'notChecked',
});

export const SHEET_GROUP_TITLES = Object.freeze({
    [SheetGroup.Fails]: 'Fails',
    [SheetGroup.NeedsALook]: 'Needs a look',
    [SheetGroup.Passing]: 'Passing',
    [SheetGroup.NotChecked]: 'Not checked',
});

const GROUP_OF_VERDICT = Object.freeze({
    [Verdict.Fail]: SheetGroup.Fails,
    [Verdict.Thin]: SheetGroup.NeedsALook,
    [Verdict.Model]: SheetGroup.NeedsALook,
    [Verdict.Pass]: SheetGroup.Passing,
    [Verdict.None]: SheetGroup.NotChecked,
});

/**
 * MKF's finding codes (ResultsAnalyzer's ResultFindingCode): the row's title, its verdict and the part
 * its "Go to" opens (null: the finding is about the operating point, not a part of the magnetic).
 * FAIL: the design breaks a limit. MODEL: the numbers are outside what the model or the data covers,
 * or a limit could not be checked.
 */
export const FINDINGS = Object.freeze({
    CORE_SATURATES: { title: 'Core saturates', verdict: Verdict.Fail, part: BenchPart.Core },
    VOLT_SECOND_IMBALANCE: { title: 'Voltage not volt-second balanced', verdict: Verdict.Model, part: null },
    CORE_TEMPERATURE_ABOVE_LIMIT: { title: 'Core temperature above its limit', verdict: Verdict.Fail, part: BenchPart.Core },
    CORE_TEMPERATURE_LIMIT_NOT_STATED: { title: 'Core temperature not checked', verdict: Verdict.Model, part: BenchPart.Core },
    CORE_ABOVE_MATERIAL_DATA_LIMIT: { title: 'Core past its material data', verdict: Verdict.Model, part: BenchPart.Core },
    WINDING_TEMPERATURE_ABOVE_LIMIT: { title: 'Winding temperature above its limit', verdict: Verdict.Fail, part: BenchPart.Windings },
    WINDING_TEMPERATURE_BEYOND_INSULATION_CLASSES: { title: 'Winding hotter than any insulation allows', verdict: Verdict.Fail, part: BenchPart.Windings },
    WINDING_TEMPERATURE_LIMIT_NOT_STATED: { title: 'Winding temperature not checked', verdict: Verdict.Model, part: BenchPart.Windings },
    NO_THERMAL_OPERATING_POINT: { title: 'No thermal operating point', verdict: Verdict.Fail, part: null },
    EDGEWISE_BEND_BELOW_COATING_MANDREL: { title: 'Edgewise bend tighter than the coating allows', verdict: Verdict.Fail, part: BenchPart.Arrangement },
    LEAD_COLLIDES_WITH_TURNS: { title: 'Lead crosses a turn', verdict: Verdict.Fail, part: BenchPart.Arrangement, view: BenchView.FitProblems },
    LEAD_ROUTE_NOT_MODELLED: { title: 'Lead route not modelled in full', verdict: Verdict.Model, part: BenchPart.Arrangement },
    TURNS_OVERLAP: { title: 'Turns overlap', verdict: Verdict.Fail, part: BenchPart.Arrangement, view: BenchView.FitProblems },
    LEADS_COLLIDE: { title: 'Leads collide', verdict: Verdict.Fail, part: BenchPart.Arrangement, view: BenchView.FitProblems },
    TURNS_OUTSIDE_WINDOW: { title: 'Turns outside the window', verdict: Verdict.Fail, part: BenchPart.Arrangement, view: BenchView.FitProblems },
    TURN_RIDE_MEETS_CORE: { title: 'Turns pushed into the core', verdict: Verdict.Fail, part: BenchPart.Arrangement, view: BenchView.FitProblems },
    TURN_OUTLINES_NOT_EVALUABLE: { title: 'Turn collisions not checked', verdict: Verdict.Model, part: BenchPart.Arrangement },
    LEAD_EXIT_CLASHES: { title: 'Lead exit clashes', verdict: Verdict.Fail, part: BenchPart.Arrangement, view: BenchView.FitProblems },
    OUTSIDE_MODEL_VALIDITY: { title: 'Result outside the model', verdict: Verdict.Model, part: BenchPart.Core },
});

/** The requirement keys, in the order the sheet lists them. */
export const RequirementKey = Object.freeze({
    MagnetizingInductance: 'magnetizingInductance',
    TurnsRatio: 'turnsRatio',
    LeakageInductance: 'leakageInductance',
    MaximumDimensions: 'maximumDimensions',
    StrayCapacitance: 'strayCapacitance',
    MaximumWeight: 'maximumWeight',
    MinimumImpedance: 'minimumImpedance',
    Insulation: 'insulation',
});

const windingName = (mas, index) => mas.magnetic?.coil?.functionalDescription?.[index]?.name ?? `Winding ${index + 1}`;

/** The nominal of an engine output (a DimensionWithTolerance). The engine always gives it; a missing one throws. */
function outputNominal(dimension, what) {
    if (dimension == null) return null;
    if (typeof dimension.nominal !== 'number') {
        throw new Error(`The engine's ${what} has no nominal value`);
    }
    return dimension.nominal;
}

/** The leakage inductance of winding `windingIndex` (>= 1), from an output's winding-indexed or legacy secondaries-only list. */
function leakageOf(outputs, numberWindings, windingIndex) {
    const perWinding = outputs?.inductance?.leakageInductance?.leakageInductancePerWinding;
    if (!Array.isArray(perWinding)) return null;
    const entry = perWinding[perWinding.length === numberWindings ? windingIndex : windingIndex - 1];
    return outputNominal(entry, `leakage inductance of ${windingIndex + 1}`);
}

/**
 * The requirement rows of the design, before their checks: [{ key, index, name, part, unit, requirement,
 * value, checked }]. `requirement` is what check_requirement takes (a DimensionWithTolerance), `value` the
 * simulated number it is checked against (null when there is none yet). For the maximum dimensions,
 * `requirement` and `value` are per axis. `checked` is false for requirements the bench does not check yet.
 */
export function requirementRows(mas, operatingPointIndex, maximumDimensions) {
    const requirements = mas?.inputs?.designRequirements;
    if (requirements == null) return [];
    const outputs = mas.outputs?.[operatingPointIndex] ?? null;
    const windings = mas.magnetic?.coil?.functionalDescription ?? [];
    const rows = [];

    if (requirements.magnetizingInductance != null) {
        rows.push({
            key: RequirementKey.MagnetizingInductance, index: 0, name: 'Magnetizing inductance', part: BenchPart.Core, unit: 'H',
            requirement: requirements.magnetizingInductance, checked: true,
            value: outputNominal(outputs?.inductance?.magnetizingInductance?.magnetizingInductance, 'magnetizing inductance'),
        });
    }
    (requirements.turnsRatios ?? []).forEach((requirement, i) => {
        const primary = windings[0]?.numberTurns;
        const other = windings[i + 1]?.numberTurns;
        rows.push({
            key: RequirementKey.TurnsRatio, index: i, name: `Turns ratio, ${windingName(mas, 0)} to ${windingName(mas, i + 1)}`, part: BenchPart.Windings, unit: '',
            requirement, checked: true,
            value: primary > 0 && other > 0 ? primary / other : null,
        });
    });
    (requirements.leakageInductance ?? []).forEach((requirement, i) => {
        rows.push({
            key: RequirementKey.LeakageInductance, index: i, name: `Leakage inductance, ${windingName(mas, i + 1)}`, part: BenchPart.Arrangement, unit: 'H',
            requirement, checked: true,
            value: leakageOf(outputs, windings.length, i + 1),
        });
    });
    const box = requirements.maximumDimensions;
    if (box != null && (box.width != null || box.height != null || box.depth != null)) {
        // MKF's get_maximum_dimensions is ordered {width, height, depth}.
        const axes = ['width', 'height', 'depth'].map((axis, i) => ({ axis, limit: box[axis], value: maximumDimensions?.[i] ?? null })).filter((a) => a.limit != null);
        rows.push({
            key: RequirementKey.MaximumDimensions, index: 0, name: 'Maximum dimensions', part: BenchPart.Core, unit: 'm',
            requirement: axes.map((a) => ({ maximum: a.limit })), checked: true,
            value: maximumDimensions == null ? null : axes.map((a) => a.value),
            axes: axes.map((a) => a.axis),
        });
    }
    const notChecked = [
        [RequirementKey.StrayCapacitance, requirements.strayCapacitance?.length > 0, 'Stray capacitance'],
        [RequirementKey.MaximumWeight, requirements.maximumWeight != null, 'Maximum weight'],
        [RequirementKey.MinimumImpedance, requirements.minimumImpedance?.length > 0, 'Minimum impedance'],
        [RequirementKey.Insulation, requirements.insulation != null, 'Insulation'],
    ];
    for (const [key, present, name] of notChecked) {
        if (present) rows.push({ key, index: 0, name, part: null, unit: null, requirement: null, value: null, checked: false });
    }
    return rows;
}

/** The key a requirement row's check is remembered by: what it checks and the value it checks. */
export function checkKey(row) {
    return JSON.stringify([row.key, row.index, row.requirement, row.value]);
}

/** A requirement row's verdict from MKF's checks (`checks`: checkKey -> boolean, or an array of booleans per axis). */
export function requirementVerdict(row, checks) {
    if (!row.checked || row.value == null) return Verdict.None;
    const check = checks[checkKey(row)];
    if (check == null) return Verdict.None;
    const passes = Array.isArray(check) ? check.every(Boolean) : check;
    return passes ? Verdict.Pass : Verdict.Fail;
}

/** The finding rows: one per MKF finding, [{ code, title, verdict, part, message, operatingPointName }]. */
export function findingRows(findings, mas) {
    const multiplePoints = (mas?.inputs?.operatingPoints?.length ?? 0) > 1;
    return (findings ?? []).map((finding) => {
        const known = FINDINGS[finding.code];
        if (known == null) {
            throw new Error(`The engine returned a finding the spec sheet does not know: ${finding.code}`);
        }
        const index = finding.operatingPointIndex;
        const pointName = index == null || !multiplePoints ? null
            : finding.operatingPointName ?? mas.inputs.operatingPoints[index]?.name ?? `Operating point ${index + 1}`;
        // MKF's message opens with the point it is about; the row names it already.
        const message = finding.message.replace(/^At operating point \d+( \('[^']*'\))?(: |, )/, '');
        return { ...known, code: finding.code, message: message.charAt(0).toUpperCase() + message.slice(1), operatingPointName: pointName };
    });
}

/**
 * One row per condition (design-flow review 2026-12-22, ABT #3920): the finding rows of the same code become one row that
 * lists its operating points, [{ code, title, verdict, part, view, statements: [{ operatingPointName, message }] }].
 * A saturated core's results are outside the model by definition, and MKF says both at the same point: the first's message
 * says it already ("the results of this operating point are those of a saturated core"), so the second is not repeated.
 */
export function conditionRows(rows) {
    const saturatedPoints = new Set(rows.filter((row) => row.code === 'CORE_SATURATES').map((row) => row.operatingPointName));
    const conditions = [];
    for (const row of rows) {
        if (row.code === 'OUTSIDE_MODEL_VALIDITY' && saturatedPoints.has(row.operatingPointName)) continue;
        const statement = { operatingPointName: row.operatingPointName, message: row.message };
        const known = conditions.find((condition) => condition.code === row.code);
        if (known != null) known.statements.push(statement);
        else {
            const { operatingPointName, message, ...condition } = row;
            conditions.push({ ...condition, statements: [statement] });
        }
    }
    return conditions;
}

/** What analyze_results checks on every design, listed also when it finds nothing. */
export const EngineCheck = Object.freeze({
    Saturation: 'saturation',
    Fit: 'fit',
    Temperature: 'temperature',
});

const ENGINE_CHECKS = Object.freeze([
    {
        key: EngineCheck.Saturation, name: 'Flux density', part: BenchPart.Core, unit: 'T', passes: 'The core does not saturate',
        codes: ['CORE_SATURATES'],
    },
    {
        key: EngineCheck.Fit, name: 'Fit in the window', part: BenchPart.Arrangement, unit: null, passes: 'No turn overlaps another or leaves the window',
        codes: ['TURNS_OVERLAP', 'TURNS_OUTSIDE_WINDOW', 'TURN_OUTLINES_NOT_EVALUABLE', 'LEAD_COLLIDES_WITH_TURNS', 'LEADS_COLLIDE', 'LEAD_EXIT_CLASHES',
            'TURN_RIDE_MEETS_CORE'],
    },
    {
        key: EngineCheck.Temperature, name: 'Hottest point', part: BenchPart.Windings, unit: '\u00b0C', passes: 'Within the limits the core material and the wires state',
        codes: ['CORE_TEMPERATURE_ABOVE_LIMIT', 'CORE_TEMPERATURE_LIMIT_NOT_STATED', 'CORE_ABOVE_MATERIAL_DATA_LIMIT', 'WINDING_TEMPERATURE_ABOVE_LIMIT',
            'WINDING_TEMPERATURE_BEYOND_INSULATION_CLASSES', 'WINDING_TEMPERATURE_LIMIT_NOT_STATED', 'NO_THERMAL_OPERATING_POINT'],
    },
]);

/** The highest of a number over every operating point's outputs, or null when one of them does not have it. */
function highestOver(outputs, read) {
    const values = (outputs ?? []).map(read);
    if (values.length === 0 || values.some((value) => typeof value !== 'number')) return null;
    return Math.max(...values);
}

/**
 * The rows of the checks analyze_results made and passed: [{ key, name, part, unit, verdict, value, detail }]. A check that
 * found something has its condition's row instead. `findings` is null until MKF has answered for this design: no verdict yet.
 */
export function engineCheckRows(mas, findings) {
    const outputs = mas?.outputs ?? [];
    const values = {
        [EngineCheck.Saturation]: highestOver(outputs, (output) => {
            const peak = output?.coreLosses?.magneticFluxDensity?.processed?.peak;
            return typeof peak === 'number' ? Math.abs(peak) : null;
        }),
        [EngineCheck.Fit]: null,
        [EngineCheck.Temperature]: highestOver(outputs, (output) => output?.temperature?.maximumTemperature),
    };
    return ENGINE_CHECKS
        .filter((check) => !(findings ?? []).some((finding) => check.codes.includes(finding.code)))
        .map(({ key, name, part, unit, passes }) => {
            const answered = findings != null && (key === EngineCheck.Fit || values[key] != null);
            return { key, name, part, unit, value: answered ? values[key] : null, verdict: answered ? Verdict.Pass : Verdict.None, detail: answered ? passes : 'Checked with the next simulation' };
        });
}

/**
 * The fit row of a design that cannot be simulated yet, from MKF's calculate_fit_problems (fitProblems.js), which needs no
 * simulation. `counts` says what does not fit.
 */
export function unsimulatedFitRow(problems, counts) {
    const [check] = ENGINE_CHECKS.filter(({ key }) => key === EngineCheck.Fit);
    if (!problems.windingFits || problems.copperOverlaps.length > 0 || problems.turnsOutsideWindow.length > 0) {
        return { key: check.key, name: 'The coil does not fit', part: check.part, view: BenchView.FitProblems, verdict: Verdict.Fail, detail: counts };
    }
    return { key: check.key, name: check.name, part: check.part, view: null, verdict: Verdict.Pass, detail: check.passes };
}

/**
 * How far a requirement's value is from its nearest limit, as a share of that limit: { share, side } with side 'minimum' or
 * 'maximum', negative when the limit is broken; null with no value or no limit. For reading only: the verdict is MKF's.
 */
export function marginToLimit(requirement, value) {
    if (typeof value !== 'number' || requirement == null) return null;
    const margins = [];
    if (requirement.minimum > 0) margins.push({ share: value / requirement.minimum - 1, side: 'minimum' });
    if (requirement.maximum > 0) margins.push({ share: 1 - value / requirement.maximum, side: 'maximum' });
    if (margins.length === 0) return null;
    return margins.reduce((nearest, margin) => (margin.share < nearest.share ? margin : nearest));
}

/** The verdict counts of a set of rows: { pass, thin, fail, model }. */
export function verdictCounts(rows) {
    const counts = { [Verdict.Pass]: 0, [Verdict.Thin]: 0, [Verdict.Fail]: 0, [Verdict.Model]: 0 };
    for (const row of rows) {
        if (row.verdict in counts) counts[row.verdict] += 1;
    }
    return counts;
}

/** The rows grouped for display, groups in SheetGroup order, empty groups left out: [{ group, title, rows }]. */
export function groupRows(rows) {
    return Object.values(SheetGroup)
        .map((group) => ({ group, title: SHEET_GROUP_TITLES[group], rows: rows.filter((row) => GROUP_OF_VERDICT[row.verdict] === group) }))
        .filter((g) => g.rows.length > 0);
}

/** What the sheet's failing rows amount to, in a line: null when nothing fails. */
export function failsSentence(rows) {
    const fails = rows.filter((row) => row.verdict === Verdict.Fail);
    if (fails.length === 0) return null;
    return fails.length === 1 ? `Fails: ${fails[0].name}` : `${fails.length} things fail, first: ${fails[0].name}`;
}
