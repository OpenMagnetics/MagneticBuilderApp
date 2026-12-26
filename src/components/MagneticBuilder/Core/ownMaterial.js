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

/** The post's material of a moulded body when it is not the body's: a material, or "air" for none. */
export const NO_MAGNETIC_MATERIAL = 'air';

export function postMaterialName(functionalDescription) {
    const material = functionalDescription?.material;
    if (functionalDescription?.shape?.family !== 'molded' || !Array.isArray(material) || material.length < 2) return null;
    return typeof material[0] === 'string' ? material[0] : material[0].name;
}
