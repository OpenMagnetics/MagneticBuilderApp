/**
 * The Build bench's structure: the parts of the magnetic, each with a one-line summary of what is set
 * (design-flow redesign, Build stage). Pure functions of the MAS, so the summaries can be checked
 * without a browser.
 *
 * A part that is not set says so ("not set"); nothing here invents a value for a missing field. The kind
 * of magnetic (magneticKind.js) names the parts and says whether the core states a gap.
 */
import { KINDS, NO_KIND_PARTS } from './magneticKind.js'
import { ownMaterial } from '../Core/ownMaterial.js'
import { ShellStatus, shellMaterialNameOf, shellStatusOf } from '../Core/shellMaterial.js'

/** The parts the bench shows, in order. Each has its editor in the layout. */
export const BenchPart = Object.freeze({
    Core: 'core',
    Windings: 'windings',
    Arrangement: 'arrangement',
});

// What the bench shows with a part when a finding sends the reader there (design-flow P10): the fit problems for a
// finding about copper that does not fit.
export const BenchView = Object.freeze({
    FitProblems: 'fitProblems',
});

/** What keeps a design from being simulated: nothing is asked of the engine until it is given. */
export const SimulationNeeds = Object.freeze({
    OperatingPoint: 'operatingPoint',
    ShellMaterial: 'shellMaterial',
});

/** What the design lacks to be simulated (SimulationNeeds), or null. */
export function simulationNeedOf(mas) {
    if (!(mas?.inputs?.operatingPoints?.length > 0)) return SimulationNeeds.OperatingPoint;
    const shell = shellStatusOf(mas.magnetic?.core?.functionalDescription);
    return shell === ShellStatus.Missing || shell === ShellStatus.Incomplete ? SimulationNeeds.ShellMaterial : null;
}

// MAS gap types by the names the builder's gap editor shows.
const GAP_TYPE_NAMES = { subtractive: 'ground', additive: 'spacer', residual: 'residual' };
const gapTypeName = (type) => {
    if (!(type in GAP_TYPE_NAMES)) throw new Error(`Unknown MAS gap type '${type}'`);
    return GAP_TYPE_NAMES[type];
};

const nameOf = (value) => (typeof value === 'string' ? value : value?.name ?? null);
// The builder's own rule for a part that is not chosen yet (MagneticBuilder.vue, getIncompleteInputReasons):
// no value, an empty name, or the "Dummy" placeholder the builder writes until one is chosen.
const NOT_CHOSEN = new Set([null, '', 'Dummy']);
const chosenName = (value) => {
    const name = nameOf(value);
    return NOT_CHOSEN.has(name) ? null : name;
};
const mm = (metres) => `${Number((metres * 1000).toPrecision(3))} mm`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "Ground gap, 1.2 mm", "3 ground gaps, 0.4 mm each" or "No gap". */
export function gapSummary(gapping) {
    if (!Array.isArray(gapping)) return null;
    const gaps = gapping.filter((gap) => gap.type !== 'residual');
    if (gaps.length === 0) return 'No gap';
    const types = [...new Set(gaps.map((gap) => gapTypeName(gap.type)))];
    const lengths = [...new Set(gaps.map((gap) => gap.length))];
    const type = types.length === 1 ? types[0] : 'mixed';
    if (gaps.length === 1) return `${type[0].toUpperCase()}${type.slice(1)} gap, ${mm(gaps[0].length)}`;
    return `${gaps.length} ${type} gaps, ${lengths.length === 1 ? `${mm(lengths[0])} each` : 'different lengths'}`;
}

