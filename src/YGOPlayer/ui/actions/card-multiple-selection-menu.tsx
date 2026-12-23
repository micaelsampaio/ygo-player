import { stopPropagationCallback } from "../../scripts/utils";
import { isTouchPrimary } from "../../scripts/touch";
import { ActionsFloatingMenu } from "../components/ActionsFloatingMenu";
import { clickableProps } from "../components/a11y";
import "./selection-line.css";

/**
 * While the player picks on the board: the line that says what to choose ("Choose materials for
 * … (1 chosen)") with Cancel, and, for several picks, the Confirm button. No `title` for the
 * engine's own questions: their prompt has its line (ui/menus/assist-prompt-view.tsx).
 */
export function CardMultipleSelectionMenu({ showConfirm = true, confirmButtonPivot, onCompleted, title, onCancel }: {
    showConfirm?: boolean,
    confirmButtonPivot?: { x: number, y: number },
    onCompleted: () => void,
    title?: string,
    onCancel?: () => void,
}) {
    const x = confirmButtonPivot?.x ?? window.innerWidth / 2 + 200;
    const y = confirmButtonPivot?.y ?? window.innerHeight / 2 - 30;

    const onCompletedClick = (e: React.SyntheticEvent) => {
        stopPropagationCallback(e);
        onCompleted();
    }

    return <>
        {title && <div
            className="ygo-selection-line"
            onClick={stopPropagationCallback}
            onMouseMove={stopPropagationCallback}
            onMouseDown={stopPropagationCallback}
            onMouseUp={stopPropagationCallback}
            role="presentation"
        >
            <div className="ygo-selection-line-text" role="status">
                <div className="ygo-selection-line-title">{title}</div>
                <div className="ygo-selection-line-hint">{isTouchPrimary() ? "Tap anywhere else to cancel" : "Click anywhere else to cancel"}</div>
            </div>
            {onCancel && <button type="button" className="ygo-selection-line-cancel" onClick={onCancel}>Cancel</button>}
        </div>}
        {showConfirm && <ActionsFloatingMenu x={x} y={y} transform="translate(-50%, -50%)" >
            <div className="ygo-floating-button ygo-floating-button-confirm" {...clickableProps(onCompletedClick)}>
                Confirm
            </div>
        </ActionsFloatingMenu >}
    </>
}
