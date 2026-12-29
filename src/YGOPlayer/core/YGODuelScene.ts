import { buildHoloArena } from "./field-builders/holo-arena";
import { buildColiseum } from "./field-builders/coliseum";
import { FieldAnimator } from "./field-builders/layout";
import { DEFAULT_FIELD_THEME, FieldTheme, fieldTheme } from "./field-themes";
import * as THREE from "three";
import { mergeStaticDecor } from "../game/meshes/merge-static-decor";
import { YGOAnimationObject } from "../game/YGOAnimationObject";
import { YGOGameFieldObject } from "../game/YGOGameFieldObject";
import { YGOTurnPlayer } from "../game/YGOTurnPlayer";
import { PoolObjects } from "./PoolObjects";
import type { YGODuel } from "./YGODuel";
import { YGOEntity } from "./YGOEntity";
import { YGOUiElement } from "../types";
import { YGOMouseEvents } from "./components/YGOMouseEvents";
import { ActionUiMenu } from "../actions/ActionUiMenu";
import { YGOTimer } from "../game/YGOTimer";
import { YGOPhaseObject } from "../game/YGOPhaseObject";
import { YGOPlayerRemoteActions } from "ygo-core";
import { createAtlasSprite } from "../scripts/sprite";
import { YGOTaskSequence } from "./components/tasks/YGOTaskSequence";
import { ScaleTransition } from "../duel-events/utils/scale-transition";
import { Ease } from "../scripts/ease";
import { WaitForSeconds } from "../duel-events/utils/wait-for-seconds";
import { CallbackTransition } from "../duel-events/utils/callback";

const ATLAS_1_COORDS: Record<string, [number, number]> = {
    "ok": [0, 0],
    "cok": [0, 0],
    "ccok": [0, 0],
    "t": [1, 0],
    "w": [2, 0],
}

export class YGODuelScene {
    /**
     * If true, play random music from /music/ directory. If false, play default music.
     */
    public useRandomMusic: boolean = true;
    public selectedCardPlaceholder!: THREE.Object3D;
    public selectedCardPlaceholderMobile!: THREE.Object3D[];
    public handPlaceholder!: THREE.Object3D;
    public gameFields: YGOGameFieldObject[];
    /** The light that casts the field's shadows (off in slim mode, YGODuel.applySlimMode). */
    public mainLight: THREE.DirectionalLight | null = null;
    public turnPlayer!: YGOTurnPlayer;
    public timer!: YGOTimer;
    public duelPhase!: YGOPhaseObject;
    public diceObject!: THREE.Object3D;
    public coinObject!: THREE.Object3D;
    public middleOfTheFieldPivot: THREE.Vector3;
    private playerActionsPool: Map<number, Map<string, THREE.Object3D[]>>
    private persistentActionSprite: Map<number, THREE.Object3D | null> = new Map([[0, null], [1, null]])

    constructor(private duel: YGODuel) {
        this.gameFields = [];
        this.middleOfTheFieldPivot = new THREE.Vector3(0, 0, 0);
        this.playerActionsPool = new Map();
        this.playerActionsPool.set(0, new Map())
        this.playerActionsPool.set(1, new Map())
    }

    /**
     * Plays game music. If useRandomMusic is true, fetches /music/ index and plays a random file. Otherwise, plays default music.
     */
    public async createGameMusic() {
        if (this.useRandomMusic) {
            try {
                const res = await fetch(this.duel.createCdnUrl('/music/'));
                const html = await res.text();
                // Parse links from the directory index
                const parser = new DOMParser();
                const doc = parser.parseFromString(html, 'text/html');
                const links = Array.from(doc.querySelectorAll('a'));
                const musicFiles = links
                    .map(a => a.getAttribute('href'))
                    .filter(href => href && href.match(/\.(mp3)$/i))
                    .map(href => href!.startsWith('/') ? href! : '/music/' + href!);
                if (musicFiles.length === 0) throw new Error('No music files found');
                const randomMusic = musicFiles[Math.floor(Math.random() * musicFiles.length)];
                this.duel.soundController.playSound({
                    key: this.duel.createCdnUrl(randomMusic),
                    layer: "GAME_MUSIC",
                    volume: 0.2,
                    loop: true,
                    // Autoplay blocked: on the next click, while the duel is still there.
                    retryOnGesture: true,
                });
            } catch (e) {
                this.duel.logger.warn("YGODuelScene", "Failed to load music index or play music:", e);
            }
        } else {
            // Play default music
            this.duel.soundController.playSound({
                key: this.duel.createCdnUrl("/music/temp.mp3"),
                layer: "GAME_MUSIC",
                volume: 0.2,
                loop: true,
                retryOnGesture: true,
            });
        }
    }

