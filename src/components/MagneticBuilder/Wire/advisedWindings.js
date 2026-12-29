/**
 * What the wire adviser answers, put on the design as it is NOW (ABT #3862).
 *
 * The adviser works on the windings it was given; the user can go on editing while it runs. A field takes the
 * advised value only when the design still holds the value the adviser was given; what was edited since stays.
 *
 * `edited` says whether anything was kept: the layout the adviser wound is then not this coil's, so the coil must be
 * wound again. Returns null when the windings themselves are others (added, removed, renamed, another design): the
 * answer is not about them.
 */
const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);

export function mergeAdvisedWindings(asked, current, advised) {
    const names = (windings) => windings.map((winding) => winding.name);
    if (!same(names(asked), names(current))) {
        return null;
    }
    if (!same(names(asked), names(advised))) {
        throw new Error(`The wire adviser was asked about the windings ${names(asked).join(', ')} and answered about ${names(advised).join(', ')}`);
    }
    let edited = false;
    const functionalDescription = current.map((winding, index) => {
        const merged = { ...winding };
        for (const field of new Set([...Object.keys(asked[index]), ...Object.keys(winding), ...Object.keys(advised[index])])) {
            if (!same(winding[field], asked[index][field])) {
                edited = true;
            }
            else if (advised[index][field] === undefined) {
                delete merged[field];
            }
            else {
                merged[field] = advised[index][field];
            }
        }
        return merged;
    });
    return { functionalDescription, edited };
}

export const WINDINGS_CHANGED_WHILE_ADVISING = "The windings changed while the wire adviser was running, so its answer was not used. Press Advise again.";
