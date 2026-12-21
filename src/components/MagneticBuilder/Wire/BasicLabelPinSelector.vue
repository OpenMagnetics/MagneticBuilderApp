<script setup>
import { combinedStyle, combinedClass, renameWinding } from '/WebSharedComponents/assets/js/utils.js'
import { ConnectionType } from '/WebSharedComponents/assets/ts/MAS.ts'
import Select from 'primevue/select'
import InputText from 'primevue/inputtext'
</script>

<script>

// Edits the identity of one winding in the Wire Configuration panel: its name
// (functionalDescription[windingIndex].name) and the terminals its ends go to
// (functionalDescription[windingIndex].connections). Contributed by gpitel in
// GitHub MagneticBuilderApp #4.
//
// The design is written only when the user edits a field here. Opening the panel
// or switching windings changes nothing: a winding without connections, or with
// connections MAS rejects, is shown as it is, with the problem said.
// MAS: connections is optional, but when present it holds at least two entries
// and no two of them are equal.

// MAS connectionType values as the editor shows them.
const CONNECTION_TYPE_LABELS = {
    pin: 'Pin',
    screw: 'Screw',
    smt: 'SMT pad',
    flyingLead: 'Flying lead',
    tht: 'THT pin',
    pcbPad: 'PCB pad',
    chassis: 'Chassis',
    junction: 'Junction',
};

// The fields a connection actually states, sorted. A wind passes the coil through MKF, which writes
// every unset optional field back as null, so null counts as not stated.
function statedFields(connection) {
    return Object.keys(connection).filter((k) => connection[k] != null).sort().map((k) => [k, connection[k]]);
}

// MAS connection.end values.
const END_LABELS = {
    start: 'Start',
    finish: 'Finish',
    tap: 'Tap',
};

