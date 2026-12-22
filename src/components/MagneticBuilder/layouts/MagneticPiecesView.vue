<script setup>
import PiecesCanvas, { PieceView } from './PiecesCanvas.vue'
</script>

<script>
import { markRaw } from 'vue'
import { waitForMkf, enrichMagnetic, updateEngineSettings } from '/WebSharedComponents/assets/js/mkfRuntime.js'
import { initMvbWorker, buildCoreSTL, buildCoreShellSTL, buildSpacersSTL, buildBobbinSTL, buildTurnsSTL, buildFR4BoardSTL } from '/WebSharedComponents/assets/js/mvbRuntime.js'
import { stlTriangles, corePieces, turnPieces } from '/WebSharedComponents/assets/js/magneticPieces.js'
import { formatDimension, formatPower } from '/WebSharedComponents/assets/js/utils.js'
import { useSimulationFindingsStore } from '../../../stores/simulationFindings'
import { PieceKind, PART_OF_KIND, pulledApart, lossesPerTurn, failingTurns, describePiece, withBox } from './magneticPieceList.js'
import { BenchPart } from './benchStructure.js'

const VIEW_NAMES = Object.freeze({ corner: 'Corner', front: 'Front', side: 'Side', top: 'Top' });

const Colouring = Object.freeze({ Materials: 'materials', Losses: 'losses' });

// The materials, in the Painter's colours (MKF Settings.cpp), so the section and the solid read alike.
const MATERIAL_LOOKS = Object.freeze({
    [PieceKind.Core]: { color: '#7b7c7d', roughness: 0.85, metalness: 0.05, opacity: 1 },
    // The magnetic epoxy over a semi-shielded drum and the board are drawn see-through: the copper is under them.
    [PieceKind.Shell]: { color: '#7b7c7d', roughness: 0.85, metalness: 0, opacity: 0.3 },
    [PieceKind.Spacers]: { color: '#8b4513', roughness: 0.6, metalness: 0.05, opacity: 1 },
    [PieceKind.Bobbin]: { color: '#539796', roughness: 0.65, metalness: 0.05, opacity: 1 },
    [PieceKind.Board]: { color: '#008000', roughness: 0.8, metalness: 0, opacity: 0.4 },
    [PieceKind.Turn]: { color: '#c17a3a', roughness: 0.42, metalness: 0.35, opacity: 1 },
    [PieceKind.Winding]: { color: '#c17a3a', roughness: 0.42, metalness: 0.35, opacity: 1 },
});
// A moulded body hides its winding, which is all there is to see.
const MOLDED_OPACITY = 0.35;
const FADED = 0.13;
// The red the Painter draws the same turns in, in the section; the theme's danger colour is too near copper.
const DOES_NOT_FIT = '#ff0000';
const NEUTRAL = '#55585c';
// Fewest to most losses; every step is lighter than the page behind it.
const LOSS_COLOURS = Object.freeze([[0, [74, 104, 216]], [0.35, [160, 75, 184]], [0.7, [224, 106, 59]], [1, [255, 215, 94]]]);

function lossColour(share) {
    const above = LOSS_COLOURS.findIndex(([at]) => share <= at);
    const [high, to] = LOSS_COLOURS[Math.max(above, 1)];
    const [low, from] = LOSS_COLOURS[Math.max(above, 1) - 1];
    const mix = (share - low) / (high - low);
    return `rgb(${from.map((channel, i) => Math.round(channel + (to[i] - channel) * mix)).join(', ')})`;
}

const SETTLE_MS = 500;

/**
 * The bench's 3D view (ABT #3925; mock-up approved by Alf on 2026-12-22): the part as pieces one can take apart. The solids
 * are the engine's, the losses and the turns that do not fit are MKF's; this only splits, places and colours them.
 */