    public createFields({ gameField, theme = fieldTheme(DEFAULT_FIELD_THEME) }: { gameField: THREE.Scene | null; theme?: FieldTheme }) {


        //const texture = this.duel.assets.getTexture(this.duel.createCdnUrl("/images/sprites/atlas_1.png"));

        const directionalLight = new THREE.DirectionalLight(0xffffff, 3 * theme.light);
        directionalLight.position.set(20, 40, 25);
        directionalLight.target.position.set(0, 0, 0);
        directionalLight.castShadow = !this.duel.core.isSlim();
        this.mainLight = directionalLight;
        directionalLight.shadow.mapSize.width = 1024;
        directionalLight.shadow.mapSize.height = 1024;
        directionalLight.shadow.camera.near = 0.5;
        directionalLight.shadow.camera.far = 100;
        directionalLight.shadow.camera.left = -15;
        directionalLight.shadow.camera.right = 15;
        directionalLight.shadow.camera.top = 15;
        directionalLight.shadow.camera.bottom = -15;
        directionalLight.shadow.bias = -0.0005;
        directionalLight.shadow.normalBias = 0.04;

        this.duel.core.scene.add(new THREE.AmbientLight('white', theme.light));
        this.duel.core.scene.add(directionalLight);
        this.duel.core.scene.add(directionalLight.target);

        if (gameField) {
            // The scenery's static blocks in one draw call per side (game/meshes/merge-static-decor.ts).
            mergeStaticDecor(gameField);
            const clonedGameField = gameField.clone();
            const gameFields = this.duel.perspective.playerPOV === 0 ? [gameField, clonedGameField] : [clonedGameField, gameField]

            gameFields[0].position.set(0, 0, 0);
            gameFields[0].rotateX(THREE.MathUtils.degToRad(90));
            gameFields[1].position.set(0, 0, 0);
            gameFields[1].rotateX(THREE.MathUtils.degToRad(90));
            gameFields[1].rotateY(THREE.MathUtils.degToRad(180));

            this.duel.core.scene.add(gameFields[0]);
            this.duel.core.scene.add(gameFields[1]);

            this.gameFields.push(new YGOGameFieldObject(this.duel, gameFields[0], this.duel.perspective.playerPOV));
            this.gameFields.push(new YGOGameFieldObject(this.duel, gameFields[1], 1 - this.duel.perspective.playerPOV));
        } else if (theme.build) {
            // A field generated in code: its scenery, the turn glow and pile highlights per side.
            // Bloom costs GPU time: phones (the mobile layout) get the field without it.
            if (theme.post && !this.duel.core.isMobileLayout) this.duel.core.enablePostFx(theme.post);
            const built = (theme.build === "holo" ? buildHoloArena : buildColiseum)(this.duel, this.duel.perspective.localSide);
            this.duel.core.scene.add(built.root);
            this.gameFields.push(new YGOGameFieldObject(this.duel, built.sides[0] as any, this.duel.perspective.playerPOV));
            this.gameFields.push(new YGOGameFieldObject(this.duel, built.sides[1] as any, 1 - this.duel.perspective.playerPOV));
            if (built.update) this.duel.entities.push(new FieldAnimator(built.update));
        }

        const selectedCardGeometry = new THREE.PlaneGeometry(7, 15);
        const selectedCardMobileGeometry = new THREE.PlaneGeometry(30, 11);
        const selectedCardMaterial = new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0, wireframe: false });
        this.selectedCardPlaceholder = new THREE.Mesh(selectedCardGeometry, selectedCardMaterial);
        this.selectedCardPlaceholder.position.set(-16.5, 0, 0.1);
        this.duel.core.scene.add(this.selectedCardPlaceholder);

        const selectedCardPlaceholder1 = new THREE.Mesh(selectedCardMobileGeometry, selectedCardMaterial);
        selectedCardPlaceholder1.position.set(0, 7, 0.1);
        this.duel.core.scene.add(selectedCardPlaceholder1);

        const selectedCardPlaceholder2 = new THREE.Mesh(selectedCardMobileGeometry, selectedCardMaterial);
        selectedCardPlaceholder2.position.set(0, -7, 0.1);
        this.duel.core.scene.add(selectedCardPlaceholder2);

        this.selectedCardPlaceholderMobile = [selectedCardPlaceholder1, selectedCardPlaceholder2];

        const handObjectGeometry = new THREE.PlaneGeometry(22, 4);
        const handObjectMaterial = new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0, wireframe: false });
        const handObject = new THREE.Mesh(handObjectGeometry, handObjectMaterial);
        this.duel.core.scene.add(handObject);
        this.handPlaceholder = handObject;

        this.duel.fields.forEach((field, playerIndex) => {
            field.graveyard.hoverObject = this.duel.duelScene.gameFields[playerIndex]?.gameObject.children.find(obj => obj.name === "GY_SELECTION_MESH");
            field.banishedZone.hoverObject = this.duel.duelScene.gameFields[playerIndex]?.gameObject.children.find(obj => obj.name === "B_SELECTION_MESH");

            if (field.graveyard.hoverObject) {
                field.graveyard.hoverObject.visible = false;
            }
            if (field.banishedZone.hoverObject) {
                field.banishedZone.hoverObject.visible = false;
            }
        });

        const fieldObjects = this.duel.assets.models.get(this.duel.createCdnUrl("/models/field_objects.glb"));


        this.diceObject = fieldObjects?.scene.children.find(child => child.name === "dice")!.clone()!;
        this.coinObject = fieldObjects?.scene.children.find(child => child.name === "coin")!.clone()!;

        this.duel.core.scene.add(this.diceObject);
        this.duel.core.scene.add(this.coinObject);

        this.diceObject.position.set(0, 0, -10);
        this.coinObject.position.set(0, 0, -10);

        this.diceObject.visible = false;
        this.coinObject.visible = false;
        this.middleOfTheFieldPivot = new THREE.Vector3(0, 0, 0);
        this.turnPlayer = new YGOTurnPlayer(this.duel);
        this.duelPhase = new YGOPhaseObject(this.duel);

        this.createEffects();
        this.createFieldButtons();


        this.duel.ygo.events.on("player-remote-action", data => this.onRemoteAction(data));

        this.duel.ygo.events.on("set-duel-turn", () => {
            this.clearPersistentActionSprites();
        })
    }

    private onRemoteAction(data: Parameters<YGODuelScene["processPlayerAction"]>[0]) {
        if (data.action === YGOPlayerRemoteActions.CancelContinuousOK) {
            this.hidePersistentActionSprite(data.player);
            return;
        }
        if (data.action === YGOPlayerRemoteActions.RevealExtraDeck || data.action === YGOPlayerRemoteActions.PickExtraDeckCard) {
            return;
        }
        // While catching up only the sign that stays on the board counts: the last action says whether it is there.
        if (this.duel.commands.isRecovering() && !this.isPersistentAction(data)) {
            this.hidePersistentActionSprite(data.player);
            return;
        }
        this.processPlayerAction(data);
    }

    /** The opponent's "Keep going" sign stays until they do something else. */
    private isPersistentAction({ player, action }: { player: number, action: YGOPlayerRemoteActions }) {
        return action === YGOPlayerRemoteActions.ContinuousOK && !this.duel.perspective.isPlayerPOV(player);
    }

    private hidePersistentActionSprite(player: number) {
        const sprite = this.persistentActionSprite.get(player);
        if (!sprite) return;
        sprite.visible = false;
        this.persistentActionSprite.set(player, null);
    }

    private createEffects() {
        const destroyModel = this.duel.assets.models.get(`${this.duel.config.cdnUrl}/models/destroy_effect.glb`)!;
        const destroyPool = new PoolObjects({
            name: "destroyEffect",
            amount: 1,
            create: () => {
                const gameObject = destroyModel.scene.clone();
                const animations = destroyModel.animations;
                const clone = new YGOAnimationObject({
                    gameObject,
                    animations
                });
                clone.playAll();
                this.duel.add(clone);
                return clone;
            }
        });
        this.duel.assets.createPool(destroyPool);
    }

    private createFieldButtons() {
        const globalMenuAction = new ActionUiMenu(this.duel, {
            eventType: "global-events-menu",
            eventData: { duel: this.duel }
        });


        const timerMenuAction = new ActionUiMenu(this.duel, {
            eventType: "timer-events-menu",
            eventData: { duel: this.duel }
        });

        const btn = new YGOFieldButton(this.duel, new THREE.Vector3(-7.7, 0, -0.3), () => {
            globalMenuAction.eventData.transform = btn.gameObject;
            this.duel.actionManager.setAction(globalMenuAction);
        });
        btn.gameObject.scale.set(1.2, 1.2, 1.2);

        const squareSize = 0.425;
        const squareSpacing = 0.18;
        const squareGeometry = new THREE.BoxGeometry(squareSize, squareSize / 6, 0.05);
        const squareMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });

        for (let i = 0; i < 3; i++) {
            const square = new THREE.Mesh(squareGeometry, squareMaterial);
            square.position.set(0, squareSpacing * (1 - i), 0.4);
            btn.gameObject.add(square);
        }

        const btnTimerPosition = new THREE.Vector3(-10.5, 0, -0.3);
        const btnTimer = new YGOFieldButton(this.duel, btnTimerPosition, () => {
            timerMenuAction.eventData.transform = btnTimer.gameObject;
            this.duel.actionManager.setAction(timerMenuAction);
        });
        btnTimer.gameObject.scale.set(2.5, 2.5, 1);

        this.timer = new YGOTimer(this.duel, btnTimerPosition);
    }

    private clearPersistentActionSprites() {
        this.persistentActionSprite.forEach((obj, player) => {
            if (obj) {
                obj.visible = false;
                this.persistentActionSprite.set(player, null);
            }
        });
    }

    private processPlayerAction({ player, action }: { player: number, action: YGOPlayerRemoteActions }) {

        // Clear any persistent ContinuousOK sprite when a new action comes in
        this.hidePersistentActionSprite(player);

        const pool = this.playerActionsPool.get(player)!;
        const actionPool = pool.get(action);
        let obj = actionPool?.find(obj => !obj.visible);
        let position = new THREE.Vector3(-1, 0, 7.5);
        // Every use, not only a new sprite's: a reused one must not keep the default height.
        if (this.duel.perspective.isPlayerPOV(player)) {
            position.y = this.duel.fields[this.duel.perspective.localSide].hand.getCardHandPivot() + 4
        } else {
            position.y = this.duel.fields[1 - this.duel.perspective.localSide].hand.getCardHandPivot() - 4
        }

        if (!obj) {
            const coords = ATLAS_1_COORDS[action] || ATLAS_1_COORDS.ok;
            const sprite = createAtlasSprite(this.duel, "/images/sprites/atlas_1.png", coords[0], coords[1], 8, 8);
            const spriteBg = createAtlasSprite(this.duel, "/images/sprites/atlas_1.png", 3, 0, 8, 8);
            spriteBg.scale.set(1, 1, 1);
            spriteBg.position.set(0, 0, 0);

            spriteBg.add(sprite);
            sprite.position.set(0, 0, 0.05);
            sprite.scale.set(0.8, 0.8, 0.8);

            const material = spriteBg.material as THREE.SpriteMaterial;
            material.color.set(this.duel.perspective.isPlayerPOV(player) ? 0x66aaff : 0xff7777);
            this.duel.core.scene.add(spriteBg);

            obj = spriteBg;
            // Kept for the next action of this kind once it is hidden (nothing filled the pool before).
            if (actionPool) actionPool.push(obj);
            else pool.set(action, [obj]);
        }

        obj.visible = true;
        obj.scale.set(0.2, 0.2, 0.2);
        obj.position.copy(position);

        const baseScale = new THREE.Vector3(0.3, 0.3, 0.3);


        let soundPath;

        switch (action) {
            case YGOPlayerRemoteActions.OK:
                soundPath = this.duel.createCdnUrl("/sounds/user_action_positive.ogg")
                break;
            case YGOPlayerRemoteActions.Thinking:
            case YGOPlayerRemoteActions.WAIT:
                soundPath = this.duel.createCdnUrl("/sounds/user_action_negative.ogg")
                break;
        }

        if (soundPath) {
            this.duel.soundController.playSound({ key: soundPath, volume: 0.4 });
        }

        const isContinuous = this.isPersistentAction({ player, action });

        if (isContinuous) {
            this.persistentActionSprite.set(player, obj);
        }

        this.duel.tasks.startTask(new YGOTaskSequence(
            new ScaleTransition({
                gameObject: obj,
                scale: baseScale.clone().multiplyScalar(1.2),
                duration: 0.2,
                ease: Ease.easeOutBack
            }),
            new ScaleTransition({
                gameObject: obj,
                scale: baseScale.clone().multiplyScalar(0.9),
                duration: 0.15,
                ease: Ease.easeInOut
            }),
            new ScaleTransition({
                gameObject: obj,
                scale: baseScale.clone(),
                duration: 0.25,
                ease: Ease.easeInOut
            }),
            ...(isContinuous ? [] : [
                new WaitForSeconds(0.5),
                new ScaleTransition({
                    gameObject: obj,
                    scale: new THREE.Vector3(0, 0, 0),
                    duration: 0.15,
                    ease: Ease.easeInOut
                }),
                new CallbackTransition(() => {
                    obj.visible = false;
                })
            ])
        ));

    }
}

