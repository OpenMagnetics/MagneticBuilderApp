/**
 * The order the sections are wound in, as the Build bench edits it: the coil panel's pattern ('1212', one digit per
 * winding) read as blocks, one per section. Windings wound together share their sections, so their digits travel as
 * one block. Pure functions of the pattern; the engine winds whatever order comes out.
 */

/** The pattern's blocks, in winding order: [{ digits: '1' }, { digits: '23' }]. `groups` are lists of digits. */
export function blocksOf(pattern, groups) {
    const blocks = [];
    for (let index = 0; index < pattern.length;) {
        const group = groups.find((digits) => digits.includes(pattern[index])) ?? [pattern[index]];
        let digits = '';
        while (index < pattern.length && group.includes(pattern[index]) && !digits.includes(pattern[index])) {
            digits += pattern[index];
            index += 1;
        }
        blocks.push({ digits });
    }
    return blocks;
}

export const patternOf = (blocks) => blocks.map((block) => block.digits).join('');

/** The blocks with the one at `from` taken out and put where `to` is. */
export function movedBlock(blocks, from, to) {
    const moved = [...blocks];
    const [block] = moved.splice(from, 1);
    moved.splice(to, 0, block);
    return moved;
}

/** The orders offered by name, each { key, label, pattern, sections }: `sections` is the most any winding is split into. */
export const OrderPreset = Object.freeze({
    Once: 'once',
    Sandwich: 'sandwich',
    Twice: 'twice',
    Three: 'three',
});

export function orderPresets(pattern, groups) {
    const base = [];
    for (const { digits } of blocksOf(pattern, groups)) {
        if (!base.some((known) => known[0] === digits[0])) base.push(digits);
    }
    const order = base.join('');
    if (base.length === 0) return [];
    if (base.length === 1) {
        return [
            { key: OrderPreset.Once, label: 'One section', pattern: order, sections: 1 },
            { key: OrderPreset.Twice, label: 'Two', pattern: order.repeat(2), sections: 2 },
            { key: OrderPreset.Three, label: 'Three', pattern: order.repeat(3), sections: 3 },
        ];
    }
    return [
        { key: OrderPreset.Once, label: 'One after another', pattern: order, sections: 1 },
        { key: OrderPreset.Sandwich, label: 'Sandwich', pattern: order + base[0], sections: 2 },
        { key: OrderPreset.Twice, label: 'Twice', pattern: order.repeat(2), sections: 2 },
        { key: OrderPreset.Three, label: 'Three times', pattern: order.repeat(3), sections: 3 },
    ];
}

/** The shares with winding `index` at `share` and the others filling what is left, in the ratio they had. */
export function sharesWith(shares, index, share) {
    const others = shares.reduce((sum, value, other) => (other === index ? sum : sum + value), 0);
    return shares.map((value, other) => (other === index ? share : value * (1 - share) / others));
}
