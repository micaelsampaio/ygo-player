import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { PostFx, PostFxOptions } from './render/post-fx';
// @ts-expect-error "three/addons/*" is a package.json exports alias; moduleResolution "node" cannot see its types (webpack resolves it).
import { Font, FontLoader } from 'three/addons/loaders/FontLoader.js';
import { EventBus } from '../scripts/event-bus';
import { getResolutionInfo } from '../scripts/use-device-resolution-info';
import { disposeSharedUnitPlane } from '../game/meshes/mesh-utils';

export interface YGOPlayerCoreEvents {
    resize: () => void;
    "on-timescale-change": (timeScale: number) => void;
}

export const globalUniforms = {
    time: { value: 0.0 }
};

export class YGOPlayerCore {
    public scene: THREE.Scene;
    public sceneOverlay: THREE.Scene;
    public canvas: HTMLCanvasElement;
    public camera: THREE.PerspectiveCamera;
    public textureLoader: THREE.TextureLoader;
    public fontLoader: FontLoader;
    public gltfLoader: GLTFLoader;
    public renderer: THREE.WebGLRenderer;
    public deltaTime: number;
    public unscaledDeltaTime: number;
    public fonts = new Map<string, Font>();
    public mapBounds: THREE.Object3D;
    public mobileMapBounds: THREE.Object3D;
    public events: EventBus<YGOPlayerCoreEvents>;
    public isMobileLayout: boolean;

    // time
    public timeScale: number;

    // internal
    private previousFrame: number;
    private isOverlayEnabled: boolean;
    private eventsController: AbortController;

    // globals
    public globalUniforms = globalUniforms;
    /** Bloom and vignette, when the field asks for them (see render/post-fx.ts). */
    private postFx: PostFx | null = null;
    /** Slim mode (core/slim-mode.ts): no shadow pass and no post-processing. */
    private slim = false;

