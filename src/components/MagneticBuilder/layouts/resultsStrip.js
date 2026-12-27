/**
 * The Build bench's results strip (design-flow plan 1, P4; asked for by Marina on 2026-12-01): the
 * numbers a designer watches on every change, always in the same place under the drawing, read only.
 *
 * Every number is MKF's: the last simulation's outputs for the operating point shown, MKF's findings on
 * them and MKF's box of the finished part. This module only picks them out and marks them the way Core
 * Info and the Summary do: a core MKF found saturating has its inductance and losses in the danger
 * colour with the finding on hover, and a core MKF held at its material's data limit shows the losses
 * just before the hold, in the danger colour, with the hold on hover (describeCoreHold, Alf 2026-11-20).
 *
 * A number that is not there yet gives an empty cell, never an invented one. Pure functions of the MAS,
 * the findings and the box, so the cells can be checked without a browser.
 */
import { describeCoreHold } from '../coreHold.js'
import { peakFluxDensityOf } from '../Core/ownMaterial.js'

/** The cells of the strip, in the order they are shown. */
export const ResultCell = Object.freeze({
    MagnetizingInductance: 'magnetizingInductance',
    LeakageInductance: 'leakageInductance',
    PeakFluxDensity: 'peakFluxDensity',
    CoreLosses: 'coreLosses',
    WindingLosses: 'windingLosses',
    TotalLosses: 'totalLosses',
    LossDensity: 'lossDensity',
    HottestPoint: 'hottestPoint',
});

/** The quantity a cell holds, which decides how it is written. */
export const ResultQuantity = Object.freeze({
    Inductance: 'inductance',
    FluxDensity: 'fluxDensity',
    Power: 'power',
    // W/cm³, as Marina asked for it.
    PowerDensity: 'powerDensity',
    Temperature: 'temperature',
});

const TITLES = Object.freeze({
    [ResultCell.MagnetizingInductance]: 'Magnetizing inductance',
    [ResultCell.LeakageInductance]: 'Leakage inductance',
    [ResultCell.PeakFluxDensity]: 'Peak flux density',
    [ResultCell.CoreLosses]: 'Core losses',
    [ResultCell.WindingLosses]: 'Winding losses',
    [ResultCell.TotalLosses]: 'Total losses',
    [ResultCell.LossDensity]: 'Loss density',
    [ResultCell.HottestPoint]: 'Hottest point',
});

// MKF's findings that put a cell in the danger colour (ResultsAnalyzer's ResultFindingCode).
const DANGER_FINDINGS = Object.freeze({
    [ResultCell.MagnetizingInductance]: ['CORE_SATURATES'],
    [ResultCell.PeakFluxDensity]: ['CORE_SATURATES'],
    [ResultCell.CoreLosses]: ['CORE_SATURATES'],
    [ResultCell.WindingLosses]: ['WINDING_TEMPERATURE_BEYOND_INSULATION_CLASSES'],
    [ResultCell.TotalLosses]: ['CORE_SATURATES', 'WINDING_TEMPERATURE_BEYOND_INSULATION_CLASSES'],
    [ResultCell.HottestPoint]: ['WINDING_TEMPERATURE_BEYOND_INSULATION_CLASSES', 'CORE_TEMPERATURE_ABOVE_LIMIT', 'WINDING_TEMPERATURE_ABOVE_LIMIT'],
});

/** A number the engine gives as a DimensionWithTolerance. A missing nominal on a present output throws. */
function nominalOf(dimension, what) {
    if (dimension == null) return null;
    if (typeof dimension.nominal !== 'number') throw new Error(`The engine's ${what} has no nominal value`);
    return dimension.nominal;
}

/** The ambient the hottest point was computed with, which the operating point always states. */
function ambientOf(mas, operatingPointIndex) {
    const ambient = mas.inputs?.operatingPoints?.[operatingPointIndex]?.conditions?.ambientTemperature;
    if (typeof ambient !== 'number') throw new Error(`Operating point ${operatingPointIndex + 1} states no ambient temperature`);
    return ambient;
}

function sum(values) {
    return values.reduce((a, b) => a + b, 0);
}