export default {
    props: {
        masStore: { type: Object, required: true },
        operatingPointIndex: { type: Number, required: true },
        // The bench's redraw count: the design was wound or processed again.
        forceUpdate: { type: Number, required: true },
        dataTestLabel: { type: String, required: true },
        loadingGif: { type: String, required: true },
    },
    emits: ['partSelected'],
    data() {
        return {
            updating: true,
            // [{ key, kind, side?, turn?, positions, box }]; the arrays of numbers are raw.
            pieces: [],
            // The magnetic the pieces were built from.
            built: null,
            error: null,
            apart: 0,
            view: 'corner',
            colouring: Colouring.Materials,
            showDimensions: false,
            selectedKey: null,
            onlySelected: false,
            problems: null,
            dimensionLines: [],
            VIEW_NAMES,
            Colouring,
        };
    },
    computed: {
        realWinding() {
            return this.$settingsStore?.magneticBuilderSettings?.useRealWindingGeometry ?? false;
        },
        moves() {
            return pulledApart(this.pieces);
        },
        selected() {
            return this.pieces.find((piece) => piece.key === this.selectedKey) ?? null;
        },
        turnsApart() {
            return this.pieces.some((piece) => piece.kind === PieceKind.Turn);
        },
        /** MKF's losses per turn for the design on screen, or null. */
        losses() {
            const { mas } = this.masStore;
            if (!this.turnsApart || useSimulationFindingsStore().outputsState(this.masStore.$id, mas) !== 'current') return null;
            return lossesPerTurn(mas.outputs?.[this.operatingPointIndex], this.built.coil.turnsDescription.length);
        },
        lossRange() {
            return this.losses == null ? null : { least: Math.min(...this.losses), most: Math.max(...this.losses) };
        },
        noLossesReason() {
            if (this.losses != null) return null;
            return this.turnsApart ? 'The design has not been simulated yet' : 'The turns of this winding are one body here, so they cannot be coloured one by one';
        },
        failing() {
            return failingTurns(this.problems);
        },
        looks() {
            const byLosses = this.colouring === Colouring.Losses && this.losses != null;
            const { least, most } = this.lossRange ?? {};
            return Object.fromEntries(this.pieces.map((piece) => {
                const look = { ...MATERIAL_LOOKS[piece.kind], shift: this.moves[piece.key] * this.apart / 100, glow: null };
                if (piece.molded) look.opacity = MOLDED_OPACITY;
                if (byLosses) look.color = piece.kind === PieceKind.Turn ? lossColour(most > least ? (this.losses[piece.turn] - least) / (most - least) : 0) : NEUTRAL;
                else if (piece.kind === PieceKind.Turn && this.failing.has(this.built.coil.turnsDescription[piece.turn].name)) look.color = DOES_NOT_FIT;
                if (this.selected != null) {
                    if (piece.key === this.selectedKey) look.glow = '#16403f';
                    else look.opacity = this.onlySelected ? 0 : Math.min(look.opacity, FADED);
                }
                return [piece.key, look];
            }));
        },
        info() {
            if (this.selected == null) return null;
            const { name, facts } = describePiece(this.selected, this.built);
            const size = this.selected.box.max.map((most, axis) => this.millimetres(most - this.selected.box.min[axis]));
            const lines = [...facts];
            if (this.selected.kind !== PieceKind.Turn) lines.push(`${size[0]} wide, ${size[1]} high, ${size[2]} deep`);
            else {
                if (this.losses != null) {
                    const { label, unit } = formatPower(this.losses[this.selected.turn]);
                    lines.push(`Loses ${label} ${unit} at this operating point`);
                }
                if (this.failing.has(this.built.coil.turnsDescription[this.selected.turn].name)) lines.push('Does not fit: see Fit problems');
            }
            return { name, lines };
        },
        whole() {
            if (this.pieces.length === 0) return null;
            return {
                min: [0, 1, 2].map((axis) => Math.min(...this.pieces.map((piece) => piece.box.min[axis]))),
                max: [0, 1, 2].map((axis) => Math.max(...this.pieces.map((piece) => piece.box.max[axis]))),
            };
        },
        description() {
            const turns = this.masStore.mas.magnetic.coil.turnsDescription.length;
            const shape = this.masStore.mas.magnetic.core.functionalDescription.shape;
            return `3D model: ${typeof shape === 'string' ? shape : shape?.name}, ${turns} turns. The arrow keys turn it.`;
        },
    },
    watch: {
        forceUpdate: 'buildSoon',
        realWinding: 'buildSoon',
        'masStore.mas.magnetic': { handler: 'buildSoon', deep: true },
    },
    mounted() {
        this.build();
    },
    beforeUnmount() {
        this.gone = true;
        clearTimeout(this.timer);
    },
    methods: {
        millimetres(mm) {
            const { label, unit } = formatDimension(mm / 1000);
            return `${label} ${unit}`;
        },
        buildSoon() {
            clearTimeout(this.timer);
            this.timer = setTimeout(() => this.build(), SETTLE_MS);
        },
        async build() {
            const { magnetic } = this.masStore.mas;
            if (magnetic?.coil?.turnsDescription == null) return;
            const signature = JSON.stringify({ magnetic, realWinding: this.realWinding });
            if (signature === this.signature) return;
            this.signature = signature;
            this.updating = true;
            this.error = null;
            const request = (this.request ?? 0) + 1;
            this.request = request;
            const current = () => !this.gone && request === this.request;
            try {
                await initMvbWorker();
                const enriched = await enrichMagnetic(JSON.parse(JSON.stringify(magnetic)));
                const pieces = await this.piecesOf(enriched);
                if (!current()) return;
                this.built = markRaw(enriched);
                this.pieces = pieces.map((piece) => markRaw(withBox(piece)));
                if (this.selected == null) this.selectedKey = null;
                await this.judgeFit(magnetic, current);
            }
            catch (error) {
                if (!current()) return;
                this.pieces = [];
                this.signature = null;
                this.error = error?.message ?? String(error);
            }
            finally {
                if (current()) this.updating = false;
            }
        },
        async piecesOf(magnetic) {
            const pieces = [];
            const { core, coil } = magnetic;
            const shape = core.functionalDescription.shape?.family?.toLowerCase() ?? null;
            const toroidal = shape === 't';
            for (const { side, positions } of corePieces(stlTriangles(await buildCoreSTL(magnetic)), core.functionalDescription.type)) {
                pieces.push({ key: side == null ? 'core' : side === 1 ? 'core-top' : 'core-bottom', kind: PieceKind.Core, side, positions, molded: shape === 'molded' });
            }
            // A part the design does not have comes back empty.
            const add = (kind, stl) => {
                if (stl != null && stl.byteLength > 0) pieces.push({ key: kind, kind, positions: stlTriangles(stl) });
            };
            add(PieceKind.Shell, await buildCoreShellSTL(magnetic));
            add(PieceKind.Spacers, await buildSpacersSTL(magnetic));
            const bobbin = (Array.isArray(coil.bobbin) ? coil.bobbin[0] : coil.bobbin)?.processedDescription ?? null;
            // MKF describes a bobbin for every winding window; one without walls is no part (a wire wound on the core).
            if (!toroidal && bobbin != null && (bobbin.wallThickness > 0 || bobbin.columnThickness > 0)) add(PieceKind.Bobbin, await buildBobbinSTL(magnetic));
            if ((coil.groupsDescription ?? []).some((group) => group.type?.toLowerCase() === 'printed')
                || coil.functionalDescription.some((winding) => winding.wire?.type === 'planar')) add(PieceKind.Board, await buildFR4BoardSTL(magnetic));

            const copper = stlTriangles(await this.copperOf(magnetic));
            const split = this.realWinding ? { turns: null } : turnPieces(copper, coil.turnsDescription, { columns: core.processedDescription.columns, bobbin, toroidal });
            if (split.turns == null) pieces.push({ key: 'winding', kind: PieceKind.Winding, positions: copper });
            else split.turns.forEach((positions, turn) => pieces.push({ key: `turn-${turn}`, kind: PieceKind.Turn, turn, positions }));
            return pieces;
        },
        async copperOf(magnetic) {
            if (!this.realWinding) return buildTurnsSTL(magnetic, { useRealWindingGeometry: false });
            // As the classic 3D view: colliding conductors are drawn as they are (Alf, 2026-11-06).
            return buildTurnsSTL(magnetic, { useRealWindingGeometry: true, skipCollisionCheck: true });
        },
        /** The turns MKF finds overlapping or outside the window, painted red as in the section. */
        async judgeFit(magnetic, current) {
            this.problems = null;
            const mkf = await waitForMkf();
            const { realWinding } = this;
            await updateEngineSettings(mkf, (settings) => {
                settings.coilUseRealWindingGeometry = realWinding;
            });
            const answer = await mkf.calculate_fit_problems(JSON.stringify(magnetic));
            if (!current()) return;
            if (answer.startsWith('Exception')) throw new Error(answer);
            this.problems = markRaw(JSON.parse(answer));
        },
        look(view) {
            this.view = view;
            this.$refs.scene.look(view);
        },
        async pull(event) {
            this.apart = Number(event.target.value);
            // Keep all of it in view, from the side it is being looked at when that is a fixed one.
            await this.$nextTick();
            this.look(this.view ?? PieceView.Corner);
        },
        press(key) {
            this.selectedKey = key;
            this.onlySelected = false;
        },
        editPart() {
            this.$emit('partSelected', PART_OF_KIND[this.selected.kind]);
        },
        editName() {
            return { [BenchPart.Core]: 'Edit the core', [BenchPart.Windings]: 'Edit the windings', [BenchPart.Arrangement]: 'Edit the arrangement' }[PART_OF_KIND[this.selected.kind]];
        },
        /** The part's outer width, height and depth, as lines over the picture. */
        drawDimensions() {
            if (!this.showDimensions || this.apart > 0 || this.whole == null) {
                if (this.dimensionLines.length > 0) this.dimensionLines = [];
                return;
            }
            const { min, max } = this.whole;
            const away = 0.09 * Math.max(...max.map((most, axis) => most - min[axis]));
            const ends = [
                [[min[0], min[1] - away, max[2]], [max[0], min[1] - away, max[2]], max[0] - min[0]],
                [[max[0] + away, min[1], max[2]], [max[0] + away, max[1], max[2]], max[1] - min[1]],
                [[max[0] + away, min[1] - away, max[2]], [max[0] + away, min[1] - away, min[2]], max[2] - min[2]],
            ];
            const lines = [];
            for (const [from, to, length] of ends) {
                const [a, b] = [from, to].map((point) => this.$refs.scene.project(point));
                const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
                // Seen end on, a dimension has nowhere to be written.
                if (span < 24) continue;
                const tick = [-(b[1] - a[1]) / span * 5, (b[0] - a[0]) / span * 5];
                lines.push({ a, b, tick, middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], label: this.millimetres(length) });
            }
            if (JSON.stringify(lines) !== JSON.stringify(this.dimensionLines)) this.dimensionLines = lines;
        },
    },
}
</script>

