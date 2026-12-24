import * as THREE from 'three';
import type { YGOMouseEvents } from "../core/components/YGOMouseEvents";
import { YGOComponent } from "../core/YGOComponent";
import type { YGODuel } from "../core/YGODuel";
import type { YGOAction } from '../core/components/YGOAction';
import type { CardZone } from '../game/CardZone';
import { createCardSelectionGeometry } from '../game/meshes/CardSelectionMesh';
import { MultipleTasks } from '../duel-events/utils/multiple-tasks';
import { PositionTransition } from '../duel-events/utils/position-transition';
import { ScaleTransition } from '../duel-events/utils/scale-transition';
import { MaterialOpacityTransition } from '../duel-events/utils/material-opacity';
import { YGOGameUtils } from 'ygo-core';
import { getResolutionInfo } from '../scripts/use-device-resolution-info';
import { YGOTimerUtils } from '../scripts/timer-utils';
import { getScreenPositionFromWorld } from '../scripts/ygo-utils';
import { selectionOpacity } from '../domain/assist-zones';

type CardSelectionType = "card" | "zone";

export class ActionCardSelection extends YGOComponent implements YGOAction {
    private duel: YGODuel;
    private mouseEvents: YGOMouseEvents;
    private cardSelectionZones: Map<string, { card: THREE.Mesh, zone: THREE.Mesh }>;
    private zones!: CardZone[];
    private isMultipleSelection: boolean;
    private selectionType: CardSelectionType;
    private selectedZones: CardZone[];
    private opacityValue: number;
    private showConfirm: boolean;
    private time: number;
    private timers: YGOTimerUtils;
    private onSelectionCompleted!: ((cardZone: CardZone) => void);
    private onMultipleSelectionCompleted!: ((cardZone: CardZone[]) => void);
    public unsubscribeKeyEvents?: () => void;
    /** Identifies the current selection (see isSelecting). */
    private selectionId: number = 0;
    private selecting: boolean = false;
    /** The engine's own question (a held prompt): a click beside the frames never drops it. */
    private held: boolean = false;
    /** While true, clicks on the board and Esc leave this selection alone (YGOMapClick, CardZone, YGODuel). */
    public uncancellable: boolean = false;
    public readonly asking = true;
    /** What is being chosen, for `n` picked so far: the line over the board (none for the engine's own question). */
    private titleFor: ((n: number) => string) | null = null;
    /** The glow put back after a menu or an animation took it down: not a new question. */
    private again: boolean = false;
    private reducedMotion: MediaQueryList | null;

    constructor({ duel }: { duel: YGODuel }) {
        super("");
        this.duel = duel;
        this.timers = new YGOTimerUtils();
        this.cardSelectionZones = new Map();
        this.showConfirm = true;
        this.selectedZones = [];
        this.selectionType = "zone";
        this.isMultipleSelection = false;
        this.opacityValue = 1;
        this.time = 0;
        this.mouseEvents = duel.gameController.getComponent<YGOMouseEvents>("mouse_events")!;
        this.reducedMotion = typeof window !== "undefined" && typeof window.matchMedia === "function"
            ? window.matchMedia("(prefers-reduced-motion: reduce)")
            : null;
    }

    /** Whether selection `id` (from startSelection) is still showing and unanswered. */
    public isSelecting(id: number): boolean {
        return this.selecting && this.selectionId === id && this.duel.actionManager.action === this;
    }

    public onActionStart(): void {
        this.hideAllSelectionCards();

        // Not when it only comes back: the card whose text is being read stays selected.
        if (getResolutionInfo().isMobile && !this.again) {
            this.duel.gameActions.setSelectedCard({ card: null });
        }

        // Background: a held play's cancel (ui/menus/cancel-held-play.ts) goes ahead of dismissing the glow.
        this.unsubscribeKeyEvents = this.duel.globalHotKeysManager.on("escPressed", () => {
            if (!this.held) this.duel.events.dispatch("clear-ui-action");
        }, { background: true });

        for (const cardzone of this.zones) {

            const cardZoneData = this.cardSelectionZones.get(cardzone.zone)!;

            if (this.selectionType === "zone") {
                cardZoneData.zone.visible = true;
            } else {
                const card = cardzone.getCardReference();
                if (card) {
                    if (YGOGameUtils.isAttack(card)) {
                        cardZoneData.card.rotation.z = 0;
                    } else {
                        cardZoneData.card.rotation.z = THREE.MathUtils.degToRad(90);
                    }
                } else {
                    cardZoneData.card.rotation.z = 0;
                }
                cardZoneData.card.visible = true;
            }
            cardzone.onClickCb = () => this.onCardZoneClick(cardzone);
        }

        this.mouseEvents.onClickCb = ({ elements }) => {
            if (elements.length > 0) {
                const clickElement = elements[0].object;
                const selectedZone = this.zones.find(zone => zone.gameObject === clickElement);

                if (selectedZone) {
                    return;
                }
            }

            if (!this.held) this.cancelSelection();
        };

        this.showSelectionMenu();
    }