    constructor({ canvas }: { canvas: HTMLCanvasElement }) {
        this.events = new EventBus();
        this.isOverlayEnabled = false;
        this.scene = new THREE.Scene();
        this.sceneOverlay = new THREE.Scene();
        this.canvas = canvas;
        this.deltaTime = 0;
        this.unscaledDeltaTime = 0;
        this.timeScale = 1;
        this.previousFrame = performance.now();
        this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
        this.fonts = new Map();
        this.textureLoader = new THREE.TextureLoader();
        this.gltfLoader = new GLTFLoader();
        this.fontLoader = new FontLoader();
        this.renderer = new THREE.WebGLRenderer({ canvas });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;

        const mapGeometry = new THREE.PlaneGeometry(36, 25);
        const mapMaterial = new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0, wireframe: true });
        this.mapBounds = new THREE.Mesh(mapGeometry, mapMaterial);
        this.mobileMapBounds = new THREE.Mesh(
            new THREE.PlaneGeometry(26, 25),
            new THREE.MeshBasicMaterial({ color: 0xff00ff, transparent: true, opacity: 0, wireframe: true })
        );

        this.scene.add(this.mapBounds);
        this.scene.add(this.mobileMapBounds);
        this.isMobileLayout = getResolutionInfo().isMobileLayout;

        this.eventsController = new AbortController();

        window.addEventListener("resize", this.resize.bind(this), { signal: this.eventsController.signal });
        window.addEventListener("orientationchange", this.resize.bind(this), { signal: this.eventsController.signal });
    }

    private resize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.postFx?.setSize(window.innerWidth, window.innerHeight);
        this.render();
        this.updateCamera();
        this.events.dispatch("resize");
    }

    /** Advances the clock (delta time, the shaders' time uniform) without drawing. */
    public tick() {
        const now = performance.now();
        this.unscaledDeltaTime = (now - this.previousFrame) / 1000;
        this.deltaTime = this.unscaledDeltaTime * this.timeScale;
        this.previousFrame = now;
        this.globalUniforms.time.value = now / 1000;
    }

    /** Whether the overlay scene and the post-processing are on (they change what a frame shows). */
    public renderFlags(): number {
        return (this.isOverlayEnabled ? 1 : 0) + (this.postFx && !this.slim ? 2 : 0);
    }

    /** Advances the clock and draws a frame. */
    public render() {
        this.tick();
        this.draw();
    }

    /** Draws a frame of the scene as it stands. */
    public draw() {
        if (this.postFx && !this.slim) {
            this.postFx.setOverlay(this.isOverlayEnabled);
            this.postFx.render();
            return;
        }

        this.renderer.render(this.scene, this.camera);

        if (this.isOverlayEnabled) {
            this.renderer.autoClear = false;
            this.renderer.clearDepth();
            this.renderer.render(this.sceneOverlay, this.camera);
            this.renderer.autoClear = true;
        }
    }

    public async loadGLTFAsync(url: string): Promise<GLTF> {
        const loader = new GLTFLoader();
        return new Promise((resolve, reject) => {
            loader.load(
                url,
                (gltf: GLTF) => resolve(gltf),
                undefined,
                (error) => reject(error as Error)
            );
        });
    }

    public async loadFontAsync(name: string, url: string): Promise<Font> {
        return new Promise((resolve) => {
            this.fontLoader.load(url, (font: Font) => {
                resolve(font);
                this.fonts.set(name, font);
            })
        })
    }

    /** Slim mode on/off: the shadow pass and the post-processing (bloom, vignette) are skipped while on. */
    public setSlim(slim: boolean) {
        this.slim = slim;
        this.renderer.shadowMap.enabled = !slim;
    }

    public isSlim(): boolean {
        return this.slim;
    }

    /** Turns on the post-processing (a field that asks for bloom). */
    public enablePostFx(opts: PostFxOptions = {}) {
        this.postFx?.dispose();
        this.postFx = new PostFx(this.renderer, this.scene, this.sceneOverlay, this.camera, opts);
        this.postFx.setSize(window.innerWidth, window.innerHeight);
    }

    public enableRenderOverlay() {
        this.isOverlayEnabled = true;
    }

    public disableRenderOverlay() {
        this.isOverlayEnabled = false;
        this.clearSceneOverlay();
    }

    public clearSceneOverlay() {
        while (this.sceneOverlay.children.length > 0) {
            this.sceneOverlay.remove(this.sceneOverlay.children[0]);
        }
    }

    updateCamera() {
        const box = new THREE.Box3().setFromObject(this.isMobileLayout ? this.mobileMapBounds : this.mapBounds);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        const activeBounds = this.isMobileLayout ? this.mobileMapBounds : this.mapBounds;
        ((activeBounds as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(0x00ff00);

        const sidebarWidth = this.isMobileLayout ? 0 : 300;
        const screenWidth = window.innerWidth - sidebarWidth;
        const screenHeight = window.innerHeight;

        const aspectRatio = screenWidth / screenHeight;
        const fov = this.camera.fov * (Math.PI / 180);
        const distanceHeight = Math.abs(size.y / 2 / Math.tan(fov / 2));
        const distanceWidth = Math.abs((size.x / 2) / Math.tan(fov / 2) / aspectRatio);
        const distance = Math.max(distanceHeight, distanceWidth) * 1.05;

        const cameraOffsetX = (sidebarWidth / window.innerWidth) * size.x;

        this.camera.position.set(center.x - cameraOffsetX / 2, center.y, distance);
        this.camera.lookAt(center.x - cameraOffsetX / 2, center.y, 0);

        this.camera.near = distance / 100;
        this.camera.far = distance * 100;
        this.camera.updateProjectionMatrix();
    }

    setTimeScale(value: number) {
        const changed = value !== this.timeScale;

        if (changed) {
            this.timeScale = value;
            this.events.dispatch("on-timescale-change", this.timeScale);
        }
    }

    /**
     * @param releaseGpu the canvas goes away for good (the web component was destroyed): dispose the
     * renderer and drop the WebGL context so its textures leave GPU memory. NOT for a config change,
     * where the next duel draws on the same canvas.
     */
    destroy(releaseGpu = false) {
        // Stop this duel's render loop — a new duel on the same canvas gets its
        // own renderer/loop, so leaving this one running leaks a frame per rematch.
        this.renderer.setAnimationLoop(null);
        this.postFx?.dispose();
        this.postFx = null;
        this.eventsController.abort();
        this.destroyScene(this.scene);
        this.destroyScene(this.sceneOverlay);
        disposeSharedUnitPlane();
        if (releaseGpu) {
            this.renderer.dispose();
            this.renderer.forceContextLoss();
        }
    }

    private destroyScene(scene: THREE.Scene) {
        scene.traverse((object) => {
            if (object instanceof THREE.Mesh) {
                if (object.geometry) {
                    object.geometry.dispose();
                }
                if (object.material) {
                    if (Array.isArray(object.material)) {
                        object.material.forEach((material) => material.dispose());
                    } else {
                        object.material.dispose();
                    }
                }
            }
        });

        // Remove all children
        while (scene.children.length > 0) {
            const child = scene.children[0];
            scene.remove(child);
        }
    }

    public setIsMobileLayout(isMobile: boolean) {
        if (this.isMobileLayout === isMobile) return;
        // Set first: resize() fits the camera to the layout's bounds.
        this.isMobileLayout = isMobile;
        this.resize();
    }
}