// What the panels say about a winding that does not fit, from calculate_filling_factor's answer (MKF decides; nothing
// is judged here). The message names the number that is over and prints it with the digits that show it is over
// (ABT #3527: "fill factor above 100 %" stood next to "100 %").

// The factor that limits sections stacked along this orientation.
const STACKING_FACTOR = { contiguous: 'contiguousFillingFactor', overlapping: 'overlappingFillingFactor' };

export function windingDoesNotFit(fillingFactors, sectionsOrientation) {
    if (fillingFactors == null) return false;
    // ABT #245: the engine decides this and reports it as windingFits, so areaFillingFactor can be the true area fraction.
    if (fillingFactors.windingFits != null) return !fillingFactors.windingFits;
    // Older embedded engines (consumer apps ship their own WASM) do not send windingFits: the pre-#245 test, same verdict.
    return fillingFactors.areaFillingFactor > 1 || fillingFactors[STACKING_FACTOR[sectionsOrientation]] > 1;
}

// A factor over 1 as a percentage that reads over 100: 1.0083 is "100.8", 1.0004 is "100.04". Null when it is not over.
export function overfillPercent(factor) {
    if (!(factor > 1)) return null;
    for (let decimals = 1; decimals <= 12; decimals++) {
        const percent = Number((factor * 100).toFixed(decimals));
        if (percent > 100) return String(percent);
    }
    return null;
}

// The overfilled factor's text for its own cell, so the cell and the message print the same number; null when the winding
// fits, which leaves the cell its usual rounding.
export function overfilledCellText(fillingFactors, sectionsOrientation, factorName) {
    return windingDoesNotFit(fillingFactors, sectionsOrientation) ? overfillPercent(fillingFactors[factorName]) : null;
}

// stackingLabel: what the sections stack along in this window ("height", "angle", "width", "radial height").
export function windingDoesNotFitMessage(fillingFactors, sectionsOrientation, stackingLabel) {
    const reasons = [];
    const stacking = overfillPercent(fillingFactors[STACKING_FACTOR[sectionsOrientation]]);
    if (stacking != null) reasons.push(`it takes ${stacking} % of the window ${stackingLabel}`);
    const layer = overfillPercent(fillingFactors.maxLayerFillingFactor);
    if (layer != null) reasons.push(`its fullest layer is filled to ${layer} %`);
    const area = overfillPercent(fillingFactors.areaFillingFactor);
    if (area != null) reasons.push(`it takes ${area} % of the window area`);
    const why = reasons.length == 0 ? '' : `: ${reasons.join(', and ')}`;
    return `Winding does not fit this core${why}. Advise a new wire or pick a larger core.`;
}
