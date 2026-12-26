/**
 * The core families MAS has no catalogue shapes for (rod, h, molded): on the Build bench their core is given by
 * its dimensions, typed in the core part (ABT #3679, Alf 2026-12-26).
 *
 * Which dimensions a family has is the engine's answer (get_shape_family_dimensions); this file only names them, in
 * the order they are asked for. A dimension the engine asks for that has no name here is an error, never skipped.
 */
import { formatDimension, removeTrailingZeroes } from '/WebSharedComponents/assets/js/utils.js'

/**
 * dimensions: letter (MAS) -> name, what it is, and whether it may be left empty (the core then has none).
 * derived: a letter that follows from others and is shown instead of asked. MKF: a drum's D + E + F is its height B.
 * notOffered: letters MKF can also build with that the configurator does not ask for (Alf approved the list of boxes).
 * powder: the body is pressed from powder, so only powder materials are offered.
 */
export const CONFIGURABLE_SHAPES = Object.freeze({
    rod: {
        title: 'Rod',
        dimensions: {
            A: { name: 'Rod Diameter', tooltip: 'Outer diameter of the rod' },
            B: { name: 'Rod Length', tooltip: 'Length of the rod, along the winding' },
            H: { name: 'Bore Diameter', tooltip: 'Diameter of the hole along the rod. Leave it empty for a solid rod', optional: true },
        },
        nameSizes: ['A', 'B'],
    },
    h: {
        title: 'H',
        dimensions: {
            A: { name: 'Flange Diameter', tooltip: 'Outer diameter of the two flanges' },
            C: { name: 'Post Diameter', tooltip: 'Diameter of the post the wire is wound on' },
            D: { name: 'Top Flange Thickness', tooltip: 'Thickness of the flange above the winding' },
            E: { name: 'Winding Height', tooltip: 'Height between the two flanges, where the wire goes' },
            F: { name: 'Bottom Flange Thickness', tooltip: 'Thickness of the flange below the winding' },
        },
        derived: { B: { name: 'Total Height', sumOf: ['D', 'E', 'F'] } },
        nameSizes: ['A', 'B'],
    },
    molded: {
        title: 'Moulded',
        dimensions: {
            A: { name: 'Body Length', tooltip: 'Length of the pressed body' },
            C: { name: 'Body Width', tooltip: 'Width of the pressed body, across the drawing' },
            B: { name: 'Body Height', tooltip: 'Height of the pressed body' },
            E: { name: 'Coil Space Outer Diameter', tooltip: 'Outer diameter of the space the coil takes inside the body' },
            F: { name: 'Post Diameter', tooltip: 'Diameter of the post inside the coil' },
            D: { name: 'Coil Space Height', tooltip: 'Height of the space the coil takes inside the body' },
        },
        nameSizes: ['A', 'C', 'B'],
        powder: true,
    },
});

export function isConfigurableFamily(family) {
    return family != null && Object.hasOwn(CONFIGURABLE_SHAPES, family);
}

/**
 * The family a MAS shape is given by dimensions in, or null when it is a catalogue one. MKF treats an h as a drum under
 * another name and writes "drum" back (canonical_core_shape_family), so a custom drum with an h's dimensions is one.
 */
export function configurableFamilyOf(shape) {
    if (shape == null || typeof shape === 'string') return null;
    if (isConfigurableFamily(shape.family)) return shape.family;
    if (shape.family !== 'drum' || shape.type !== 'custom') return null;
    const { dimensions, derived } = CONFIGURABLE_SHAPES.h;
    const letters = Object.keys(shape.dimensions ?? {});
    const inH = letters.every((letter) => letter in dimensions || letter in derived);
    return inH && Object.keys(dimensions).every((letter) => letters.includes(letter)) ? 'h' : null;
}

/** Throws when the engine's letters for the family are not exactly the ones named here. */
export function checkEngineDimensions(family, letters) {
    const { dimensions, derived = {}, notOffered = [] } = CONFIGURABLE_SHAPES[family];
    const named = [...Object.keys(dimensions), ...Object.keys(derived), ...notOffered];
    const unnamed = letters.filter((letter) => !named.includes(letter));
    const unknown = named.filter((letter) => !letters.includes(letter));
    if (unnamed.length > 0 || unknown.length > 0) {
        throw new Error(`The engine's dimensions of a ${family} core (${letters.join(', ')}) are not the ones the builder names (${named.join(', ')})`);
    }
}

/** The names of the dimensions still to be typed. */
export function missingDimensions(family, values) {
    return Object.entries(CONFIGURABLE_SHAPES[family].dimensions)
        .filter(([letter, { optional }]) => !optional && values[letter] == null)
        .map(([, { name }]) => name);
}

/** The derived dimensions, once what they follow from is typed: { letter: metres }. */
export function derivedDimensions(family, values) {
    return Object.fromEntries(Object.entries(CONFIGURABLE_SHAPES[family].derived ?? {})
        .filter(([, { sumOf }]) => sumOf.every((letter) => values[letter] != null))
        .map(([letter, { sumOf }]) => [letter, sumOf.reduce((sum, each) => sum + values[each], 0)]));
}

export function lengthText(metres) {
    const { label, unit } = formatDimension(metres);
    return `${removeTrailingZeroes(label, 3)} ${unit}`;
}

/** The MAS shape of the typed dimensions. Its core type and magnetic circuit follow the family (checkAndFixMas). */
export function configuredShape(family, values) {
    const all = { ...values, ...derivedDimensions(family, values) };
    const { title, nameSizes } = CONFIGURABLE_SHAPES[family];
    const millimetres = (letter) => Number((all[letter] * 1000).toPrecision(4));
    return {
        family,
        type: 'custom',
        name: `${title} ${nameSizes.map(millimetres).join(' × ')} mm`,
        dimensions: Object.fromEntries(Object.entries(all).filter(([, value]) => value != null).map(([letter, nominal]) => [letter, { nominal }])),
    };
}
