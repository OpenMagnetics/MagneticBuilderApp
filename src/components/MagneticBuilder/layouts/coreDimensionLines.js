/**
 * The dimension lines the bench draws over the engine's section of a configured core (ABT #3679). Pure: from the
 * core's box in the drawing (pixels) and its dimensions (metres) to lines and where their names go. The drawing and
 * its scale are the engine's; nothing here changes a dimension.
 */

/**
 * How the names of the lines beside the core are written, by the room there is there: on one line, the value under the name,
 * or over the drawing, where the names would cover each other and only the dimension being typed is named.
 */
export const Labels = Object.freeze({ OneLine: 'oneLine', TwoLines: 'twoLines', OnlyFocused: 'onlyFocused' });

// What a name takes above and below its baseline, in pixels, with a little air.
const ABOVE = 15;
const BELOW = 6;

function nameBox({ x, y, anchor, letter }, widths) {
    const start = x - { start: 0, middle: widths[letter] / 2, end: widths[letter] }[anchor];
    return { left: start, right: start + widths[letter], top: y - ABOVE, bottom: y + BELOW };
}

function covers(a, b) {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** box: { left, right, top, bottom, clear }, clear being the right edge of all that is drawn; width: the drawing's; values: { letter: metres }. labelWidths:
 * the widest name with its value, the widest name alone, and each name with its value by letter. -> { labels, lines: [{ letter, x1, y1, x2, y2, x, y, anchor, leads }] } */
export function coreDimensionLines(family, values, box, width, labelWidths) {
    const { left, right, clear, top, bottom } = box;
    const middle = (left + right) / 2;
    const centre = (top + bottom) / 2;
    const scale = (bottom - top) / values.B;
    const across = (letter, y, labelY) => ({ letter, x1: middle - values[letter] * scale / 2, x2: middle + values[letter] * scale / 2, y1: y, y2: y, x: middle, y: labelY, anchor: 'middle', leads: [] });
    // A vertical line beside the core, its name on the outside while there is room for it there.
    const beside = Math.min(clear + 18, width - 16);
    const room = width - beside - 12;
    const labels = room >= labelWidths.oneLine ? Labels.OneLine : room >= labelWidths.name ? Labels.TwoLines : Labels.OnlyFocused;
    const outside = labels !== Labels.OnlyFocused;
    const upright = (letter, y1, y2) => ({
        letter, x1: beside, x2: beside, y1, y2, x: beside + (outside ? 10 : -10), y: (y1 + y2) / 2 + 5, anchor: outside ? 'start' : 'end',
        leads: [[right, y1, beside + 6, y1], [right, y2, beside + 6, y2]],
    });
    switch (family) {
        case 'rod': {
            const lines = [upright('B', top, bottom), across('A', top + 34, top + 24)];
            if (values.H > 0) lines.push(across('H', bottom - 24, bottom - 34));
            return { labels, lines };
        }
        case 'h': {
            const under = top + values.D * scale;
            const above = bottom - values.F * scale;
            return { labels, lines: [across('A', top + 14, top + 32), across('C', centre, centre - 10), upright('D', top, under), upright('E', under, above), upright('F', above, bottom)] };
        }
        case 'molded': {
            const half = values.D * scale / 2;
            const inPost = middle + values.F * scale / 2 - 14;
            const others = [
                across('A', top + 14, top + 32),
                across('F', centre, centre - 10),
                across('E', centre + half + 12, centre + half + 30),
                { letter: 'D', x1: inPost, x2: inPost, y1: centre - half, y2: centre + half, x: inPost - 8, y: centre + half * 0.6, anchor: 'end', leads: [] },
            ];
            // Every name is inside the body. The height's goes along its line to the lowest place the others leave free
            // (ABT #4193); in a body too small for all of them only the dimension being typed is named.
            const taken = others.map((line) => nameBox(line, labelWidths.byLetter));
            const height = { letter: 'B', x1: left + 26, x2: left + 26, y1: top, y2: bottom, x: left + 36, y: bottom - 14, anchor: 'start', leads: [] };
            const free = (y) => !taken.some((other) => covers(other, nameBox({ ...height, y }, labelWidths.byLetter)));
            while (!free(height.y) && height.y - ABOVE > top) height.y -= 4;
            const fits = free(height.y) && !taken.some((a, i) => taken.some((b, j) => j > i && covers(a, b)));
            return { labels: fits ? Labels.OneLine : Labels.OnlyFocused, lines: [height, ...others] };
        }
        default:
            throw new Error(`No dimension lines are defined for the shape family '${family}'`);
    }
}
