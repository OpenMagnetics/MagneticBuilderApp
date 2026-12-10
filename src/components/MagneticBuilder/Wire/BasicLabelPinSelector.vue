<script setup>
import { combinedStyle, combinedClass, renameWinding } from '/WebSharedComponents/assets/js/utils.js'
import { ConnectionType } from '/WebSharedComponents/assets/ts/MAS.ts'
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
            return problems;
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
        fieldStyle() {
            return combinedStyle([
                this.$styleStore.magneticBuilder.inputValueBgColor,
                this.$styleStore.magneticBuilder.inputTextColor,
                this.$styleStore.magneticBuilder.inputFontSize,
            ]);
        },
        fieldClass() {
            return combinedClass([
                this.$styleStore.magneticBuilder.inputValueBgColor,
                this.$styleStore.magneticBuilder.inputTextColor,
                this.$styleStore.magneticBuilder.inputFontSize,
            ]);
        },
    },
    watch: {
        windingIndex() {
            this.renameError = null;
            this.lengthError = null;
        },
    },
    methods: {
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
            return options;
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
        <div class="labelpin-name-row">
            <label class="labelpin-name-label">Label</label>
            <input
                :key="nameFieldKey"
                type="text"
                class="labelpin-field labelpin-name-input"
                :style="fieldStyle"
                :class="fieldClass"
                :disabled="readOnly"
                :value="winding.name"
                :data-cy="dataTestLabel + '-WindingName'"
                v-tooltip="'Name of this winding. Sections, layers, turns and terminals refer to the winding by this name, so it must be unique.'"
                @change="commitName($event)"
            >
        </div>
        <div v-if="renameError" class="labelpin-problem" :data-cy="dataTestLabel + '-RenameError'">{{ renameError }}</div>

        <div class="labelpin-pins">
            <div class="labelpin-pins-header">
                <span>Terminals <span class="labelpin-count">{{ connections.length }}</span></span>
                <div v-if="!readOnly" class="labelpin-actions">
                    <button
                        v-if="!hasConnections"
                        type="button"
                        class="labelpin-add"
                        :data-cy="dataTestLabel + '-AddTerminals'"
                        v-tooltip="'Add the start and finish terminals of this winding'"
                        @click="addTerminals"
                    >
                        <i class="fa-solid fa-plus"></i><span>Add terminals</span>
                    </button>
                    <template v-else>
                        <button
                            type="button"
                            class="labelpin-add"
                            :disabled="hasEmptyTap"
                            :data-cy="dataTestLabel + '-AddTap'"
                            v-tooltip="hasEmptyTap ? 'Fill in the empty tap first' : 'Add a tap terminal (e.g. a center tap)'"
                            @click="addTap"
                        >
                            <i class="fa-solid fa-plus"></i><span>Add tap</span>
                        </button>
                        <button
                            type="button"
                            class="labelpin-add"
                            :data-cy="dataTestLabel + '-ClearTerminals'"
                            v-tooltip="'Remove all terminals of this winding'"
                            @click="clearTerminals"
                        >
                            <span>Clear</span>
                        </button>
                    </template>
                </div>
            </div>

            <div v-if="!hasConnections" class="labelpin-empty" :data-cy="dataTestLabel + '-NoTerminals'">No terminals stated for this winding.</div>

            <div v-else class="labelpin-table">
                <div class="labelpin-row labelpin-row-head">
                    <span>End</span>
                    <span>Pin</span>
                    <span>Type</span>
                    <span>Length (mm)</span>
                    <span class="labelpin-col-action"></span>
                </div>

                <div
                    v-for="(connection, index) in connections"
                    :key="index"
                    class="labelpin-row"
                    :data-cy="dataTestLabel + '-Connection-' + index"
                >
                    <select
                        class="labelpin-field"
                        :style="fieldStyle"
                        :class="fieldClass"
                        :disabled="readOnly"
                        :value="connection.end ?? ''"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-End'"
                        v-tooltip="'Which end of the winding this terminal takes: start (first turn wound), finish (last turn) or a tap'"
                        @change="updateConnection(index, 'end', $event.target.value)"
                    >
                        <option value="">not stated</option>
                        <option v-for="opt in endOptions" :key="opt" :value="opt">{{ endLabel(opt) }}</option>
                    </select>
                    <select
                        v-if="hasBobbinPins"
                        class="labelpin-field"
                        :style="fieldStyle"
                        :class="fieldClass"
                        :disabled="readOnly"
                        :value="connection.pinName ?? ''"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Pin'"
                        v-tooltip="'Bobbin pin this terminal goes to'"
                        @change="updateConnection(index, 'pinName', $event.target.value)"
                    >
                        <option value="">not stated</option>
                        <option v-for="opt in pinOptionsFor(connection)" :key="opt" :value="opt">{{ opt }}</option>
                    </select>
                    <input
                        v-else
                        type="text"
                        class="labelpin-field"
                        :style="fieldStyle"
                        :class="fieldClass"
                        :disabled="readOnly"
                        :value="connection.pinName ?? ''"
                        placeholder="not stated"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Pin'"
                        v-tooltip="'Name of the pin this terminal goes to (the bobbin lists no pins)'"
                        @change="updateConnection(index, 'pinName', $event.target.value.trim())"
                    >
                    <select
                        class="labelpin-field"
                        :style="fieldStyle"
                        :class="fieldClass"
                        :disabled="readOnly"
                        :value="connection.type ?? ''"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Type'"
                        v-tooltip="'Terminal type'"
                        @change="updateConnection(index, 'type', $event.target.value)"
                    >
                        <option value="">not stated</option>
                        <option v-for="opt in connectionTypeOptions" :key="opt" :value="opt">{{ connectionTypeLabel(opt) }}</option>
                    </select>
                    <input
                        type="number"
                        min="0"
                        step="any"
                        class="labelpin-field"
                        :style="fieldStyle"
                        :class="fieldClass"
                        :disabled="readOnly"
                        :value="leadLengthMm(connection)"
                        placeholder="not stated"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Length'"
                        v-tooltip="'Lead length from the last turn to the terminal, in mm. Leave blank if not known.'"
                        @change="updateLength(index, $event.target.value)"
                    >
                    <button
                        v-if="!readOnly"
                        type="button"
                        class="labelpin-remove labelpin-col-action"
                        :disabled="connections.length <= 2"
                        :data-cy="dataTestLabel + '-Connection-' + index + '-Remove'"
                        v-tooltip="connections.length <= 2 ? 'A winding with terminals needs at least two; use Clear to remove them all' : 'Remove this terminal'"
                        @click="removeConnection(index)"
                    >&times;</button>
                </div>
            </div>
            <div v-for="problem in connectionProblems" :key="problem" class="labelpin-problem" :data-cy="dataTestLabel + '-ConnectionProblem'">{{ problem }}</div>
            <div v-if="lengthError" class="labelpin-problem" :data-cy="dataTestLabel + '-LengthError'">{{ lengthError }}</div>
        </div>
    </div>
</template>

<style scoped>
.labelpin-wrapper {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
}

.labelpin-name-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.1rem;
}