export default {
    props: {
        dataTestLabel: {
            type: String,
            default: '',
        },
        windingIndex: {
            type: Number,
            required: true,
        },
        masStore: {
            type: Object,
            required: true,
        },
        readOnly: {
            type: Boolean,
            default: false,
        },
    },
    data() {
        return {
            connectionTypeOptions: Object.values(ConnectionType),
            endOptions: Object.keys(END_LABELS),
            renameError: null,
            lengthError: null,
            // Bumped to re-render the name field with the stored name after a refused rename.
            nameFieldKey: 0,
            // The terminals table starts collapsed; the header still shows the count and any problem.
            terminalsOpen: false,
        }
    },
    computed: {
        winding() {
            return this.masStore.mas.magnetic.coil.functionalDescription[this.windingIndex];
        },
        hasConnections() {
            return Array.isArray(this.winding.connections);
        },
        connections() {
            return this.hasConnections ? this.winding.connections : [];
        },
        // What MAS rejects in the stored connections, said to the user, never repaired behind their back.
        connectionProblems() {
            const problems = [];
            if (this.hasConnections && this.connections.length < 2) {
                problems.push(`A winding with terminals needs at least two (its start and its finish); this one has ${this.connections.length}.`);
            }
            const seen = new Map();
            this.connections.forEach((connection, index) => {
                const key = JSON.stringify(statedFields(connection));
                if (seen.has(key)) {
                    problems.push(`Terminals ${seen.get(key) + 1} and ${index + 1} are identical; give each its own end or pin.`);
                }
                else {
                    seen.set(key, index);
                }
            });
            this.connections.forEach((connection, index) => {
                if (!this.isJunction(connection)) {
                    return;
                }
                const node = connection.pinName;
                if (node == null || node === '') {
                    problems.push(`Terminal ${index + 1} is a junction without a name: name the node it is spliced to (the same name on every end joined there).`);
                    return;
                }
                if (this.bobbinPinNames.includes(node)) {
                    problems.push(`Junction "${node}" has the name of a bobbin pin; a junction has no terminal, so give its node another name.`);
                }
                const nodeUsage = this.junctionUsage.get(node);
                if (nodeUsage.terminals > 0) {
                    problems.push(`Junction "${node}" is also the pin of a terminal that is not a junction; every end on a junction node must be of type Junction.`);
                }
                if (nodeUsage.junctions < 2) {
                    problems.push(`Junction "${node}" joins only this end; give the end it is spliced to (on this or another winding) the same name.`);
                }
                if (connection.length != null) {
                    problems.push(`Terminal ${index + 1} is a junction: it has no lead, so its length is not used. Clear it.`);
                }
            });
            return problems;
        },
        // Per pinName across the whole coil: how many junction ends and how many other connections carry it.
        junctionUsage() {
            const usage = new Map();
            for (const winding of this.masStore.mas.magnetic.coil.functionalDescription) {
                for (const connection of (Array.isArray(winding.connections) ? winding.connections : [])) {
                    if (connection.pinName == null || connection.pinName === '') {
                        continue;
                    }
                    const entry = usage.get(connection.pinName) ?? { junctions: 0, terminals: 0 };
                    if (this.isJunction(connection)) {
                        entry.junctions += 1;
                    }
                    else {
                        entry.terminals += 1;
                    }
                    usage.set(connection.pinName, entry);
                }
            }
            return usage;
        },
        // The junction node names already used anywhere in the coil, offered when a junction end is named.
        junctionNodeNames() {
            return Array.from(this.junctionUsage.entries()).filter(([, entry]) => entry.junctions > 0).map(([name]) => name).sort();
        },
        junctionListId() {
            return `${this.dataTestLabel}-winding-${this.windingIndex}-junction-nodes`;
        },
        // An unfilled tap is already waiting: a second one would be identical to it.
        hasEmptyTap() {
            return this.connections.some((c) => {
                const stated = statedFields(c);
                return stated.length === 1 && c.end === 'tap';
            });
        },
        // The bobbin's pins, by name when the pin states one, else by position (1-based).
        bobbinPinNames() {
            const bobbin = this.masStore.mas.magnetic.coil.bobbin;
            const pins = bobbin?.processedDescription?.pins;
            if (Array.isArray(pins) && pins.length > 0) {
                return pins.map((pin, index) => (pin.name != null && pin.name !== '') ? pin.name : String(index + 1));
            }
            const numberPins = bobbin?.functionalDescription?.pinout?.numberPins;
            if (Number.isInteger(numberPins) && numberPins > 0) {
                return Array.from({ length: numberPins }, (_, index) => String(index + 1));
            }
            return [];
        },
        hasBobbinPins() {
            return this.bobbinPinNames.length > 0;
        },
        // The same style-store entries the other Wire Configuration inputs are given.
        labelStyle() {
            const style = this.$styleStore.magneticBuilder;
            return [style.inputTitleFontSize, style.inputTextColor];
        },
        selectStyle() {
            const style = this.$styleStore.magneticBuilder;
            return [style.inputFontSize, style.inputValueBgColor, style.inputTextColor];
        },
        endSelectOptions() {
            return [{ label: '\u2014', value: '' }, ...this.endOptions.map((end) => ({ label: this.endLabel(end), value: end }))];
        },
        typeSelectOptions() {
            return [{ label: '\u2014', value: '' }, ...this.connectionTypeOptions.map((type) => ({ label: this.connectionTypeLabel(type), value: type }))];
        },
    },
    watch: {
        windingIndex() {
            this.renameError = null;
            this.lengthError = null;
        },
    },
    methods: {
        isJunction(connection) {
            return connection.type === ConnectionType.Junction;
        },
        connectionTypeLabel(type) {
            return CONNECTION_TYPE_LABELS[type] ?? type;
        },
        endLabel(end) {
            return END_LABELS[end] ?? end;
        },
        // A pin stored on the connection stays selectable even when the bobbin does not list it.
        pinOptionsFor(connection) {
            const options = this.bobbinPinNames.slice();
            if (connection.pinName != null && connection.pinName !== '' && !options.includes(connection.pinName)) {
                options.push(connection.pinName);
            }
            return [{ label: '\u2014', value: '' }, ...options.map((pin) => ({ label: pin, value: pin }))];
        },
        // Committed when the field is left (or Enter), so an intermediate empty name while typing is never applied.
        commitName(event) {
            if (this.readOnly) {
                return;
            }
            try {
                renameWinding(this.masStore.mas, this.windingIndex, event.target.value);
                this.renameError = null;
            }
            catch (error) {
                this.renameError = error.message.replace(/^renameWinding: /, '');
                this.nameFieldKey += 1;
            }
        },
        // An emptied field removes the optional key: MAS gets no empty string standing for "not set".
        updateConnection(index, key, value) {
            if (this.readOnly) {
                return;
            }
            const connection = this.winding.connections[index];
            if (value === '' || value == null) {
                delete connection[key];
            }
            else {
                connection[key] = value;
            }
        },
        // MAS stores the length in metres; the field edits millimetres.
        leadLengthMm(connection) {
            if (connection.length == null) {
                return '';
            }
            return Math.round(connection.length * 1000 * 1e6) / 1e6;
        },
        updateLength(index, rawMm) {
            if (this.readOnly) {
                return;
            }
            const connection = this.winding.connections[index];
            if (rawMm === '') {
                delete connection.length;
                this.lengthError = null;
                return;
            }
            const mm = Number(rawMm);
            if (!Number.isFinite(mm) || mm < 0) {
                this.lengthError = `Lead length of terminal ${index + 1} must be a length of 0 mm or more, got "${rawMm}".`;
                return;
            }
            connection.length = mm / 1000;
            this.lengthError = null;
        },
        // A winding's terminals start as its two ends; the user picks pins and types.
        addTerminals() {
            if (this.readOnly) {
                return;
            }
            this.winding.connections = [{ end: 'start' }, { end: 'finish' }];
        },
        addTap() {
            if (this.readOnly || this.hasEmptyTap) {
                return;
            }
            this.winding.connections.push({ end: 'tap' });
        },
        removeConnection(index) {
            if (this.readOnly || this.connections.length <= 2) {
                return;
            }
            this.winding.connections.splice(index, 1);
        },
        // Back to "no terminals stated", which MAS accepts; one terminal alone it does not.
        clearTerminals() {
            if (this.readOnly) {
                return;
            }
            delete this.winding.connections;
        },
    },
}
</script>

