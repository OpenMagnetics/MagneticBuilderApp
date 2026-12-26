/**
 * What the bench's 3D view shows of a magnetic (ABT #3925): its pieces with their names, the part of the structure each
 * belongs to, how far each moves when the part is pulled apart, and the losses of each turn. Pure functions, so they can
 * be checked without a browser.
 */
import { BenchPart } from './benchStructure.js'
import { ownMaterial } from '../Core/ownMaterial.js'
import { boxOf } from '/WebSharedComponents/assets/js/magneticPieces.js'

export const PieceKind = Object.freeze({
    Core: 'core',
    Shell: 'shell',
    Spacers: 'spacers',
    Bobbin: 'bobbin',
    Board: 'board',
    Turn: 'turn',
    Winding: 'winding',
});

/** The part of the structure a piece belongs to: what pressing it selects. */
export const PART_OF_KIND = Object.freeze({
    [PieceKind.Core]: BenchPart.Core,
    [PieceKind.Shell]: BenchPart.Core,
    [PieceKind.Spacers]: BenchPart.Core,
    [PieceKind.Bobbin]: BenchPart.Arrangement,
    [PieceKind.Board]: BenchPart.Arrangement,
    [PieceKind.Turn]: BenchPart.Windings,
    [PieceKind.Winding]: BenchPart.Windings,
});

const isCopper = (piece) => piece.kind === PieceKind.Turn || piece.kind === PieceKind.Winding || piece.kind === PieceKind.Board;

function boxOfAll(pieces) {
    const boxes = pieces.map((piece) => piece.box);
    return {
        min: [0, 1, 2].map((axis) => Math.min(...boxes.map((box) => box.min[axis]))),
        max: [0, 1, 2].map((axis) => Math.max(...boxes.map((box) => box.max[axis]))),
    };
}

/**
 * How far each piece moves along the part's axis (mm) when it is pulled apart in full: { key: distance }. Parts around one
 * another come off along the axis, as they are taken apart by hand: from the bottom, the lower core half, the bobbin, the
 * copper, the upper half. A core of one body stays where it is and the rest comes off above it.
 */
export function pulledApart(pieces) {
    const lower = pieces.filter((piece) => piece.kind === PieceKind.Core && piece.side !== 1);
    const upper = pieces.filter((piece) => piece.kind === PieceKind.Core && piece.side === 1);
    const stack = [
        lower,
        pieces.filter((piece) => piece.kind === PieceKind.Spacers),
        pieces.filter((piece) => piece.kind === PieceKind.Bobbin),
        pieces.filter(isCopper),
        pieces.filter((piece) => piece.kind === PieceKind.Shell),
        upper,
    ].filter((group) => group.length > 0);
    const moves = {};
    if (stack.length === 0) return moves;
    const whole = boxOfAll(pieces);
    const gap = 0.07 * (whole.max[1] - whole.min[1]);
    let top = null;
    for (const group of stack) {
        const box = boxOfAll(group);
        const move = top == null ? 0 : top + gap - box.min[1];
        for (const piece of group) moves[piece.key] = move;
        top = box.max[1] + move;
    }
    return moves;
}

const harmonics = (losses) => (losses?.lossesPerHarmonic ?? []).reduce((sum, value) => sum + value, 0);

/**
 * The losses of each turn at the operating point (W), as MKF simulated them, or null when the outputs do not have them for
 * these turns.
 */
export function lossesPerTurn(outputs, numberTurns) {
    const perTurn = outputs?.windingLosses?.windingLossesPerTurn;
    if (!Array.isArray(perTurn) || perTurn.length !== numberTurns) return null;
    return perTurn.map((element, index) => {
        const ohmic = element?.ohmicLosses?.losses;
        if (typeof ohmic !== 'number') throw new Error(`The engine's losses of turn ${index + 1} have no ohmic losses`);
        return ohmic + harmonics(element.skinEffectLosses) + harmonics(element.proximityEffectLosses);
    });
}

/** The names of the turns MKF finds overlapping another conductor or outside the window (calculate_fit_problems). */
export function failingTurns(problems) {
    if (problems == null) return new Set();
    return new Set([
        ...problems.turnsOutsideWindow.map((turn) => turn.turn),
        ...problems.copperOverlaps.flatMap((overlap) => [overlap.first, overlap.second]),
    ]);
}

/** What a piece is, in words: { name, facts }. */
export function describePiece(piece, magnetic) {
    const core = magnetic.core.functionalDescription;
    const nameOf = (value) => (typeof value === 'string' ? value : value?.name ?? null);
    if (piece.kind === PieceKind.Core) {
        const name = piece.side == null ? 'Core' : piece.side === 1 ? 'Core half, top' : 'Core half, bottom';
        return { name, facts: [[nameOf(core.shape), nameOf(ownMaterial(core))].filter(Boolean).join(', ')] };
    }
    if (piece.kind === PieceKind.Turn) {
        const { turnsDescription, functionalDescription } = magnetic.coil;
        const turn = turnsDescription[piece.turn];
        const ofWinding = turnsDescription.filter((other) => other.winding === turn.winding);
        const layers = [...new Set(ofWinding.map((other) => other.layer))];
        const winding = functionalDescription.find((other) => other.name === turn.winding);
        const facts = [nameOf(winding?.wire)];
        if (turn.layer != null) facts.push(`Layer ${layers.indexOf(turn.layer) + 1} of ${layers.length}`);
        if ((winding?.numberParallels ?? 1) > 1) facts.push(`Parallel ${turn.parallel + 1} of ${winding.numberParallels}`);
        const sameParallel = ofWinding.filter((other) => other.parallel === turn.parallel);
        return { name: `${turn.winding}, turn ${sameParallel.indexOf(turn) + 1}`, facts: facts.filter(Boolean) };
    }
    if (piece.kind === PieceKind.Winding) {
        const windings = magnetic.coil.functionalDescription;
        return { name: windings.length === 1 ? windings[0].name : 'Windings', facts: windings.map((winding) => `${winding.name}: ${winding.numberTurns} turns`) };
    }
    return { name: { [PieceKind.Shell]: 'Shield', [PieceKind.Spacers]: 'Gap spacers', [PieceKind.Bobbin]: 'Bobbin', [PieceKind.Board]: 'Board' }[piece.kind], facts: [] };
}

export function withBox(piece) {
    return { ...piece, box: boxOf(piece.positions) };
}
