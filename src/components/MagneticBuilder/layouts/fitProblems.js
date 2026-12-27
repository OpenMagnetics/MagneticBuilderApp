import { waitForMkf, updateEngineSettings } from '/WebSharedComponents/assets/js/mkfRuntime.js'

/**
 * MKF's judgement of the copper that does not fit (calculate_fit_problems), with the coil wound as the drawing winds it:
 * { windingFits, copperOverlaps, turnsOutsideWindow }. Needs no simulation. Throws what the engine refuses.
 */
export async function judgeFit(magnetic, realWinding) {
    const mkf = await waitForMkf();
    if (typeof mkf.calculate_fit_problems !== 'function') {
        throw new Error('This engine cannot judge the fit (calculate_fit_problems): it needs a newer engine');
    }
    await updateEngineSettings(mkf, (settings) => {
        settings.coilUseRealWindingGeometry = realWinding;
    });
    const result = await mkf.calculate_fit_problems(JSON.stringify(magnetic));
    if (typeof result === 'string' && result.startsWith('Exception')) throw new Error(result.replace(/^Exception:\s*/, ''));
    return JSON.parse(result);
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "2 overlaps and 11 turns outside the window". */
export function fitCounts(problems) {
    return `${plural(problems.copperOverlaps.length, 'overlap', 'overlaps')} and ${plural(problems.turnsOutsideWindow.length, 'turn', 'turns')} outside the window`;
}