<template>
    <div class="labelpin-wrapper">
        <div class="lp-row">
            <label class="lp-label" :style="labelStyle">Name</label>
            <InputText
                :key="nameFieldKey"
                class="lp-value lp-text"
                :disabled="readOnly"
                :model-value="winding.name"
                :data-cy="dataTestLabel + '-WindingName'"
                v-tooltip="'Name of this winding. Sections, layers, turns and terminals refer to the winding by this name, so it must be unique.'"
                @change="commitName($event)"
            />
        </div>
        <div v-if="renameError" class="labelpin-problem" :data-cy="dataTestLabel + '-RenameError'">{{ renameError }}</div>

        <div class="lp-row">
            <button
                type="button"
                class="lp-label lp-toggle"
                :style="labelStyle"
                :aria-expanded="terminalsOpen"
                :data-cy="dataTestLabel + '-ToggleTerminals'"
                @click="terminalsOpen = !terminalsOpen"
            >
                <span class="lp-chevron">{{ terminalsOpen ? '\u25BE' : '\u25B8' }}</span>Terminals
                <span class="lp-count">{{ connections.length }}</span>
                <span
                    v-if="!terminalsOpen && connectionProblems.length > 0"
                    class="labelpin-problem-flag"
                    :data-cy="dataTestLabel + '-ProblemFlag'"
                    v-tooltip="connectionProblems.join(' ')"
                >!</span>
            </button>
            <div v-if="terminalsOpen && !readOnly" class="lp-value lp-actions">
                <button
                    v-if="!hasConnections"
                    type="button"
                    class="labelpin-add"
                    :data-cy="dataTestLabel + '-AddTerminals'"
                    v-tooltip="'Add the start and finish terminals of this winding'"
                    @click="addTerminals"
                >+ Add terminals</button>
                <template v-else>
                    <button
                        type="button"
                        class="labelpin-add"
                        :disabled="hasEmptyTap"
                        :data-cy="dataTestLabel + '-AddTap'"
                        v-tooltip="hasEmptyTap ? 'Fill in the empty tap first' : 'Add a tap terminal (e.g. a center tap)'"
                        @click="addTap"
                    >+ Add tap</button>
                    <button
                        type="button"
                        class="labelpin-add"
                        :data-cy="dataTestLabel + '-ClearTerminals'"
                        v-tooltip="'Remove all terminals of this winding'"
                        @click="clearTerminals"
                    >Clear</button>
                </template>
            </div>
        </div>

        <template v-if="terminalsOpen">
            <div v-if="!hasConnections" class="labelpin-empty" :style="[$styleStore.magneticBuilder.inputTextColor]" :data-cy="dataTestLabel + '-NoTerminals'">No terminals stated for this winding.</div>

            <div v-else class="lp-table">
                <div class="lp-grid lp-grid-head" :style="[$styleStore.magneticBuilder.inputTextColor]">
                    <span>End</span>
                    <span>Pin</span>
                    <span>Type</span>
                    <span v-tooltip="'Lead length, in mm'">Len. (mm)</span>
                    <span></span>
                </div>
                <div
                    v-for="(connection, index) in connections"
                    :key="index"
                    class="lp-grid"
                    :data-cy="dataTestLabel + '-Connection-' + index"
                >
                    <Select
                        class="lp-select"
                        :style="selectStyle"
                        :placeholder="'\u2014'"
                        :options="endSelectOptions"
                        option-label="label"
                        option-value="value"
                        :disabled="readOnly"
                        :model-value="connection.end ?? ''"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-End'"
                        v-tooltip="'Which end of the winding this terminal takes: start (first turn wound), finish (last turn) or a tap'"
                        @update:model-value="updateConnection(index, 'end', $event)"
                    />
                    <InputText
                        v-if="isJunction(connection)"
                        class="lp-text"
                        :disabled="readOnly"
                        :list="junctionListId"
                        :model-value="connection.pinName ?? ''"
                        :placeholder="'\u2014'"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Pin'"
                        v-tooltip="'Name of the node this end is spliced to inside the part; every end joined there carries the same name'"
                        @change="updateConnection(index, 'pinName', $event.target.value.trim())"
                    />
                    <Select
                        v-else-if="hasBobbinPins"
                        class="lp-select"
                        :style="selectStyle"
                        :placeholder="'\u2014'"
                        :options="pinOptionsFor(connection)"
                        option-label="label"
                        option-value="value"
                        :disabled="readOnly"
                        :model-value="connection.pinName ?? ''"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Pin'"
                        v-tooltip="'Bobbin pin this terminal goes to'"
                        @update:model-value="updateConnection(index, 'pinName', $event)"
                    />
                    <InputText
                        v-else
                        class="lp-text"
                        :disabled="readOnly"
                        :model-value="connection.pinName ?? ''"
                        :placeholder="'\u2014'"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Pin'"
                        v-tooltip="'Name of the pin this terminal goes to (the bobbin lists no pins)'"
                        @change="updateConnection(index, 'pinName', $event.target.value.trim())"
                    />
                    <Select
                        class="lp-select"
                        :style="selectStyle"
                        :placeholder="'\u2014'"
                        :options="typeSelectOptions"
                        option-label="label"
                        option-value="value"
                        :disabled="readOnly"
                        :model-value="connection.type ?? ''"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Type'"
                        v-tooltip="'Terminal type'"
                        @update:model-value="updateConnection(index, 'type', $event)"
                    />
                    <InputText
                        class="lp-text"
                        inputmode="decimal"
                        :disabled="readOnly || (isJunction(connection) && connection.length == null)"
                        :model-value="String(leadLengthMm(connection))"
                        :placeholder="'\u2014'"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Length'"
                        v-tooltip="isJunction(connection) ? 'A junction has no lead: the end is spliced inside the part' : 'Lead length from the last turn to the terminal, in mm. Leave blank if not known.'"
                        @change="updateLength(index, $event.target.value.trim())"
                    />
                    <button
                        v-if="!readOnly"
                        type="button"
                        class="labelpin-remove"
                        :disabled="connections.length <= 2"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Remove'"
                        v-tooltip="connections.length <= 2 ? 'A winding with terminals needs at least two; use Clear to remove them all' : 'Remove this terminal'"
                        @click="removeConnection(index)"
                    >&times;</button>
                    <span v-else></span>
                </div>
            </div>
            <datalist :id="junctionListId" :data-cy="dataTestLabel + '-JunctionNodes'">
                <option v-for="name in junctionNodeNames" :key="name" :value="name" />
            </datalist>
            <div v-for="problem in connectionProblems" :key="problem" class="labelpin-problem" :data-cy="dataTestLabel + '-ConnectionProblem'">{{ problem }}</div>
            <div v-if="lengthError" class="labelpin-problem" :data-cy="dataTestLabel + '-LengthError'">{{ lengthError }}</div>
        </template>
    </div>
