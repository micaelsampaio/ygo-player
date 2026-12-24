import * as THREE from 'three';
import { YGOComponent } from "../YGOComponent";
import type { YGODuel } from "../YGODuel";
import { YGOUiElement } from '../../types';
import { EventBus } from '../../scripts/event-bus';
import { bindTouchContextMenu } from './touch-context-menu';
import { openCardDetail } from '../../domain/readable-card';

/** A registered element, as seen from its game object (set by registerElement). */
type UiElementRef = YGOUiElement & { isGameHandZone?: boolean; handIndex?: number };
type UiObject = THREE.Object3D & { uiElementRef?: UiElementRef };
type UiIntersection = THREE.Intersection<UiObject>;
type MouseClickArgs = { event: MouseEvent; elements: UiIntersection[] };

export interface YGOMouseEventsEvents {
    click: (args: MouseClickArgs) => void;
}

/**
 * Drags that start on a game object (YGOHandDrag: a card dragged from the hand) get the pointer
 * events here; while one is dragging, hover and click handling stand aside.
 */
export interface YGOPointerDragHandler {
    /** A pointer went down on the canvas over `element` (the hand card preferred, as for clicks). */
    onPointerDown(event: PointerEvent, element: YGOUiElement | null): void;
    onPointerMove(event: PointerEvent): void;
    onPointerUp(event: PointerEvent): void;
    onPointerCancel(event: PointerEvent): void;
    isDragging(): boolean;
    /** Lets go of the card (a hold in place opened its text instead). */
    cancel?(): void;
    /** True once for the click that ends a drag (it is not a click on what lies under the pointer). */
    consumeClick(): boolean;
}

/** Marks a click its element fully answered (a double-click's pick): nothing else takes it. */
export function markClickHandled(event: MouseEvent) {
    (event as MouseEvent & { ygoClickHandled?: boolean }).ygoClickHandled = true;
}

/** A touch held this long without moving opens a card's text, or the pile zone's menu (its right click). */
export const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 10;
/** A browser's own contextmenu after a long-press / the menu key (Android, Windows): already handled. */
const CONTEXT_MENU_ECHO_MS = 800;

/** Shift+F10 or the menu key: the keyboard's right click. */
export function isMenuKey(event: Pick<KeyboardEvent, "key" | "shiftKey">): boolean {
    return event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
}

