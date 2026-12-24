import { useEffect, useRef, useState } from "react";
import { YGODuel } from "../core/YGODuel";
import { YGOUiController } from "./YGOUiController";
import { YGOConfig } from "../core/YGOConfig";
import { useDeviceResolutionInfo } from "../scripts/use-device-resolution-info";
import { YGOClient } from "ygo-core";
import { animationsReduced, isSlimMode } from "../core/slim-mode";
import { rootClassName } from "./root-class";

/** The "Reduce animations" and "Slim mode" settings, kept in sync for the root classes (CSS animations stop; slim hides a duel's timeline). */
function useMotionSettings(duel: YGODuel | undefined): { reduce: boolean; slim: boolean } {
    const [state, setState] = useState({ reduce: false, slim: false });
    useEffect(() => {
        if (!duel) return;
        const read = () => {
            const next = { reduce: animationsReduced(duel.settings), slim: isSlimMode(duel.settings) };
            setState(prev => prev.reduce === next.reduce && prev.slim === next.slim ? prev : next);
        };
        read();
        duel.settings.events.on("onSettingsChanged", read);
        return () => duel.settings.events.off("onSettingsChanged", read);
    }, [duel]);
    return state;
}


export function YgoDuelApp({ config, client, bind: onBind, start: onStart }: { client: YGOClient, bind?: (duel: YGODuel) => void, config: YGOConfig, start?: (duel: YGODuel) => void }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [duel, setDuel] = useState<YGODuel>();
    const { isMobile } = useDeviceResolutionInfo();

    // Set when the whole app unmounts (the web component's destroy()), not when `client` or `config`
    // change: only then the canvas is gone, so only then the duel releases its WebGL context. Declared
    // before the duel effect so it is set by the time that effect's cleanup runs.
    const unmounting = useRef(false);
    useEffect(() => {
        unmounting.current = false;
        return () => { unmounting.current = true; };
    }, []);

    useEffect(() => {
        if (!canvasRef.current) return;

        let duel: YGODuel | undefined;
        let destroyed = false;
        const init = async () => {
            duel = new YGODuel({ canvas: canvasRef.current!, client, config });
            await duel.load();
            // The web component's connectToServer()/editor()/replay() re-render
            // this SAME React root with a fresh client/config for a brand new
            // duel — since load() is async, a second call racing in here could
            // otherwise leave this stale instance's onBind/setDuel firing after
            // the cleanup below already destroyed it.
            if (destroyed) { duel.destroyDuelInstance(unmounting.current); return; }
            if (onBind) onBind(duel);
            setDuel(duel);
        }
        init();

        return () => {
            destroyed = true;
            if (duel) duel.destroyDuelInstance(unmounting.current);
        }
    }, [client, config])

    useEffect(() => {
        try {
            if (!duel) return;
            duel.startDuel();
            if (onStart) onStart(duel);
        } catch (error) {
            duel?.logger.error("YgoDuelApp", "startDuel failed:", error);
        }
    }, [duel])

    const { reduce, slim } = useMotionSettings(duel);
    return <div className={rootClassName({ isMobile, reduce, slim })} id="ygo-player-core" {...duel?.mouseEvents.eventsReference}>
        <canvas id='ygo-canvas' ref={canvasRef} style={{ width: "100%", height: "100%" }}>
        </canvas>
        {duel && <YGOUiController duel={duel}></YGOUiController>}
    </div>
}