</template>

<style scoped>
.labelpin-wrapper {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
}

/* Label left, value right: the row layout of ElementFromList / Text / Dimension. */
.lp-row {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    flex-wrap: nowrap;
    width: 100%;
    min-width: 0;
}

/* Dimension's label and value boxes, so Name lines up with No. Turns above it. */
.lp-label {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    flex: 0 1 9rem;
    max-width: 55%;
    min-width: 0;
    padding: 0;
    margin: 0;
    text-align: left;
    background: transparent;
}

.lp-value {
    flex: 1 1 8rem;
    min-width: 0;
}

.lp-toggle {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    border: none;
    cursor: pointer;
}

.lp-chevron {
    width: 0.9rem;
    display: inline-block;
}

.lp-count {
    opacity: 0.6;
}

.lp-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.35rem;
}

.lp-table {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin-top: 0.15rem;
}

.lp-grid {
    display: grid;
    grid-template-columns: minmax(0, 0.95fr) minmax(0, 0.6fr) minmax(0, 1.45fr) minmax(0, 0.75fr) 1.75rem;
    gap: 0.25rem;
    align-items: center;
}

.lp-grid-head {
    font-size: 0.75rem;
    opacity: 0.6;
}

.lp-grid-head > span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

/* Sizes of ElementFromList's select. */
.lp-select {
    height: 1.75rem;
    line-height: 1.25rem;
    font-size: 0.875rem;
    min-width: 0;
    width: 100%;
}

