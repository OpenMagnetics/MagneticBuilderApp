<script>
import { waitForMkf, updateEngineSettings } from '/WebSharedComponents/assets/js/mkfRuntime.js'

/**
 * The fit problems of the design on the bench (design-flow P10): MKF's judgement of the copper that does not fit
 * (calculate_fit_problems: Coil::judge_copper_overlaps and judge_turns_outside_window), one line per problem. The coil
 * is wound as the drawing winds it (the same real-winding switch), and the drawing paints the same problems red.
 */
export const OverlapKind = Object.freeze({
    TurnTurn: 'TURN_TURN',
    LeadTurn: 'LEAD_TURN',
    LeadLead: 'LEAD_LEAD',
});
export const WindowSide = Object.freeze({
    Outer: 'OUTER',
    Inner: 'INNER',
    Top: 'TOP',
    Bottom: 'BOTTOM',
});

const OVERLAP_WORDS = Object.freeze({
    [OverlapKind.TurnTurn]: ['Turn', 'turn'],
    [OverlapKind.LeadTurn]: ['Lead', 'turn'],
    [OverlapKind.LeadLead]: ['Lead', 'lead'],
});
const SIDE_WORDS = Object.freeze({
    [WindowSide.Outer]: 'outer side',
    [WindowSide.Inner]: 'inner side',
    [WindowSide.Top]: 'top',
    [WindowSide.Bottom]: 'bottom',
});

const millimetres = (metres) => `${Number((metres * 1000).toPrecision(3))} mm`;

export default {
    props: {
        masStore: { type: Object, required: true },
        dataTestLabel: { type: String, required: true },
    },
    data() {
        return { problems: null, error: null };
    },
    computed: {
        realWinding() {
            return this.$settingsStore?.magneticBuilderSettings?.useRealWindingGeometry ?? false;
        },
        signature() {
            const magnetic = this.masStore.mas?.magnetic;
            if (magnetic?.coil?.turnsDescription == null) return null;
            return JSON.stringify({ magnetic, realWinding: this.realWinding });
        },
        lines() {
            if (this.problems == null) return [];
            const overlaps = this.problems.copperOverlaps.map((overlap, index) => {
                if (!Object.values(OverlapKind).includes(overlap.kind)) {
                    throw new Error(`MKF gave an overlap of unknown kind '${overlap.kind}'`);
                }
                const [firstWord, secondWord] = OVERLAP_WORDS[overlap.kind];
                return {
                    key: `overlap-${index}`,
                    text: `${firstWord} ${overlap.first} (${overlap.firstWinding}) and ${secondWord} ${overlap.second} (${overlap.secondWinding}) overlap by ${millimetres(overlap.overlap)}`,
                };
            });
            const outside = this.problems.turnsOutsideWindow.map((turn, index) => {
                if (!(turn.side in SIDE_WORDS)) throw new Error(`MKF gave a window side it does not name: '${turn.side}'`);
                return {
                    key: `outside-${index}`,
                    text: `Turn ${turn.turn} (${turn.winding}) is ${millimetres(turn.overrun)} past the window, at the ${SIDE_WORDS[turn.side]}`,
                };
            });
            return [...overlaps, ...outside];
        },
    },
    watch: {
        signature: { handler: 'judge', immediate: true },
    },
    methods: {
        async judge(signature) {
            this.problems = null;
            this.error = null;
            if (signature == null) return;
            const mkf = await waitForMkf();
            if (typeof mkf.calculate_fit_problems !== 'function') {
                this.error = 'This engine cannot judge the fit (calculate_fit_problems): it needs a newer engine';
                return;
            }
            const { magnetic, realWinding } = JSON.parse(signature);
            await updateEngineSettings(mkf, (settings) => {
                settings.coilUseRealWindingGeometry = realWinding;
            });
            const result = await mkf.calculate_fit_problems(JSON.stringify(magnetic));
            if (signature !== this.signature) return;
            if (typeof result === 'string' && result.startsWith('Exception')) this.error = result.replace(/^Exception:\s*/, '');
            else this.problems = JSON.parse(result);
        },
    },
}
</script>

<template>
    <div class="fit" :data-cy="dataTestLabel">
        <p v-if="signature == null" class="fit-note">The fit is judged once the coil is wound.</p>
        <p v-else-if="error" class="fit-failed" role="alert" :data-cy="dataTestLabel + '-error'">The engine could not judge the fit: {{ error }}</p>
        <p v-else-if="problems == null" class="fit-note">Judging the fit...</p>
        <template v-else>
            <p class="fit-summary" :data-cy="dataTestLabel + '-summary'" :data-fits="problems.windingFits" :data-count="lines.length">
                <template v-if="lines.length === 0 && problems.windingFits">The copper fits: no turns overlap and none is outside the window.</template>
                <template v-else-if="lines.length === 0">The winding as described does not fit its window; the drawing says why.</template>
                <template v-else>{{ problems.copperOverlaps.length }} {{ problems.copperOverlaps.length === 1 ? 'overlap' : 'overlaps' }} and {{ problems.turnsOutsideWindow.length }} {{ problems.turnsOutsideWindow.length === 1 ? 'turn' : 'turns' }} outside the window. The drawing paints them red.</template>
            </p>
            <ul v-if="lines.length > 0" class="fit-list">
                <li v-for="line in lines" :key="line.key" :data-cy="dataTestLabel + '-' + line.key">{{ line.text }}</li>
            </ul>
        </template>
    </div>
</template>

<style scoped>
.fit {
    padding: 0.5rem 0.75rem;
    font-size: 0.85rem;
}
.fit-note,
.fit-summary {
    color: var(--p-gray-500);
    margin: 0 0 0.4rem;
}
.fit-failed {
    color: var(--p-danger);
}
.fit-list {
    margin: 0;
    padding-left: 1.1rem;
    max-height: 14rem;
    overflow: auto;
}
.fit-list li {
    padding: 0.1rem 0;
}
</style>