.labelpin-name-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--p-primary);
    white-space: nowrap;
    margin: 0;
}

.labelpin-name-input {
    flex: 1 1 auto;
}

.labelpin-pins {
    border: 1px solid rgba(var(--p-primary-rgb), 0.18);
    border-radius: 8px;
    padding: 0.45rem 0.55rem 0.55rem;
    background: rgba(0, 0, 0, 0.18);
}

.labelpin-pins-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.78rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--p-primary);
    margin-bottom: 0.45rem;
}

.labelpin-count {
    font-weight: 600;
    color: rgba(255, 255, 255, 0.4);
    margin-left: 0.25rem;
}

.labelpin-add {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    font-size: 0.72rem;
    font-weight: 600;
    cursor: pointer;
    border: 1px solid rgba(var(--p-primary-rgb), 0.55);
    background: rgba(var(--p-primary-rgb), 0.18);
    color: var(--p-primary);
    transition: filter 0.15s, background 0.15s, opacity 0.15s;
}

.labelpin-add:not(:disabled):hover {
    filter: brightness(1.15);
}

.labelpin-add:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}

.labelpin-table {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
}

.labelpin-row {
    display: grid;
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1fr) minmax(0, 1.1fr) minmax(0, 0.9fr) 1.6rem;
    gap: 0.4rem;
    align-items: center;
}

.labelpin-row-head {
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: rgba(255, 255, 255, 0.45);
    padding: 0 0.1rem;
}

.labelpin-field {
    width: 100%;
    min-width: 0;
    border-radius: 6px;
    padding: 0.2rem 0.45rem;
    border: 1px solid rgba(255, 255, 255, 0.14);
    height: 1.85rem;
}

select.labelpin-field {
    cursor: pointer;
}

.labelpin-field:disabled {
    opacity: 0.55;
    cursor: not-allowed;
}

.labelpin-col-action {
    justify-self: center;
}

.labelpin-remove {
    width: 1.6rem;
    height: 1.6rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 6px;
    font-size: 1.05rem;
    line-height: 1;
    cursor: pointer;
    border: 1px solid rgba(var(--p-danger-rgb), 0.5);
    background: rgba(var(--p-danger-rgb), 0.15);
    color: var(--p-danger);
    transition: filter 0.15s, opacity 0.15s;
}

.labelpin-remove:not(:disabled):hover {
    filter: brightness(1.15);
}

.labelpin-remove:disabled {
    opacity: 0.3;
    cursor: not-allowed;
}

.labelpin-actions {
    display: flex;
    gap: 0.35rem;
}

.labelpin-empty {
    font-size: 0.78rem;
    opacity: 0.7;
}

.labelpin-problem {
    font-size: 0.75rem;
    color: var(--p-red-400);
}
</style>