/** R on its own: read the card under the pointer (Ctrl/Cmd+R stays the browser's reload). */
export function isReadKey(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">): boolean {
    return (event.key === "r" || event.key === "R") && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** A field that takes letters: R is a letter there. */
function isTextField(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    return !!el && typeof el.tagName === "string" && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

function isTypingTarget(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    if (!el || typeof el.tagName !== "string") return false;
    return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName) || !!el.closest?.("[role=dialog],[role=menu]");
}

function isClickHandled(event: MouseEvent): boolean {
    return !!(event as MouseEvent & { ygoClickHandled?: boolean }).ygoClickHandled;
}

export class YGOMouseEvents extends YGOComponent {
    private elements: Set<YGOUiElement>;
    private camera: THREE.Camera;
    private raycaster: THREE.Raycaster;
    /** The game object pressed on mouse down (compared on mouse up / click). */
    private mouseDownElement: UiObject | null;
    private hoverElement: YGOUiElement | null;
    /** The last pointer position on the board (the keyboard's open / menu acts there). */
    private lastPointer = { clientX: 0, clientY: 0 };
    private longPress: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null;
    /** The click that ends a long-press (it opened the menu, it is not also a tap). */
    private swallowClick = false;
    private contextMenuOpenedAt = -Infinity;
    private releaseGuard: AbortController | null = null;
    private unbindTouchContextMenu?: () => void;
    private onKeyDown = (event: KeyboardEvent) => this.event_OnKeyDown(event);
    public mousePositionOnScreen: THREE.Vector2 = new THREE.Vector2(0, 0);
    public events: EventBus<YGOMouseEventsEvents>;

    public onClickCb: ((args: MouseClickArgs) => void) | null | undefined;
    public dragHandler: YGOPointerDragHandler | null = null;
    // Spread as React props on the player root (YgoDuelApp), whose handlers get React mouse events.
    public eventsReference: any = {};

    constructor(private duel: YGODuel) {
        super("mouse_events");
        this.elements = new Set();
        this.camera = duel.core.camera;
        this.raycaster = new THREE.Raycaster();
        this.hoverElement = null;
        this.mouseDownElement = null;
        this.events = new EventBus();
    }

    public start(): void {
        this.eventsReference.onMouseDown = this.event_OnMouseDown.bind(this);
        this.eventsReference.onMouseUp = this.event_OnMouseUp.bind(this);
        this.eventsReference.onMouseMove = this.event_OnMouseMove.bind(this);
        this.eventsReference.onClick = this.event_OnMouseClick.bind(this);
        // Pointer events (mouse and touch alike) only feed drags; clicks and hover stay on the mouse events.
        this.eventsReference.onPointerDown = (e: { nativeEvent: PointerEvent }) => this.event_OnPointerDown(e.nativeEvent);
        this.eventsReference.onPointerMove = (e: { nativeEvent: PointerEvent }) => { this.trackLongPress(e.nativeEvent); this.dragHandler?.onPointerMove(e.nativeEvent); };
        this.eventsReference.onPointerUp = (e: { nativeEvent: PointerEvent }) => { this.cancelLongPress(); this.dragHandler?.onPointerUp(e.nativeEvent); };
        this.eventsReference.onPointerCancel = (e: { nativeEvent: PointerEvent }) => { this.cancelLongPress(); this.dragHandler?.onPointerCancel(e.nativeEvent); };
        // A pile zone's menu: right click (only on the zones that have one), long-press, menu key.
        this.eventsReference.onContextMenu = (e: { nativeEvent: MouseEvent }) => this.event_OnContextMenu(e.nativeEvent);
        if (typeof document !== "undefined") {
            document.addEventListener("keydown", this.onKeyDown);
            this.unbindTouchContextMenu = bindTouchContextMenu(document);
        }
    }

    /** The pile zone under the pointer that has a menu (Deck, Extra Deck), if any. */
    private menuElementAt(event: { clientX: number; clientY: number }): YGOUiElement | null {
        const element = this.elementAt(event);
        return element?.onMouseContextMenu ? element : null;
    }

    private elementAt(event: { clientX: number; clientY: number }): YGOUiElement | null {
        const elements = this.getIntersectsElements(event as MouseEvent);
        return (this.getCardInHandFromInterseptions(elements)?.object ?? elements[0]?.object)?.uiElementRef ?? null;
    }

    private event_OnContextMenu(event: MouseEvent) {
        // A held play's cancel (cancel-held-play.ts) or a dialog already took this right click.
        if (event.defaultPrevented) return;
        const element = this.menuElementAt(event);
        if (!element) return;
        event.preventDefault();
        if (performance.now() - this.contextMenuOpenedAt < CONTEXT_MENU_ECHO_MS) return;
        this.openContextMenu(element, event);
    }

    private openContextMenu(element: YGOUiElement, event: MouseEvent) {
        this.contextMenuOpenedAt = performance.now();
        element.onMouseContextMenu!(event);
    }

    private startLongPress(event: PointerEvent) {
        this.cancelLongPress();
        this.swallowClick = false;
        if (event.pointerType !== "touch") return;
        // A sheet, the log or a window lies over the board here: the hold is on that.
        const canvas = this.duel.core.renderer?.domElement;
        if (canvas && event.target !== canvas) return;
        const element = this.elementAt(event);
        if (!element?.onMouseContextMenu && !element?.readableCard?.()) return;
        const { clientX, clientY } = event;
        this.longPress = {
            x: clientX, y: clientY,
            timer: setTimeout(() => {
                this.longPress = null;
                if (!element.onMouseContextMenu) { this.readHeldCard(element); return; }
                this.swallowClick = true;
                this.openContextMenu(element, new MouseEvent("contextmenu", { clientX, clientY }));
            }, LONG_PRESS_MS),
        };
    }

    /** The hold opens the card's text. Asked again now: the card may have left, or been turned face-down. */
    private readHeldCard(element: YGOUiElement) {
        const card = element.readableCard?.();
        if (!card) return;
        // The hold may just have lifted the card from the hand: it goes back.
        this.dragHandler?.cancel?.();
        this.swallowClick = true;
        this.keepReleaseFromDialog();
        openCardDetail(this.duel, card);
    }

    /**
     * The finger is still down when the card's text opens under it. Its release must not count as a
     * tap on the dialog (which closes it), nor the browser's own long-press menu as a right click there.
     */
    private keepReleaseFromDialog() {
        if (typeof document === "undefined") return;
        this.releaseGuard?.abort();
        const guard = this.releaseGuard = new AbortController();
        const options = { capture: true, passive: false, signal: guard.signal };
        document.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); }, options);
        const release = (e: Event) => {
            if (e.cancelable) e.preventDefault();
            setTimeout(() => guard.abort(), CONTEXT_MENU_ECHO_MS);
        };
        document.addEventListener("touchend", release, { ...options, once: true });
        document.addEventListener("touchcancel", release, { ...options, once: true });
    }

    private trackLongPress(event: PointerEvent) {
        if (!this.longPress) return;
        if (Math.hypot(event.clientX - this.longPress.x, event.clientY - this.longPress.y) > LONG_PRESS_SLOP_PX) this.cancelLongPress();
    }

    private cancelLongPress() {
        if (this.longPress) clearTimeout(this.longPress.timer);
        this.longPress = null;
    }

    /** R opens the text of the card under the pointer; Enter its pile zone, the menu key / Shift+F10 the pile's menu. */
    private event_OnKeyDown(event: KeyboardEvent) {
        if (isReadKey(event)) {
            if (event.defaultPrevented || event.repeat || isTextField(event.target)) return;
            if (openCardDetail(this.duel, this.hoverElement?.readableCard?.())) event.preventDefault();
            return;
        }
        if (event.defaultPrevented || event.repeat || isTypingTarget(event.target)) return;
        const menu = isMenuKey(event);
        if (!menu && event.key !== "Enter") return;
        const element = this.hoverElement;
        if (!element?.onMouseContextMenu) return;
        event.preventDefault();
        const at = new MouseEvent(menu ? "contextmenu" : "click", { clientX: this.lastPointer.clientX, clientY: this.lastPointer.clientY });
        if (menu) this.openContextMenu(element, at);
        else element.onMouseClick?.(at);
    }

    /** The objects among `objects` under the screen point (same projection as the clicks). */
    public raycastObjects(clientX: number, clientY: number, objects: THREE.Object3D[]): THREE.Intersection[] {
        const mouse = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
        this.raycaster.setFromCamera(mouse, this.camera);
        return this.raycaster.intersectObjects(objects, false);
    }

    /** The camera ray through a screen point (same projection as the clicks). */
    public rayAt(clientX: number, clientY: number): THREE.Ray {
        const mouse = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
        this.raycaster.setFromCamera(mouse, this.camera);
        return this.raycaster.ray.clone();
    }

    private event_OnPointerDown(event: PointerEvent) {
        this.startLongPress(event);
        if (!this.dragHandler) return;
        const elements = this.getIntersectsElements(event);
        const element = this.getCardInHandFromInterseptions(elements)?.object ?? elements[0]?.object;
        this.dragHandler.onPointerDown(event, element?.uiElementRef ?? null);
    }

    /** A drag took over the pointer: whatever was hovered is left. */
    public leaveHover(event: MouseEvent) {
        this.hoverElement?.onMouseLeave?.(event);
        this.hoverElement = null;
    }

    public onDestroy(): void {
        this.cancelLongPress();
        this.releaseGuard?.abort();
        this.unbindTouchContextMenu?.();
        if (typeof document !== "undefined") document.removeEventListener("keydown", this.onKeyDown);
    }

    public registerElement(element: YGOUiElement) {
        (element.gameObject as UiObject).uiElementRef = element;
        element.isUiElement = true;
        this.elements.add(element);
    }

    public unregisterElement(element: YGOUiElement) {
        delete (element.gameObject as UiObject).uiElementRef;
        this.elements.delete(element);
    }

    private getElements(): THREE.Object3D[] {
        return Array.from(this.elements).map(e => e.gameObject).filter(e => e.visible);
    }

    private getIntersectsElements(event: MouseEvent): UiIntersection[] {
        const mouse = new THREE.Vector2();
        const activeElements = this.getElements();

        mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

        this.mousePositionOnScreen.copy(mouse);

        this.raycaster.setFromCamera(mouse, this.camera);
        const intersects = this.raycaster.intersectObjects<UiObject>(activeElements);
        return intersects.filter((intersect) => intersect?.object?.uiElementRef);
    }

    private event_OnMouseDown(event: MouseEvent) {
        const elements = this.getIntersectsElements(event);
        const elementCardInHand = this.getCardInHandFromInterseptions(elements);
        if (elements.length > 0) {
            const element = elementCardInHand?.object || elements[0].object;
            this.mouseDownElement = element;

            const clickElement = element.uiElementRef as YGOUiElement;

            if (clickElement.onMouseDown) {
                clickElement.onMouseDown(event);
            }
        } else {
            this.mouseDownElement = null;
        }
    }

    private event_OnMouseUp(event: MouseEvent) {
        const elements = this.getIntersectsElements(event);
        const elementCardInHand = this.getCardInHandFromInterseptions(elements);

        if (elements.length > 0) {
            const element = elementCardInHand?.object || elements[0].object;

            (event as MouseEvent & { sameTargetAsMouseDown?: boolean }).sameTargetAsMouseDown = this.mouseDownElement === element;

            const clickElement = element.uiElementRef as YGOUiElement;

            if (clickElement.onMouseUp) {
                clickElement.onMouseUp(event);
            }
        }
    }

    private event_OnMouseClick(event: MouseEvent) {
        // The click a drag ends with: the drop already happened.
        if (this.dragHandler?.consumeClick()) {
            this.mouseDownElement = null;
            return;
        }
        // The tap that ends a long-press: the menu is open, the pile is not also opened.
        if (this.swallowClick) {
            this.swallowClick = false;
            this.mouseDownElement = null;
            return;
        }
        const elements = this.getIntersectsElements(event);
        const elementCardInHand = this.getCardInHandFromInterseptions(elements);

        let clickElement: YGOUiElement | null = null;

        if (elements.length > 0) {
            const element = elementCardInHand?.object || elements[0].object;

            if (element === this.mouseDownElement) {
                clickElement = element.uiElementRef as YGOUiElement;

                if (clickElement.onMouseClick) {
                    clickElement.onMouseClick(event);
                }
            }
        }

        if (isClickHandled(event)) {
            // e.g. a double-click picked a card for an effect: an active field selection must not take it as a click away.
        } else if (this.onClickCb) {
            this.onClickCb({ event, elements });
        } else {
            this.events.dispatch("click", { event, elements });
        }

        this.mouseDownElement = null;
    }

    private event_OnMouseMove(event: MouseEvent) {
        this.lastPointer = { clientX: event.clientX, clientY: event.clientY };
        if (this.dragHandler?.isDragging()) return;
        const elements = this.getIntersectsElements(event);
        const elementCardInHand = this.getCardInHandFromInterseptions(elements);

        if (elements.length > 0) {
            const element = elementCardInHand?.object || elements[0].object;
            const hoverElement = element.uiElementRef as YGOUiElement;

            if (hoverElement !== this.hoverElement) {
                if (this.hoverElement?.onMouseLeave) {
                    this.hoverElement.onMouseLeave(event);
                }

                this.hoverElement = hoverElement;

                if (this.hoverElement?.onMouseEnter) {
                    this.hoverElement.onMouseEnter(event);
                }
            }

        } else if (this.hoverElement) {

            if (this.hoverElement?.onMouseLeave) {
                this.hoverElement.onMouseLeave(event);
            }

            this.hoverElement = null;
        }
    }

    private getCardInHandFromInterseptions(elements: UiIntersection[]): UiIntersection | undefined {

        const gameHandZone = elements.find(c => c.object.uiElementRef!.isGameHandZone && c.object.visible);

        if (gameHandZone) {
            return gameHandZone;
        }

        const cardsInHand = elements.filter((element) => element.object.uiElementRef?.isUiCardElement);

        if (cardsInHand.length > 0) {
            cardsInHand.sort((a, b) => {
                return b.object.uiElementRef!.handIndex! - a.object.uiElementRef!.handIndex!;
            });

            return cardsInHand[0];
        }

        return undefined;
    }
}