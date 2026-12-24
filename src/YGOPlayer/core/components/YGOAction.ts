import { YGOTimerUtils } from "../../scripts/timer-utils";
import { YGOComponent } from "../YGOComponent";
import { YGOPlayerLogger } from "../YGOPlayerLogger";

enum YGOActionManagerState {
    IDLE,
    CHANGING_ACTION
}

export class YGOActionManager extends YGOComponent {
    public actionsEnabled: boolean;
    public action: YGOAction;
    public actions: Map<string, YGOAction>;
    private defaultAction = new IdleAction();
    private state: YGOActionManagerState;
    public onActionTransition: ((prevAction: YGOAction, action: YGOAction) => void) | null;
    public onChangeAction: ((action: YGOAction) => void) | null;
    private timers: YGOTimerUtils;
    private idleListeners = new Set<() => void>();

    constructor(private logger: YGOPlayerLogger = new YGOPlayerLogger()) {
        super("actions_manager");
        this.timers = new YGOTimerUtils();
        this.actionsEnabled = true;
        this.action = this.defaultAction;
        this.actions = new Map();
        this.onChangeAction = null;
        this.onActionTransition = null;
        this.state = YGOActionManagerState.IDLE;
    }

    setAction(action: YGOAction = this.defaultAction) {
        if (this.state === YGOActionManagerState.CHANGING_ACTION) return;
        if (!this.actionsEnabled) return;
        try {
            this.state = YGOActionManagerState.CHANGING_ACTION;

            const prevAction = this.action;

            if (prevAction?.onActionEnd) prevAction.onActionEnd();

            this.action = action;

            if (this.action.onActionStart) this.action.onActionStart();

            if (this.onActionTransition) this.onActionTransition(prevAction, this.action);
            if (this.onChangeAction) this.onChangeAction(this.action);
            if (this.isIdle()) this.idleListeners.forEach((listener) => listener());

        } catch (error) {
            this.logger.swallowed("YGOActionManager.setAction", error, action);
        } finally {
            this.state = YGOActionManagerState.IDLE;
        }
    }

    /** Nothing going on: no menu open, no selection on the board. */
    isIdle(): boolean {
        return this.action === this.defaultAction;
    }

    /** Called every time an action ends with nothing in its place (a menu closed). Returns the unsubscribe. */
    onIdle(listener: () => void): () => void {
        this.idleListeners.add(listener);
        return () => { this.idleListeners.delete(listener); };
    }

    setActionNextFrame(action: YGOAction = this.defaultAction) {
        this.clearAction();

        requestAnimationFrame(() => {
            this.timers.setTimeout(() => {
                this.setAction(action);
            }, 10);
        });
    }

    setActionByName(action: string) {
        this.setAction(this.getAction(action));
    }

    clearAction() {
        this.setAction(this.defaultAction);
    }

    getAction<T = YGOAction>(name: string) {
        return this.actions.get(name) as T;
    }

    update(dt: number) {
        if (this.action?.updateAction) this.action.updateAction(dt);
    }
}

export interface YGOAction {
    name: string
    uncancellable?: boolean
    /** It asks for a zone or a card: reading a card meanwhile leaves it standing. */
    asking?: boolean
    onActionStart?: () => void
    onActionEnd?: () => void
    onActionResume?: () => void
    updateAction?: (dt: number) => void
}

class IdleAction implements YGOAction {
    name: string = "IDLE";
}
