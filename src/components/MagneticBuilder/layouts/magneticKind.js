/**
 * The kind of magnetic (design-flow plan 1, P5; Alf's approved proposal, "Kinds of magnetic"): one
 * selector that decides which cores Build offers and what its parts are called, so nobody is asked for
 * a gap on a toroid or a drum.
 *
 * A kind is a group of MAS shape families. Which core type a family is built as is MKF's rule
 * (core_type_for_shape_family, asked through the task queue); the kinds follow it, and split it only
 * where the proposal does by family: planar families out of the two-piece sets, drum-and-ring families
 * out of the pieces closed by a plate. A family that fits no kind throws: the table is to be extended,
 * never guessed.
 */

export const MagneticKind = Object.freeze({
    TwoPieceSet: 'twoPieceSet',
    Toroid: 'toroid',
    Drum: 'drum',
    DrumAndRing: 'drumAndRing',
    Moulded: 'moulded',
    Planar: 'planar',
});

// MAS core types (coreFunctionalDescription.type), as MKF answers them.
const CoreType = Object.freeze({
    TwoPieceSet: 'twoPieceSet',
    PieceAndPlate: 'pieceAndPlate',
    Toroidal: 'toroidal',
    ClosedShape: 'closedShape',
    OpenShape: 'openShape',
});

const PLANAR_FAMILIES = new Set(['planarE', 'planarER', 'planarEL']);
const DRUM_AND_RING_FAMILIES = new Set(['drumRing', 'drumSemishielded', 'drumPlate']);

/**
 * Each kind: its title, what is particular about it (shown in the Change window), and the titles of the
 * bench's parts. `gap` says whether the core's part states a gap (a toroid, drum or moulded body has none
 * to set). The bench's parts are the same three for every kind: their editors also drive the winding and
 * the simulation, so the kind names them, it does not remove them.
 */
export const KINDS = Object.freeze({
    [MagneticKind.TwoPieceSet]: {
        title: 'Two-piece set',
        particular: 'The gap sets the inductance.',
        parts: { core: 'Core and gap', windings: 'Windings and wires', arrangement: 'Arrangement and insulation' },
        gap: true,
    },
    [MagneticKind.Toroid]: {
        title: 'Toroid',
        particular: 'No gap and no bobbin; sections are shares of the ring.',
        parts: { core: 'Core', windings: 'Windings and wires', arrangement: 'Arrangement around the ring' },
        gap: false,
    },
    [MagneticKind.Drum]: {
        title: 'Drum',
        particular: 'No gap to set: the flux closes through the air.',
        parts: { core: 'Core', windings: 'Winding and wire', arrangement: 'Arrangement on the post' },
        gap: false,
    },
    [MagneticKind.DrumAndRing]: {
        title: 'Drum and ring',
        particular: 'Two pieces with their own materials; the separation between flange and ring is the gap.',
        parts: { core: 'Drum and ring', windings: 'Winding and wire', arrangement: 'Arrangement on the post' },
        gap: true,
    },
    [MagneticKind.Moulded]: {
        title: 'Moulded',
        particular: 'Each part of the body has its own material; no bobbin, no gap.',
        parts: { core: 'Body', windings: 'Embedded coil and wire', arrangement: 'Arrangement in the body' },
        gap: false,
    },
    [MagneticKind.Planar]: {
        title: 'Planar',
        particular: 'The windings are tracks on a board between the core halves.',
        parts: { core: 'Core and gap', windings: 'Windings', arrangement: 'Board and layers' },
        gap: true,
    },
});

/** The parts' titles when no kind is known yet (no core and none chosen). */
export const NO_KIND_PARTS = Object.freeze({ core: 'Core', windings: 'Windings and wires', arrangement: 'Arrangement and insulation' });

/** The kind of a shape family, given the core type MKF builds it as. Throws on a family no kind holds. */
export function kindOfFamily(family, coreType) {
    if (PLANAR_FAMILIES.has(family)) {
        if (coreType !== CoreType.TwoPieceSet) throw new Error(`MKF builds the planar family '${family}' as '${coreType}', not as a two-piece set`);
        return MagneticKind.Planar;
    }
    if (DRUM_AND_RING_FAMILIES.has(family)) {
        if (coreType !== CoreType.PieceAndPlate) throw new Error(`MKF builds the drum family '${family}' as '${coreType}', not as a piece and plate`);
        return MagneticKind.DrumAndRing;
    }
    switch (coreType) {
        case CoreType.TwoPieceSet:
        case CoreType.PieceAndPlate:
            return MagneticKind.TwoPieceSet;
        case CoreType.Toroidal:
            return MagneticKind.Toroid;
        case CoreType.OpenShape:
            return MagneticKind.Drum;
        case CoreType.ClosedShape:
            return MagneticKind.Moulded;
        default:
            throw new Error(`The shape family '${family}' has a core type no kind of magnetic holds: '${coreType}'`);
    }
}

/** The kind of the design's core, from its shape family and the core type MKF set; null when it has no core shape yet. */
export function kindOfCore(mas) {
    const description = mas?.magnetic?.core?.functionalDescription;
    const family = description?.shape?.family;
    if (family == null) return null;
    if (description.type == null) throw new Error(`The core of shape family '${family}' has no core type`);
    return kindOfFamily(family, description.type);
}