    /** The line that says what to choose, with Cancel, and (several picks) the Confirm button. */
    private showSelectionMenu() {
        const emz1 = this.duel.fields[0].extraMonsterZone[0].gameObject.position;
        const emz2 = this.duel.fields[0].extraMonsterZone[1].gameObject.position;
        const middlePoint = emz1.clone().add(emz2).multiplyScalar(0.5);
        const screenPoint = getScreenPositionFromWorld(this.duel, middlePoint);


        this.duel.events.dispatch("set-ui-action", {
            type: "card-multiple-selection-menu",
            data: {
                confirmButtonPivot: screenPoint,
                showConfirm: this.isMultipleSelection ? this.showConfirm : false,
                onCompleted: this.onMultipleSelectionCompletedClick.bind(this),
                title: this.held ? undefined : this.titleFor?.(this.selectedZones.length) ?? "Choose a zone",
                onCancel: () => this.cancelSelection()
            }
        });
    }

    public onActionEnd(): void {
        this.selecting = false;
        this.clear();
        // this.duel.events.dispatch("clear-ui-action");
        this.unsubscribeKeyEvents?.();
        this.unsubscribeKeyEvents = undefined;
    }

    private clear() {
        // Answered or taken down: nothing left to protect.
        this.uncancellable = false;
        this.mouseEvents.onClickCb = null;
        this.hideAllSelectionCards();
        this.zones.forEach(zone => zone.onClickCb = null);
    }

    /** Answered: the board is free before what follows (the next selection, a command). */
    private finish() {
        this.clear();
        this.duel.events.dispatch("clear-ui-action");
    }

    private hideAllSelectionCards() {
        for (const [, zoneData] of this.cardSelectionZones) {
            zoneData.card.visible = false;
            zoneData.zone.visible = false;
        }
    }

    /**
     * Returns an id for isSelecting(). `held`: the
     * engine waits for this answer, so the player can't dismiss it; `again`: it is only put back.
     */
    public startSelection({ zones, showConfirm = true, selectionType, onSelectionCompleted, held = false, again = false, title }: { zones: CardZone[], selectionType: CardSelectionType, showConfirm?: boolean, onSelectionCompleted: (cardZone: CardZone) => void, held?: boolean, again?: boolean, title?: string }): number {
        this.held = held;
        this.again = again;
        this.titleFor = title ? () => title : null;
        this.selectedZones = [];
        this.selectionId++;
        this.time = 0;
        this.selectionType = selectionType;
        this.isMultipleSelection = false;
        this.zones = zones;
        this.showConfirm = showConfirm;
        this.onSelectionCompleted = onSelectionCompleted;
        this.duel.actionManager.setAction(this);
        this.selecting = this.duel.actionManager.action === this;
        this.uncancellable = held && this.selecting;
        return this.selectionId;
    }

    public startMultipleSelection({ zones, selectionType, showConfirm = true, onSelectionCompleted, titleFor }: { zones: CardZone[], showConfirm?: boolean, selectionType: CardSelectionType, onSelectionCompleted: (cardZones: CardZone[]) => void, titleFor?: (chosen: number) => string }): void {
        this.time = 0;
        this.selectionType = selectionType;
        this.isMultipleSelection = true;
        this.held = false;
        this.again = false;
        this.titleFor = titleFor ?? ((n) => `Choose cards (${n} chosen)`);
        this.zones = zones;
        this.showConfirm = showConfirm;
        this.selectedZones = [];
        this.zones.forEach(zone => zone.onClickCb = () => this.onCardZoneClick(zone));
        this.onMultipleSelectionCompleted = onSelectionCompleted;
        this.selectionId++;

        this.duel.actionManager.setAction(this);

        if (zones.length === 0) {
            this.timers.setTimeout(() => {
                onSelectionCompleted([]);
            }, 10);
        }
    }

    public cancelSelection() {
        this.selecting = false;
        this.clear();
        this.duel.actionManager.clearAction();
        this.duel.events.dispatch("clear-ui-action");
    }

    private onCardZoneClick(zone: CardZone) {
        if (this.isMultipleSelection) {
            this.selectedZones.push(zone);
            if (this.selectionType === "zone") {
                this.cardSelectionZones.get(zone.zone)!.zone.visible = false;
            } else {
                this.cardSelectionZones.get(zone.zone)!.card.visible = false;
            }

            this.clickOnZone(zone.position);

            zone.onClickCb = () => { };

            let availableZones = false;
            if (this.selectionType === "zone") {
                availableZones = Array.from(this.cardSelectionZones.values()).some(c => c.zone.visible);
            } else {
                availableZones = Array.from(this.cardSelectionZones.values()).some(c => c.card.visible);
            }

            if (!availableZones) {
                this.onMultipleSelectionCompletedClick();
            } else {
                this.showSelectionMenu(); // the count
            }
        } else {
            this.selecting = false;
            this.finish();
            this.onSelectionCompleted(zone);
            this.clickOnZone(zone.position);
        }
    }

