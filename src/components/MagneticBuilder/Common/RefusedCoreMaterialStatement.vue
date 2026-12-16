<script>
/**
 * What the builder says while MKF refuses the design's copy of its core material
 * (useRefusedCoreMaterialStore): nothing is computed with it until it is updated (Alf, 2026-10-27).
 * One wording for every place that withholds a result for that reason: Core Info, Coil Info and the
 * temperature view.
 */
export default {
    props: {
        // { name, message } of useRefusedCoreMaterialStore().of(...): MKF's reason is the tooltip.
        refusal: {
            type: Object,
            required: true,
        },
        dataCy: {
            type: String,
            required: true,
        },
    },
}
</script>

<template>
    <h6
        :data-cy="dataCy"
        v-tooltip="refusal.message"
        class="text-danger my-2"
    >The core material {{ refusal.name }} must be updated: the engine refuses this design's copy of its data, so nothing is computed with it. Update it to the library's copy, or choose another material.</h6>
</template>