class YGOFieldButton extends YGOEntity implements YGOUiElement {

    private hoverElement!: THREE.Mesh;

    constructor(private duel: YGODuel, private position: THREE.Vector3, private onClick: () => void) {
        super();

        const fieldObjects = this.duel.assets.models.get(this.duel.createCdnUrl("/models/field_objects.glb"));
        const buttonsRef = fieldObjects?.scene.children.find(child => child.name === "field_button")!;

        const hiddenClickMaterial = new THREE.MeshBasicMaterial({ color: 0x00555, transparent: true, opacity: 0 });
        const geometry = new THREE.BoxGeometry(1.65, 1.65, 0.1);
        const clickElement = new THREE.Mesh(geometry, hiddenClickMaterial);
        clickElement.position.copy(this.position);

        const btn = buttonsRef.clone();
        btn.rotation.set(THREE.MathUtils.degToRad(90), 0, 0);
        btn.position.set(0, 0, 0);

        const hoverMaterial = new THREE.MeshBasicMaterial({ color: 0x0055ff });
        this.hoverElement = btn.children.find(child => child.name === "hover_effect")! as THREE.Mesh;
        this.hoverElement.visible = false;
        this.hoverElement.material = hoverMaterial;

        clickElement.add(btn);

        this.gameObject = clickElement;
        this.duel.gameController.getComponent<YGOMouseEvents>("mouse_events")?.registerElement(this);

        this.duel.core.scene.add(this.gameObject);
    }

    onMouseClick(): void {
        this.onClick();
    }

    onMouseEnter(): void {
        this.hoverElement.visible = true;
    }

    onMouseLeave(): void {
        this.hoverElement.visible = false;
    }
}