.lp-select :deep(.p-select-label) {
    padding: 0.25rem 0.5rem;
    line-height: 1.25rem;
    font-size: 0.875rem;
    height: 1.75rem;
    display: flex;
    align-items: center;
}

.lp-select :deep(.p-select-dropdown) {
    width: 1.5rem;
}

.lp-text {
    height: 1.75rem;
    font-size: 0.875rem;
    padding: 0.25rem 0.5rem;
    min-width: 0;
    width: 100%;
}

.labelpin-add {
    display: inline-flex;
    align-items: center;
    border: 1px solid rgba(var(--p-primary-rgb), 0.5);
    background: transparent;
    color: var(--p-primary);
    font-size: 0.8rem;
    font-weight: 600;
    border-radius: 999px;
    padding: 0.1rem 0.6rem;
    cursor: pointer;
}

.labelpin-add:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.labelpin-remove {
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 6px;
    border: 1px solid rgba(var(--p-warning-rgb), 0.6);
    background: transparent;
    color: rgb(var(--p-warning-rgb));
    cursor: pointer;
    line-height: 1;
}

.labelpin-remove:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}

.labelpin-empty {
    font-size: 0.85rem;
    opacity: 0.7;
}

.labelpin-problem-flag {
    color: var(--p-red-400);
    font-weight: 700;
}

.labelpin-problem {
    font-size: 0.85rem;
    color: var(--p-red-400);
}
</style>
