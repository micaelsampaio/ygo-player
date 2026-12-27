import { useCallback, useEffect } from "react";
import type { YGODuel } from "../../core/YGODuel";
import { keepFocusOff, removeFocusFromActiveElement } from "../../scripts/utils";
import { YGOCommandsControllerState } from "../../core/components/commands-controller/YGOCommandsController";
import { undoTooltip } from "../duel-status";

export function ControlsMenu({ duel }: { duel: YGODuel }) {
    const isPlaying = duel.commands.getState() === YGOCommandsControllerState.PLAYING;
    const hasPrevCommand = duel.ygo.hasPrevCommand();
    const hasNextCommand = duel.ygo.hasNextCommand();

    const prev = () => {
        duel.serverActions.controls.previousCommand();
    };

    const next = () => {
        duel.serverActions.controls.nextCommand();
    };

    const play = () => {
        duel.serverActions.controls.play();
    };

    const pause = () => {
        duel.serverActions.controls.pause();
    };

    const setTimeScale = useCallback((dt: number) => {
        duel.settings.setGameSpeed(dt);
    }, [])

    const close = useCallback(() => {
        duel.events.dispatch("close-ui-menu", { group: "game-overlay" });
    }, [duel]);

    useEffect(() => {
        removeFocusFromActiveElement();
    }, []);

    return <div className="ygo-card-menu ygo-controls-menu">
        <div className="ygo-controls-menu-title">
            Controls
        </div>

        <div className="ygo-flex ygo-gap-1 ygo-pb-4 ygo-controls-menu-speed">
            <button disabled={duel.core.timeScale === 1} type="button" className="ygo-card-item ygo-px-0" onMouseDown={keepFocusOff} onClick={() => setTimeScale(1)}>
                1x
            </button>
            <button disabled={duel.core.timeScale === 1.5} type="button" className="ygo-card-item ygo-px-0" onMouseDown={keepFocusOff} onClick={() => setTimeScale(1.5)}>
                1.5x
            </button>
            <button disabled={duel.core.timeScale === 2} type="button" className="ygo-card-item ygo-px-0" onMouseDown={keepFocusOff} onClick={() => setTimeScale(2)}>
                2x
            </button>
            <button disabled={duel.core.timeScale === 3} type="button" className="ygo-card-item ygo-px-0" onMouseDown={keepFocusOff} onClick={() => setTimeScale(3)}>
                3x
            </button>
        </div>

        <button disabled={!hasNextCommand} type="button" className="ygo-card-item ygo-controls-menu-play" onMouseDown={keepFocusOff} onClick={isPlaying ? pause : play}>
            {isPlaying ? "Pause" : "Play"}
        </button>

        <div className="ygo-flex ygo-gap-1 ygo-controls-menu-steps">
            <button disabled={!hasPrevCommand} title={undoTooltip(duel.ygo.options)} type="button" className="ygo-card-item" onMouseDown={keepFocusOff} onClick={prev}>
                Prev
            </button>
            <button disabled={!hasNextCommand} type="button" className="ygo-card-item" onMouseDown={keepFocusOff} onClick={next}>
                Next
            </button>
        </div>
        <div className="ygo-mobile-layout-visible ygo-mt-3 ygo-controls-menu-close">
            <button type="button" className="ygo-card-item" onMouseDown={keepFocusOff} onClick={close}>
                Close
            </button>
        </div>
    </div>
}