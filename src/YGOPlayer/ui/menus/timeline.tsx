import { YGODuel } from "../../core/YGODuel";
import { stopPropagationCallback } from "../../scripts/utils";
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { currentStep, isLiveDuel, stepText, subscribeTimeline, timelineProgress, timelineSnapshot, timelineSteps, turnStep } from "./timeline/timeline-state";

/** The board goes to a stop once the finger or the keys rest on it this long. */
export const SEEK_REST_MS = 180;
/** The slider follows the duel again when a jump never came through. */
const SEEK_GIVE_UP_MS = 2000;

/** The keys the slider uses itself: the duel's own shortcuts (left and right: one step) must not add to them. */
const SLIDER_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

/**
 * The replay/duel timeline: one slider over the duel's steps, for a finger, a mouse and the keyboard
 * (arrows: a step, Page Up and Page Down: a turn, Home and End). It re-renders only when the current
 * command or the command list changes. In a live duel (isLiveDuel) it is a neutral progress line.
 */
export const TimeLine = memo(function TimeLine({ duel }: { duel: YGODuel }) {
  const subscribe = useCallback((onChange: () => void) => subscribeTimeline(duel, onChange), [duel]);
  const snapshot = () => timelineSnapshot(duel);
  const at = useSyncExternalStore(subscribe, snapshot, snapshot);

  // Where the finger or the keys are, until the board is there.
  const [seek, setSeek] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const waiting = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!waiting.current) return;
    waiting.current = false;
    clearTimeout(timer.current);
    setSeek(null);
  }, [at]);

  if (!duel.ygo) return null;
  const commands = duel.ygo.commands;

  // Live duels: one quiet line with no slider, no click and no hover (isLiveDuel).
  if (isLiveDuel(duel)) {
    const width = `${(timelineProgress(commands) * 100).toFixed(2)}%`;
    return (
      <div className="timeline timeline-live" aria-hidden="true">
        <div className="timeline-live-fill" style={{ width }} />
      </div>
    );
  }

  const steps = timelineSteps(commands);
  if (steps.length < 2) return null;
  const last = steps.length - 1;
  const current = currentStep(steps, commands.index);
  const value = Math.min(seek ?? current, last);
  const share = (step: number) => `${((step / last) * 100).toFixed(2)}%`;

  const go = (step: number) => {
    clearTimeout(timer.current);
    waiting.current = false;
    setSeek(step);
    timer.current = setTimeout(() => {
      if (step === current) { setSeek(null); return; }
      waiting.current = true;
      timer.current = setTimeout(() => { waiting.current = false; setSeek(null); }, SEEK_GIVE_UP_MS);
      duel.serverActions.controls.goToCommand(steps[step].command);
    }, SEEK_REST_MS);
  };

  const shown = seek ?? hover;
  return (
    <div
      className={`timeline ${duel.config?.gameMode === "REPLAY" ? "timeline-replay" : ""}`}
      onMouseMove={stopPropagationCallback}
      role="presentation"
      onClick={stopPropagationCallback}
    >
      <div className="timeline-track" aria-hidden="true">
        <div className="timeline-fill" style={{ width: share(value) }} />
        {steps.map((step, i) => step.command.type === "Duel Turn" && i > 0
          ? <span key={i} className="timeline-turn" style={{ left: share(i) }} />
          : null)}
      </div>
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={value}
        aria-label={duel.config?.gameMode === "REPLAY" ? "Replay timeline" : "Duel timeline"}
        aria-valuetext={`Step ${value + 1} of ${steps.length}. ${stepText(duel, steps[value])}`}
        onChange={(e) => go(Number(e.currentTarget.value))}
        onKeyDown={(e) => {
          if (!SLIDER_KEYS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
          e.stopPropagation();
          if (e.key !== "PageUp" && e.key !== "PageDown") return;
          e.preventDefault();
          go(turnStep(steps, value, e.key === "PageUp" ? 1 : -1));
        }}
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse") return;
          const box = e.currentTarget.getBoundingClientRect();
          setHover(Math.round(Math.min(Math.max((e.clientX - box.left) / box.width, 0), 1) * last));
        }}
        onPointerLeave={() => setHover(null)}
      />
      {shown !== null && steps[shown] && <div className="timeline-tip" aria-hidden="true" style={{ left: `clamp(110px, ${share(shown)}, calc(100% - 110px))` }}>
        {stepText(duel, steps[shown])}
      </div>}
    </div>
  );
});