<template>
    <div class="pieces magnetic-3d-visualizer-container" :data-cy="dataTestLabel" :data-pieces="pieces.length" @keydown.esc="press(null)">
        <div class="pieces-picture">
            <PiecesCanvas
                ref="scene"
                :pieces="pieces"
                :looks="looks"
                :description="description"
                :dataTestLabel="dataTestLabel"
                @piecePressed="press"
                @turned="view = null"
                @drawn="drawDimensions"
            />
            <svg v-if="dimensionLines.length > 0" class="pieces-dimensions" :data-cy="dataTestLabel + '-dimensions'">
                <g v-for="line in dimensionLines" :key="line.label + line.a">
                    <line :x1="line.a[0]" :y1="line.a[1]" :x2="line.b[0]" :y2="line.b[1]" />
                    <line v-for="(end, i) in [line.a, line.b]" :key="i" :x1="end[0] - line.tick[0]" :y1="end[1] - line.tick[1]" :x2="end[0] + line.tick[0]" :y2="end[1] + line.tick[1]" />
                    <text :x="line.middle[0]" :y="line.middle[1]">{{ line.label }}</text>
                </g>
            </svg>
            <img v-if="updating" class="pieces-loading" alt="Building the 3D model" :src="loadingGif" :data-cy="dataTestLabel + '-loading'">
            <p v-if="error" class="pieces-error" role="alert" :data-cy="dataTestLabel + '-error'">The engine could not build the 3D model: {{ error }}</p>
            <div v-if="info" class="pieces-info" :data-cy="dataTestLabel + '-piece'">
                <b>{{ info.name }}</b>
                <div v-for="line in info.lines" :key="line" class="pieces-fact">{{ line }}</div>
                <div class="pieces-row">
                    <button type="button" :data-cy="dataTestLabel + '-piece-edit'" @click="editPart">{{ editName() }}</button>
                    <button type="button" :data-cy="dataTestLabel + '-piece-only'" :aria-pressed="onlySelected" @click="onlySelected = !onlySelected">{{ onlySelected ? 'Show the rest' : 'Show only this' }}</button>
                    <button type="button" :data-cy="dataTestLabel + '-piece-close'" @click="press(null)">Close</button>
                </div>
            </div>
            <div v-if="colouring === Colouring.Losses && lossRange" class="pieces-scale" :data-cy="dataTestLabel + '-scale'">
                Losses per turn
                <i></i>
                <div><span>{{ formatPower(lossRange.least).label }} {{ formatPower(lossRange.least).unit }}</span><span>{{ formatPower(lossRange.most).label }} {{ formatPower(lossRange.most).unit }}</span></div>
            </div>
        </div>
        <div class="pieces-bar">
            <label class="pieces-row"><span>Pull apart</span>
                <input type="range" min="0" max="100" :value="apart" :data-cy="dataTestLabel + '-apart'" @input="pull">
            </label>
            <div class="pieces-row" role="group" aria-label="View"><span>View</span>
                <button v-for="(name, key) in VIEW_NAMES" :key="key" type="button" :aria-pressed="view === key" :data-cy="dataTestLabel + '-view-' + key" @click="look(key)">{{ name }}</button>
            </div>
            <div class="pieces-row" role="group" aria-label="Colour"><span>Colour</span>
                <button type="button" :aria-pressed="colouring === Colouring.Materials || losses == null" :data-cy="dataTestLabel + '-colour-materials'" @click="colouring = Colouring.Materials">Materials</button>
                <button type="button" :aria-pressed="colouring === Colouring.Losses && losses != null" :disabled="losses == null" :title="noLossesReason" :data-cy="dataTestLabel + '-colour-losses'" @click="colouring = Colouring.Losses">Losses</button>
            </div>
            <div class="pieces-row">
                <button type="button" :aria-pressed="showDimensions && apart === 0" :disabled="apart > 0" :title="apart > 0 ? 'The outer dimensions are those of the assembled part' : null" :data-cy="dataTestLabel + '-show-dimensions'" @click="showDimensions = !showDimensions">Dimensions</button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.pieces {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 18rem;
    color: var(--p-white);
    font-size: 0.85rem;
}
.pieces-picture {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
}
.pieces-dimensions {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}
.pieces-dimensions line {
    stroke: var(--p-white);
    stroke-width: 1.2;
}
.pieces-dimensions text {
    fill: var(--p-white);
    stroke: var(--p-dark);
    stroke-width: 6;
    paint-order: stroke;
    text-anchor: middle;
    dominant-baseline: central;
}
.pieces-loading {
    position: absolute;
    top: 50%;
    left: 50%;
    max-width: 40%;
    transform: translate(-50%, -50%);
}
.pieces-error {
    position: absolute;
    inset: auto 0 1rem;
    text-align: center;
    color: var(--p-danger);
}
.pieces-info {
    position: absolute;
    top: 0.5rem;
    left: 0.5rem;
    max-width: 20rem;
    padding: 0.5rem 0.7rem;
    border: 1px solid var(--p-gray-700);
    background: var(--p-dark);
}
.pieces-fact {
    color: var(--p-gray-500);
}
.pieces-info .pieces-row {
    margin-top: 0.5rem;
}
.pieces-scale {
    position: absolute;
    top: 0.5rem;
    right: 0.75rem;
    text-align: right;
}
.pieces-scale i {
    display: block;
    width: 11rem;
    height: 0.65rem;
    margin: 0.25rem 0 0.15rem;
    background: linear-gradient(90deg, rgb(74, 104, 216), rgb(160, 75, 184) 35%, rgb(224, 106, 59) 70%, rgb(255, 215, 94));
}
.pieces-scale div {
    display: flex;
    justify-content: space-between;
}
.pieces-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 1.4rem;
    padding: 0.5rem 0.25rem 0;
}
.pieces-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
}
.pieces-bar span {
    color: var(--p-gray-500);
}
.pieces-bar input {
    width: 9rem;
    accent-color: var(--p-primary);
}
.pieces button {
    font: inherit;
    color: var(--p-white);
    background: transparent;
    border: 1px solid var(--p-gray-700);
    border-radius: 4px;
    padding: 0.1rem 0.55rem;
    cursor: pointer;
}
.pieces button:hover {
    background: var(--p-light);
}
.pieces button[aria-pressed="true"] {
    background: var(--p-primary);
    border-color: var(--p-primary);
    color: var(--p-dark);
}
.pieces button:disabled {
    opacity: 0.45;
    cursor: default;
}
</style>