/** One winding's losses from the engine's per-winding breakdown: { dc, ac } in W. */
function windingLossesOf(element, name) {
    const dc = element?.ohmicLosses?.losses;
    if (typeof dc !== 'number') throw new Error(`The engine's winding losses of ${name} have no ohmic losses`);
    const harmonics = (losses) => sum(losses?.lossesPerHarmonic ?? []);
    return { dc, ac: harmonics(element.skinEffectLosses) + harmonics(element.proximityEffectLosses) };
}

/**
 * The cells: [{ key, title, quantity, value, parts, note, ambient, danger }]. `value` is the number in SI (null
 * when there is none yet), `parts` the split shown on hover ([{ name, value }], same quantity), `note`
 * a sentence shown on hover, `ambient` the ambient (°C) a temperature is told apart from its rise with, `danger` the reason the value is in the danger colour (null when it is not).
 *
 * `findings` are MKF's findings on the last simulation; `maximumDimensions` MKF's box of the finished part,
 * [width, height, depth] in m (null until known). `outputsState` says whether mas.outputs are this design's
 * ('current'), an earlier state's with a new simulation on its way ('simulating', shown dimmed by the
 * caller) or an earlier state's with none coming ('stale': nothing is shown). `lossesBeforeHold` are the core losses, in
 * W, just before MKF held the core (the simulation says so by a finding, without them); null until known.
 */