export function coreSummary(mas, showsGap) {
    const core = mas?.magnetic?.core?.functionalDescription;
    const shape = chosenName(core?.shape);
    if (shape == null) return { set: false, lines: ['not set'] };
    const material = chosenName(ownMaterial(core));
    const stacks = core.numberStacks ?? 1;
    const lines = [`${shape}, ${material ?? 'no material'}${stacks > 1 ? `, ${stacks} stacks` : ''}`];
    // A semi-shielded drum has a cast shell where others have a gap (ABT #3680).
    const shell = shellStatusOf(core);
    if (shell !== ShellStatus.NotNeeded) {
        lines.push({
            [ShellStatus.Missing]: 'no shell material',
            [ShellStatus.Incomplete]: 'shell material not finished',
            [ShellStatus.Given]: `Shell: ${shellMaterialNameOf(core)}`,
        }[shell]);
        return { set: material != null && shell === ShellStatus.Given, needsShell: material != null && shell !== ShellStatus.Given, lines };
    }
    const gap = showsGap ? gapSummary(core.gapping) : null;
    if (gap != null) lines.push(gap);
    return { set: material != null, lines };
}

/** A wire that is not a catalogue one, by its dimensions: "litz 8 x 0.1 mm", "rectangular 2 x 1 mm". */
function wireByDimensions(wire) {
    const nominal = (dimension) => dimension?.nominal ?? dimension ?? null;
    if (wire.type === 'litz') {
        const strand = typeof wire.strand === 'string' ? wire.strand : wire.strand?.standardName ?? null;
        return strand == null ? 'litz wire' : `litz ${wire.numberConductors} x ${strand}`;
    }
    if (wire.type === 'round') return wire.standardName == null ? 'round wire' : `round ${wire.standardName}`;
    const width = nominal(wire.conductingWidth);
    const height = nominal(wire.conductingHeight);
    return typeof width !== 'number' || typeof height !== 'number' ? `${wire.type} wire` : `${wire.type} ${Number((width * 1000).toPrecision(3))} x ${mm(height)}`;
}

/** One entry per winding: its name, turns and parallels, and its wire. */
export function windingSummaries(mas) {
    const windings = mas?.magnetic?.coil?.functionalDescription;
    if (!Array.isArray(windings) || windings.length === 0) return [];
    return windings.map((winding, index) => {
        const wire = winding.wire;
        const wireName = chosenName(wire) ?? (wire != null && typeof wire === 'object' && wire.type ? wireByDimensions(wire) : null);
        return {
            index,
            name: winding.name ?? `Winding ${index + 1}`,
            turns: `${plural(winding.numberTurns, 'turn', 'turns')}, ${plural(winding.numberParallels, 'parallel', 'parallels')}`,
            wire: wireName ?? 'no wire',
        };
    });
}

export function windingsSummary(mas) {
    const windings = windingSummaries(mas);
    if (windings.length === 0) return { set: false, lines: ['not set'] };
    return { set: windings.every((w) => w.wire !== 'no wire'), lines: windings.map((w) => `${w.name}: ${w.turns}, ${w.wire}`) };
}

export function arrangementSummary(mas) {
    const coil = mas?.magnetic?.coil;
    if (coil?.turnsDescription == null) return { set: false, lines: ['not wound yet'] };
    const sections = (coil.sectionsDescription ?? []).filter((s) => s.type === 'conduction').length;
    const layers = (coil.layersDescription ?? []).filter((l) => l.type === 'conduction').length;
    return { set: true, lines: [`${plural(sections, 'section', 'sections')}, ${plural(layers, 'layer', 'layers')}, ${plural(coil.turnsDescription.length, 'turn', 'turns')} placed`] };
}

/** The bench's structure for a kind of magnetic (null: none known yet): [{ part, title, set, lines }]. */
export function benchStructure(mas, kind) {
    if (kind != null && !(kind in KINDS)) throw new Error(`Unknown kind of magnetic '${kind}'`);
    const titles = kind == null ? NO_KIND_PARTS : KINDS[kind].parts;
    const showsGap = kind == null ? true : KINDS[kind].gap;
    return [
        { part: BenchPart.Core, title: titles.core, ...coreSummary(mas, showsGap) },
        { part: BenchPart.Windings, title: titles.windings, ...windingsSummary(mas) },
        { part: BenchPart.Arrangement, title: titles.arrangement, ...arrangementSummary(mas) },
    ];
}
