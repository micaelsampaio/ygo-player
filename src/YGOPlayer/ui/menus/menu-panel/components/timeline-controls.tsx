import { YGOCommandsControllerState } from "../../../../core/components/commands-controller/YGOCommandsController";
import type { YGODuel } from "../../../../core/YGODuel";
import { keepFocusOff } from "../../../../scripts/utils";
import { undoTooltip } from "../../../duel-status";

export function GameTimelineControls({ duel }: { duel: YGODuel }) {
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

  return <div className="ygo-flex ygo-gap-2">
    <button aria-label={isPlaying ? 'Pause' : 'Play'} disabled={!hasNextCommand} type="button" className="ygo-grow ygo-btn ygo-btn-action" onMouseDown={keepFocusOff} onClick={isPlaying ? pause : play}>
      {
        isPlaying ? <>
          <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#FFFFFF"><path d="M360-320h80v-320h-80v320Zm160 0h80v-320h-80v320ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z" /></svg>
        </> : <>
          <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#FFFFFF"><path d="m380-300 280-180-280-180v360ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z" /></svg>
        </>
      }
    </button>
    <button aria-label="Previous step" title={undoTooltip(duel.ygo.options)} disabled={!hasPrevCommand} type="button" className="ygo-grow ygo-btn ygo-btn-action" onMouseDown={keepFocusOff} onClick={prev}>
      <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#FFFFFF"><path d="m480-320 56-56-64-64h168v-80H472l64-64-56-56-160 160 160 160Zm0 240q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z" /></svg>
    </button>
    <button aria-label="Next step" disabled={!hasNextCommand} type="button" className="ygo-grow ygo-btn ygo-btn-action" onMouseDown={keepFocusOff} onClick={next}>
      <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#FFFFFF"><path d="m480-320 160-160-160-160-56 56 64 64H320v80h168l-64 64 56 56Zm0 240q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z" /></svg>
    </button>
  </div>
}