export function resultCells(mas, operatingPointIndex, findings, maximumDimensions, outputsState, lossesBeforeHold = null) {
    if (!['current', 'simulating', 'stale'].includes(outputsState)) throw new Error(`Unknown outputs state '${outputsState}'`);
    const outputs = outputsState === 'stale' ? null : mas?.outputs?.[operatingPointIndex] ?? null;
    // Findings are on the simulation they came with: only a current one marks a cell.
    if (outputsState !== 'current') findings = [];
    const windings = mas?.magnetic?.coil?.functionalDescription ?? [];
    const here = (findings ?? []).filter((f) => f.operatingPointIndex == null || f.operatingPointIndex === operatingPointIndex);
    const dangerOf = (key) => here.find((f) => (DANGER_FINDINGS[key] ?? []).includes(f.code))?.message ?? null;
    const cell = (key, quantity, value, extra = {}) => ({
        key, title: TITLES[key], quantity, value, parts: [], note: null, ambient: null, danger: value == null ? null : dangerOf(key), ...extra,
    });

    const cells = [];
    cells.push(cell(ResultCell.MagnetizingInductance, ResultQuantity.Inductance,
        nominalOf(outputs?.inductance?.magnetizingInductance?.magnetizingInductance, 'magnetizing inductance')));

    if (windings.length > 1) {
        const perWinding = outputs?.inductance?.leakageInductance?.leakageInductancePerWinding;
        // The engine lists one entry per winding (the primary's own first) or, in older outputs, one per secondary.
        const offset = Array.isArray(perWinding) && perWinding.length === windings.length ? 0 : -1;
        const parts = Array.isArray(perWinding)
            ? windings.slice(1).map((winding, i) => ({ name: winding.name, value: nominalOf(perWinding[i + 1 + offset], `leakage inductance of ${winding.name}`) }))
            : [];
        cells.push(cell(ResultCell.LeakageInductance, ResultQuantity.Inductance, parts[0]?.value ?? null, {
            parts: parts.length > 1 ? parts : [],
            // MKF's leakage of each winding is the pair's, the primary and that winding, referred to the primary.
            note: parts.length === 0 ? null : parts.length > 1
                ? `Each between ${windings[0].name} and that winding, referred to ${windings[0].name}; the first is shown`
                : `Between ${windings[0].name} and ${windings[1].name}, referred to ${windings[0].name}`,
        }));
    }

    const coreLosses = outputs?.coreLosses ?? null;
    // The engine says that it held the core with the losses, or, for a simulation, by a finding on it.
    const heldFinding = here.find((f) => f.code === 'CORE_ABOVE_MATERIAL_DATA_LIMIT') ?? null;
    const hold = describeCoreHold(coreLosses) ?? (heldFinding == null ? null : { full: heldFinding.message, lossesBeforeHold });
    // On a held core the flux is computed on a core that has lost its permeability, far below the design's: not shown.
    let peak = null;
    if (coreLosses != null && hold == null) peak = peakFluxDensityOf(coreLosses, mas.magnetic.core.functionalDescription);
    const peakCell = cell(ResultCell.PeakFluxDensity, ResultQuantity.FluxDensity, peak, {
        note: peak != null ? 'In the core, the bias of a direct current included'
            : coreLosses != null && hold == null ? 'The engine states none for this core: its pieces have different sections, each with its own flux density' : null,
    });
    if (hold != null) peakCell.danger = hold.full;
    cells.push(peakCell);
    let core = null;
    if (hold != null) core = hold.lossesBeforeHold;
    else if (coreLosses != null) {
        if (typeof coreLosses.coreLosses !== 'number') throw new Error('The engine\'s core losses have no value');
        core = coreLosses.coreLosses;
    }
    const coreParts = hold == null && typeof coreLosses?.hysteresisCoreLosses === 'number' && typeof coreLosses?.eddyCurrentCoreLosses === 'number'
        ? [{ name: 'Hysteresis', value: coreLosses.hysteresisCoreLosses }, { name: 'Eddy currents', value: coreLosses.eddyCurrentCoreLosses }]
        : [];
    const coreCell = cell(ResultCell.CoreLosses, ResultQuantity.Power, core, { parts: coreParts });
    if (hold != null) coreCell.danger = hold.full;
    cells.push(coreCell);

    const windingLosses = outputs?.windingLosses ?? null;
    let winding = null;
    let windingParts = [];
    if (windingLosses != null) {
        if (typeof windingLosses.windingLosses !== 'number') throw new Error('The engine\'s winding losses have no value');
        winding = windingLosses.windingLosses;
        const perWinding = windingLosses.windingLossesPerWinding ?? [];
        if (perWinding.length > 1) {
            windingParts = perWinding.map((element, i) => {
                const { dc, ac } = windingLossesOf(element, windings[i]?.name ?? element.name);
                return { name: windings[i]?.name ?? element.name, value: dc + ac };
            });
        }
        else if (perWinding.length === 1) {
            const { dc, ac } = windingLossesOf(perWinding[0], windings[0]?.name ?? perWinding[0].name);
            windingParts = [{ name: 'DC', value: dc }, { name: 'Skin and proximity', value: ac }];
        }
    }
    cells.push(cell(ResultCell.WindingLosses, ResultQuantity.Power, winding, { parts: windingParts }));

    const total = core != null && winding != null ? core + winding : null;
    const totalCell = cell(ResultCell.TotalLosses, ResultQuantity.Power, total);
    if (hold != null && total != null) totalCell.danger = hold.full;
    cells.push(totalCell);

    const box = Array.isArray(maximumDimensions) && maximumDimensions.length === 3 ? maximumDimensions[0] * maximumDimensions[1] * maximumDimensions[2] : null;
    const density = total != null && box != null && box > 0 ? total / box / 1e6 : null;
    const densityCell = cell(ResultCell.LossDensity, ResultQuantity.PowerDensity, density, {
        note: density == null ? null : `Total losses over the ${Number((box * 1e6).toPrecision(3))} cm³ box of the finished part`,
    });
    if (hold != null && density != null) densityCell.danger = hold.full;
    cells.push(densityCell);

    const temperature = outputs?.temperature ?? null;
    if (temperature != null && typeof temperature.maximumTemperature !== 'number') throw new Error('The engine\'s temperature has no maximum');
    const hottestCell = cell(ResultCell.HottestPoint, ResultQuantity.Temperature, temperature?.maximumTemperature ?? null, {
        note: temperature == null ? null : 'The temperature of the hottest point of the part: the ambient plus its rise',
        ambient: temperature == null ? null : ambientOf(mas, operatingPointIndex),
    });
    if (hold != null && hottestCell.value != null) hottestCell.danger = hold.full;
    cells.push(hottestCell);
    return cells;
}
