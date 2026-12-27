/**
 * The core's own material. A material list names the pieces: [drum, shell] on a semi-shielded drum, [post, cover, base]
 * on a moulded body (MKF Core::resolve_region_materials), whose body is then the second entry.
 */
export function ownMaterialIndex(functionalDescription) {
    return functionalDescription?.shape?.family === 'molded' && functionalDescription.material.length > 1 ? 1 : 0;
}

export function ownMaterial(functionalDescription) {
    const material = functionalDescription?.material;
    return Array.isArray(material) ? material[ownMaterialIndex(functionalDescription)] : material;
}

/**
 * The core's material with its own one given in full by the engine: the other pieces of a list (a drum's shell, a moulded
 * post) are kept, where the material alone replaced them all (ABT #3680).
 */
export function withOwnMaterial(functionalDescription, material) {
    if (!Array.isArray(functionalDescription.material)) return material;
    const own = ownMaterialIndex(functionalDescription);
    return functionalDescription.material.map((each, index) => (index === own ? material : each));
}

/** Families whose losses MKF prices piece by piece, each over its own section (CoreLosses). */
const PRICED_PER_PIECE = new Set(['drumSemishielded', 'molded']);

/**
 * The peak flux density the engine's core losses state, in T. Null for a core priced piece by piece when the engine states
 * none, as each piece has its own (ABT #3680); for any other core a missing one throws.
 */
export function peakFluxDensityOf(coreLosses, functionalDescription) {
    const peak = coreLosses.magneticFluxDensity?.processed?.peak;
    if (typeof peak === 'number') return peak;
    if (peak == null && PRICED_PER_PIECE.has(functionalDescription?.shape?.family)) return null;
    throw new Error("The engine's core losses have no peak flux density");
}

/** The post's material of a moulded body when it is not the body's: a material, or "air" for none. */
export const NO_MAGNETIC_MATERIAL = 'air';

export function postMaterialName(functionalDescription) {
    const material = functionalDescription?.material;
    if (functionalDescription?.shape?.family !== 'molded' || !Array.isArray(material) || material.length < 2) return null;
    return typeof material[0] === 'string' ? material[0] : material[0].name;
}