    private onMultipleSelectionCompletedClick() {
        this.finish();
        this.onMultipleSelectionCompleted(this.selectedZones);
    }

    //////////

    private createCardSelection(position: THREE.Vector3, rotation: THREE.Euler) {
        const cardSelection = createCardSelectionGeometry(2.65, 3.7, 0.12);
        const material = new THREE.MeshBasicMaterial({ color: 0xffff00, opacity: 1, transparent: true });
        const cardSelectionMesh = new THREE.Mesh(cardSelection, material);

        cardSelectionMesh.position.copy(position);
        cardSelectionMesh.rotation.copy(rotation);
        cardSelectionMesh.position.z += 0.01;
        cardSelectionMesh.visible = false;
        this.duel.core.scene.add(cardSelectionMesh);

        return cardSelectionMesh;
    }

    private createCardZoneSelection(position: THREE.Vector3, rotation: THREE.Euler) {

        const cardSelection = createCardSelectionGeometry(3.9, 3.9, 0.125);
        const material = new THREE.MeshBasicMaterial({ color: 0xffff00, opacity: 1, transparent: true });
        const cardSelectionMesh = new THREE.Mesh(cardSelection, material);

        cardSelectionMesh.position.copy(position);
        cardSelectionMesh.rotation.copy(rotation);
        cardSelectionMesh.position.z += 0.01;
        cardSelectionMesh.visible = false;
        this.duel.core.scene.add(cardSelectionMesh);

        return cardSelectionMesh;
    }

    public createCardSelections() {
        for (const field of this.duel.fields) {
            for (const cardZone of field.monsterZone) {
                const card = this.createCardSelection(cardZone.position, cardZone.rotation);
                const zone = this.createCardZoneSelection(cardZone.position, cardZone.rotation);
                this.cardSelectionZones.set(cardZone.zone, { card, zone });
            }

            for (const cardZone of field.spellTrapZone) {
                const card = this.createCardSelection(cardZone.position, cardZone.rotation);
                const zone = this.createCardZoneSelection(cardZone.position, cardZone.rotation);
                zone.scale.y = 0.9;
                this.cardSelectionZones.set(cardZone.zone, { card, zone });
            }

            const fieldSpellCardZone = field.fieldZone;
            const fieldSpellCard = this.createCardSelection(fieldSpellCardZone.position, fieldSpellCardZone.rotation);
            const fieldSpellZone = this.createCardZoneSelection(fieldSpellCardZone.position, fieldSpellCardZone.rotation);
            this.cardSelectionZones.set(fieldSpellCardZone.zone, { card: fieldSpellCard, zone: fieldSpellZone });
        }

        for (const cardZone of this.duel.fields[0].extraMonsterZone) {
            const card = this.createCardSelection(cardZone.position, cardZone.rotation);
            const zone = this.createCardZoneSelection(cardZone.position, cardZone.rotation);
            this.cardSelectionZones.set(`EMZ-${cardZone.zoneData.zoneIndex}`, { card, zone });
            this.cardSelectionZones.set(`EMZ2-${cardZone.zoneData.zoneIndex}`, { card, zone });
        }
    }

    private clickOnZone(position: THREE.Vector3) {

        const zoneClick = this.createCardZoneSelection(position, new THREE.Euler(0, 0, 0));
        zoneClick.visible = true;

        const targetPosition = position.clone();
        targetPosition.z += 0.35;
        const scale = zoneClick.scale.clone();
        scale.multiplyScalar(1.3);

        const seq = new MultipleTasks(
            new PositionTransition({
                gameObject: zoneClick,
                position: targetPosition,
                duration: 0.15
            }),
            new ScaleTransition({
                gameObject: zoneClick,
                scale,
                duration: 0.15
            }),
            new MaterialOpacityTransition({
                material: zoneClick.material,
                opacity: 0,
                duration: 0.15
            })
        )
        this.duel.tasks.startTask(seq, {
            onCompleted: () => {
                this.duel.core.scene.remove(zoneClick);
            }
        });
    }

    public updateAction(): void {

        this.time += this.duel.core.unscaledDeltaTime * 10;
        // prefers-reduced-motion: a steady glow instead of the pulse.
        this.opacityValue = selectionOpacity(this.time, !!this.reducedMotion?.matches);

        for (const [, zoneData] of this.cardSelectionZones) {
            const cardMaterial = zoneData.card.material as THREE.Material;
            const zoneMaterial = zoneData.zone.material as THREE.Material;
            cardMaterial.opacity = this.opacityValue;
            zoneMaterial.opacity = this.opacityValue;
        }
    }
}