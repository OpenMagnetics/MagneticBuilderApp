<script>
import {
    AmbientLight, Box3, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, HemisphereLight, MathUtils, Mesh, MeshStandardMaterial,
    PerspectiveCamera, Raycaster, Scene, Spherical, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'

/** The fixed views. */
export const PieceView = Object.freeze({ Corner: 'corner', Front: 'front', Side: 'side', Top: 'top' });

const VIEW_DIRECTIONS = Object.freeze({
    [PieceView.Corner]: { from: [0.75, 0.5, 1], up: [0, 1, 0] },
    [PieceView.Front]: { from: [0, 0, 1], up: [0, 1, 0] },
    [PieceView.Side]: { from: [1, 0, 0], up: [0, 1, 0] },
    [PieceView.Top]: { from: [0, 1, 0], up: [0, 0, -1] },
});

// A press that moves less than this is a click on a piece, not a turn of the view.
const CLICK_PIXELS = 4;
const KEY_TURN = 0.12;

/**
 * The three.js canvas of the bench's 3D view (ABT #3925): draws the pieces it is given, turns and zooms, and says which
 * piece was pressed. It knows nothing of magnetics: MagneticPiecesView decides what the pieces are and how they look.
 *
 * `pieces`: [{ key, positions }] (mm, Float32Array); `looks`: { key: { color, roughness, metalness, shift, opacity, glow } }.
 * The three.js objects stay out of Vue's reactivity: they are plain fields of the instance.
 */
export default {
    // What the bench's tests and MagneticPiecesView read of a closed component.
    expose: ['scene', 'look', 'project'],
    props: {
        pieces: { type: Array, required: true },
        looks: { type: Object, required: true },
        description: { type: String, required: true },
        dataTestLabel: { type: String, required: true },
    },
    emits: ['piecePressed', 'turned', 'drawn'],
    watch: {
        pieces: { handler: 'rebuild' },
        looks: { handler: 'applyLooks', deep: true },
    },
    created() {
        this.scene = new Scene();
        this.meshes = new Map();
        this.view = PieceView.Corner;
    },
    mounted() {
        this.renderer = new WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        const canvas = this.renderer.domElement;
        canvas.tabIndex = 0;
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('data-cy', this.dataTestLabel + '-canvas');
        canvas.setAttribute('aria-label', this.description);
        this.$refs.host.appendChild(canvas);
        // three.js reads no CSS variables: it is given the colour the page paints behind it.
        this.scene.background = new Color(getComputedStyle(this.$refs.host).backgroundColor);
        this.camera = new PerspectiveCamera(32, 1, 0.1, 1000);
        // Light from all round, so that no face goes black when the part is turned, and one lamp that follows the camera.
        this.scene.add(new HemisphereLight('#ffffff', '#8a8f96', 2));
        this.scene.add(new AmbientLight('#ffffff', 0.25));
        const lamp = new DirectionalLight('#ffffff', 1.9);
        lamp.position.set(0.6, 1, 0.8);
        this.camera.add(lamp);
        this.scene.add(this.camera);
        this.controls = new OrbitControls(this.camera, canvas);
        this.controls.enableDamping = true;
        this.controls.addEventListener('start', () => { this.view = null; this.$emit('turned'); });
        canvas.addEventListener('pointerdown', (event) => { this.pressedAt = [event.clientX, event.clientY]; });
        canvas.addEventListener('pointerup', this.released);
        canvas.addEventListener('keydown', this.keyed);
        // The canvas follows its space: a panel opening beside it, a dock tab, the window.
        this.observer = new ResizeObserver(() => this.fitToHost());
        this.observer.observe(this.$refs.host);
        this.fitToHost();
        this.rebuild();
        const draw = () => {
            this.frame = requestAnimationFrame(draw);
            this.controls.update();
            this.renderer.render(this.scene, this.camera);
            this.$emit('drawn');
        };
        draw();
    },
    beforeUnmount() {
        cancelAnimationFrame(this.frame);
        this.observer.disconnect();
        this.controls.dispose();
        this.clear();
        this.renderer.dispose();
        // Browsers keep few WebGL contexts: give this one back now.
        this.renderer.forceContextLoss();
    },
    methods: {
        clear() {
            for (const mesh of this.meshes.values()) {
                this.scene.remove(mesh);
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
            this.meshes.clear();
        },
        rebuild() {
            this.clear();
            for (const { key, positions } of this.pieces) {
                const geometry = new BufferGeometry();
                geometry.setAttribute('position', new BufferAttribute(positions, 3));
                geometry.computeVertexNormals();
                geometry.computeBoundingBox();
                const mesh = new Mesh(geometry, new MeshStandardMaterial({ side: DoubleSide }));
                mesh.userData.key = key;
                this.meshes.set(key, mesh);
                this.scene.add(mesh);
            }
            this.applyLooks();
            if (this.pieces.length > 0) this.look(this.view ?? PieceView.Corner);
        },
        applyLooks() {
            for (const [key, mesh] of this.meshes) {
                const look = this.looks[key];
                if (look == null) throw new Error(`The 3D view has no look for its piece '${key}'`);
                const { material } = mesh;
                material.color.set(look.color);
                material.roughness = look.roughness;
                material.metalness = look.metalness;
                material.emissive.set(look.glow ?? '#000000');
                const seeThrough = look.opacity < 1;
                if (material.transparent !== seeThrough) {
                    material.transparent = seeThrough;
                    material.needsUpdate = true;
                }
                material.opacity = look.opacity;
                material.depthWrite = !seeThrough;
                mesh.renderOrder = seeThrough ? 1 : 0;
                mesh.visible = look.opacity > 0;
                mesh.position.set(0, look.shift, 0);
            }
        },
        fitToHost() {
            const { clientWidth, clientHeight } = this.$refs.host;
            if (clientWidth === 0 || clientHeight === 0) return;
            this.renderer.setSize(clientWidth, clientHeight);
            this.camera.aspect = clientWidth / clientHeight;
            this.camera.updateProjectionMatrix();
            if (this.view != null && this.meshes.size > 0) this.look(this.view);
        },
        /** The whole of what is shown, from one of the fixed views. */
        look(view) {
            if (!(view in VIEW_DIRECTIONS)) throw new Error(`Unknown 3D view '${view}'`);
            this.view = view;
            const box = new Box3();
            for (const mesh of this.meshes.values()) {
                if (mesh.visible) box.union(mesh.geometry.boundingBox.clone().translate(mesh.position));
            }
            if (box.isEmpty()) return;
            const centre = box.getCenter(new Vector3());
            const size = box.getSize(new Vector3());
            const direction = new Vector3(...VIEW_DIRECTIONS[view].from).normalize();
            // OrbitControls turns about the camera's up, which has to stay the part's axis: the top view leans a hair.
            if (view === PieceView.Top) direction.set(0, 1, 1e-4).normalize();
            const { camera } = this;
            camera.up.set(0, 1, 0);
            camera.position.copy(centre).add(direction);
            camera.lookAt(centre);
            camera.updateMatrixWorld();
            const axes = [new Vector3(), new Vector3(), new Vector3()];
            camera.matrixWorld.extractBasis(...axes);
            const [across, up, depth] = axes.map((axis) => (Math.abs(axis.x) * size.x + Math.abs(axis.y) * size.y + Math.abs(axis.z) * size.z) / 2);
            const slope = Math.tan(MathUtils.degToRad(camera.fov / 2));
            const distance = Math.max(up / slope, across / slope / camera.aspect) * 1.12 + depth;
            camera.position.copy(centre).addScaledVector(direction, distance);
            camera.near = distance / 100;
            camera.far = distance * 20;
            camera.updateProjectionMatrix();
            this.controls.target.copy(centre);
            this.controls.update();
        },
        /** Where a point of the part (mm) is on the canvas, in its pixels. */
        project(point) {
            const { clientWidth, clientHeight } = this.$refs.host;
            const at = new Vector3(...point).project(this.camera);
            return [(at.x + 1) / 2 * clientWidth, (1 - at.y) / 2 * clientHeight];
        },
        released(event) {
            if (this.pressedAt == null || Math.hypot(event.clientX - this.pressedAt[0], event.clientY - this.pressedAt[1]) > CLICK_PIXELS) return;
            const box = this.renderer.domElement.getBoundingClientRect();
            const ray = new Raycaster();
            ray.setFromCamera(new Vector2((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2), this.camera);
            const [hit] = ray.intersectObjects([...this.meshes.values()].filter((mesh) => mesh.visible));
            this.$emit('piecePressed', hit?.object.userData.key ?? null);
        },
        keyed(event) {
            const turn = { ArrowLeft: [-KEY_TURN, 0], ArrowRight: [KEY_TURN, 0], ArrowUp: [0, -KEY_TURN], ArrowDown: [0, KEY_TURN] }[event.key];
            if (turn == null) return;
            event.preventDefault();
            this.view = null;
            this.$emit('turned');
            const arm = this.camera.position.clone().sub(this.controls.target);
            const place = new Spherical().setFromVector3(arm);
            place.theta += turn[0];
            place.phi = MathUtils.clamp(place.phi + turn[1], 0.05, Math.PI - 0.05);
            this.camera.position.copy(this.controls.target).add(arm.setFromSpherical(place));
        },
    },
}
</script>

<template>
    <div ref="host" class="pieces-canvas"></div>
</template>

<style scoped>
.pieces-canvas {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--p-dark);
}
.pieces-canvas :deep(canvas) {
    display: block;
}
.pieces-canvas :deep(canvas:focus-visible) {
    outline: 2px solid var(--p-warning);
    outline-offset: -2px;
}
</style>
