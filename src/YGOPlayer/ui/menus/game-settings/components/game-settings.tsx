import { useCallback, useState } from "react";
import type { YGODuel } from "../../../../core/YGODuel";
import type { YGOPlayerSettings } from "../../../../core/YGOPlayerSettings";
import { Modal } from "../../../components/Modal";
import InputRange from "../../../components/range/InputRange";
import { CHAIN_MODE_SETTING, isEngineRoom } from "../../../../domain/chain-mode";
import { YGOClientType } from "ygo-core";
import { handDragAvailable } from "../../../../core/components/YGOHandDrag";
import { ChainStopsControl } from "../../chain-stops-control";
import { storedChainStops, storeChainStops, type ChainStops } from "../../duel-preferences";
import { useCoach } from "../../coach-panel";
import { isEngineDuel } from "../../../../domain/engine-reachable";
import { readTurnHintsOn, setTurnHints } from "../../use-turn-hint";
import { isServerBotDuel, useJudgeApply } from "../../judge-apply";
import type { VisualsLevel } from "../../../../core/slim-mode";

/** The Visuals options (item 32): one control instead of "Reduce animations" and "Slim mode". */
export const VISUALS_OPTIONS: { level: VisualsLevel; label: string; help: string }[] = [
  { level: "full", label: "Full", help: "Every effect and animation, as designed." },
  { level: "reduced", label: "Reduced animations", help: "No attack arrow, shakes, flashes, sparks or coin flips: effects just fade." },
  { level: "slim", label: "Slim (lightest)", help: "For slow computers: fewer frames, no shadows or glow, reduced animations and no timeline bar." },
];

/** Visuals: Full / Reduced animations / Slim, a radio group (settings.setVisuals maps it to the effects). */
function VisualsSetting({ duel }: { duel: YGODuel }) {
  const [level, setLevel] = useState<VisualsLevel>(() => duel.settings.getVisuals());
  const choose = (next: VisualsLevel) => { duel.settings.setVisuals(next); setLevel(duel.settings.getVisuals()); };
  return <fieldset className="ygo-mt-3" style={{ border: 0, padding: 0, margin: 0 }} role="radiogroup" aria-label="Visuals">
    <legend style={{ padding: 0 }}>Visuals</legend>
    {VISUALS_OPTIONS.map(({ level: value, label, help }) => {
      const id = `ygo-setting-visuals-${value}`;
      return <div key={value} className="ygo-flex ygo-mt-2" style={{ alignItems: "flex-start" }}>
        <input
          id={id}
          style={{ display: "inline-block", width: "auto" }}
          type="radio"
          name="ygo-setting-visuals"
          value={value}
          checked={level === value}
          onChange={() => choose(value)}
        />
        <label htmlFor={id} style={{ display: "inline-block", flexGrow: 1 }}>
          {label}
          <div style={{ fontSize: 12, opacity: 0.75 }}>{help}</div>
        </label>
      </div>;
    })}
  </fieldset>;
}

/**
 * "Your turn hints": the line above the hand that says what to press next (ui/turn-hint.ts).
 * Engine duels only (it reads the rules engine's options): bot duels show it to new players by
 * default; with another player, or once it retired, switching it on brings it back.
 */
function TurnHintsSetting({ duel }: { duel: YGODuel }) {
  const [on, setOn] = useState(() => readTurnHintsOn(duel, true));
  return <div className="ygo-flex ygo-mt-3">
    <input
      id="ygo-setting-turn-hints"
      style={{ display: "inline-block", width: "auto" }}
      type="checkbox"
      checked={on}
      onChange={(e) => { const next = e.currentTarget.checked; setTurnHints(duel, next); setOn(next); }}
    />
    <label htmlFor="ygo-setting-turn-hints" style={{ display: "inline-block", flexGrow: 1 }} title="A line above your hand that says what to press next, with the button for it">
      Your turn hints (what to press next)
    </label>
  </div>;
}

/** Duel Coach on / off (bot / solo duels whose host offers it): its tips go to the chat. */
function CoachSetting({ duel }: { duel: YGODuel }) {
  const coach = useCoach(duel);
  if (!coach.available) return null;
  return <div className="ygo-flex ygo-mt-3">
    <input
      id="ygo-setting-coach"
      style={{ display: "inline-block", width: "auto" }}
      type="checkbox"
      checked={coach.enabled}
      disabled={coach.switching}
      onChange={(e) => { void duel.coachController.setEnabled(e.currentTarget.checked); }}
    />
    <label htmlFor="ygo-setting-coach" style={{ display: "inline-block", flexGrow: 1 }} title="Tips in the chat (only you see them), coach tags on your options and Suggest my turn on your Main Phase 1">
      Coach (tips in the chat, only you see them)
    </label>
    {coach.error && <div role="alert" style={{ flexBasis: "100%", fontSize: 12, color: "#fecaca" }}>{coach.error}</div>}
  </div>;
}

/**
 * Assisted Mode: Manual attacks. Off (each duel starts so), the rules engine runs every attack
 * and only its legal ones are offered; on, the player attacks freely (free-form, the engine
 * doesn't follow the battle) — the server only lets that through after this switch.
 */
function ManualAttacksSetting({ duel }: { duel: YGODuel }) {
  const [on, setOn] = useState(() => duel.manualAttacks);
  return <div className="ygo-flex ygo-mt-3">
    <input
      id="ygo-setting-manual-attacks"
      style={{ display: "inline-block", width: "auto" }}
      type="checkbox"
      checked={on}
      onChange={(e) => { const next = e.currentTarget.checked; duel.setManualAttacks(next); setOn(next); }}
    />
    <label htmlFor="ygo-setting-manual-attacks" style={{ display: "inline-block", flexGrow: 1 }} title="Off: the rules engine runs your attacks and only offers legal ones. On: attack freely, outside the rules (the engine won't follow the battle)">
      Manual attacks (outside the rules engine)
    </label>
  </div>;
}

/**
 * Chain stops, in every duel type (one setting, remembered across duels). An engine duel
 * (AI / Assisted) has the full control, synced with the server (duel.chainStops). A manual duel
 * has no rules engine to know what you could activate, so it only has two states: pass for you
 * (stored as Off) or stop at every action (Auto).
 */
function ChainStopsSetting({ duel }: { duel: YGODuel }) {
  const [manual, setManual] = useState<ChainStops>(() => storedChainStops());
  const live = duel.chainStops;
  if (live && isEngineRoom(duel.ygo?.options)) {
    return <div className="ygo-mt-4">
      <ChainStopsControl value={live.value} held={false} onChange={(next) => live.set(next)} />
    </div>;
  }
  const autoPass = manual === "off";
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next: ChainStops = e.target.checked ? "off" : "auto";
    if (live) live.set(next);
    storeChainStops(next);
    setManual(next);
    duel.events.dispatch("render-ui");
  };
  return <div className="ygo-flex ygo-mt-3">
    <input id="ygo-setting-auto-pass" style={{ display: "inline-block", width: "auto" }} type="checkbox" checked={autoPass} onChange={onChange} />
    <label htmlFor="ygo-setting-auto-pass" style={{ display: "inline-block", flexGrow: 1 }} title="Pass priority for you every time, like holding OK">
      Pass automatically when it's my priority
    </label>
  </div>;
}

/**
 * Server bot duels: "Judge applies the rules automatically" (judge-apply.ts). On: when the rules
 * engine moved a card and the board didn't show it, the Judge moves it, with a line in the duel
 * log. Off: the Judge only says what should happen.
 */
function JudgeApplySetting({ duel }: { duel: YGODuel }) {
  const [on, set] = useJudgeApply(duel, true);
  return <div className="ygo-flex ygo-mt-3">
    <input
      id="ygo-setting-judge-apply"
      style={{ display: "inline-block", width: "auto" }}
      type="checkbox"
      checked={on}
      onChange={(e) => set(e.currentTarget.checked)}
    />
    <label htmlFor="ygo-setting-judge-apply" style={{ display: "inline-block", flexGrow: 1 }} title="When the rules engine moved a card and the board didn't show it, the Judge makes that move, with a line in the duel log. Off: it only tells you what should happen">
      Judge applies the rules automatically
    </label>
  </div>;
}

/** The settings a checkbox toggles. */
type BooleanSetting = { [K in keyof YGOPlayerSettings]: YGOPlayerSettings[K] extends boolean ? K : never }[keyof YGOPlayerSettings];

export function GameSettingsDialog({ duel }: { duel: YGODuel }) {
  const settings = duel.settings;
  // Engine rooms (Assisted Mode / bot duels) number the chain themselves.
  const isReplay = duel.config?.gameMode === "REPLAY";
  const isPlaying = duel.client?.type === YGOClientType.PLAYER && !isReplay;
  // Manual duels (no rules engine): chain numbering, auto-pass and auto-placing are theirs.
  const isManual = isPlaying && !isEngineRoom(duel.ygo?.options);
  const [gameMusicVolume, setGameMusicState] = useState(() => settings.getMusicVolume());
  const [gameSoundsVolume, setGameSoundsVolumeState] = useState(() => settings.getGameVolume());
  const [gameSpeed, setGameSpeed] = useState(() => settings.getGameSpeed());

  const setGameMusicVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const volume = Number(e.target.value);
    settings.setMusicVolume(volume);
    setGameMusicState(volume);
  }

  const setGameSoundsVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const volume = Number(e.target.value);
    settings.setGameVolume(volume);
    setGameSoundsVolumeState(volume);
  }

  const onChangeCheckBox = (e: React.ChangeEvent<HTMLInputElement>, id: BooleanSetting) => {
    const value = e.target?.checked;
    settings.setConfigFromPath(id, value);

    // if (e.target) e.target.blur();

    setTimeout(() => {
      if (e.target) e.target.checked = value;
    });
  }

  const setTimeScale = useCallback((dt: number) => {
    settings.setGameSpeed(dt);
    setGameSpeed(settings.getGameSpeed());
  }, [settings])


  const closeSettings = () => {
    duel.events.dispatch("close-ui-menu", { type: "settings-menu" });
  }

  return <Modal.Dialog embedded close={closeSettings} visible size="md">
    <Modal.Header>
      <div>
        Game Settings
      </div>
    </Modal.Header>
    <Modal.Body>
      <div>

        <div>Game Music Volume</div>
        <div className="ygo-mt-2">
          <InputRange step={0.1} min={0} max={1} value={gameMusicVolume} onChange={setGameMusicVolume} onInput={setGameMusicVolume} />
        </div>
        <div>Game Sounds Volume</div>
        <div>
          <InputRange step={0.1} min={0} max={1} value={gameSoundsVolume} onChange={setGameSoundsVolume} onInput={setGameSoundsVolume} />
        </div>

        <div className="ygo-mt-4">
          <div>Game Speed</div>

          <div className="ygo-flex ygo-gap-1 ygo-mt-2">
            <button disabled={gameSpeed === 1} type="button" className="ygo-btn ygo-btn-action ygo-px-0 ygo-flex-grow-1" onClick={() => setTimeScale(1)}>
              1x
            </button>
            <button disabled={gameSpeed === 1.5} type="button" className="ygo-btn ygo-btn-action ygo-px-0 ygo-flex-grow-1" onClick={() => setTimeScale(1.5)}>
              1.5x
            </button>
            <button disabled={gameSpeed === 2} type="button" className="ygo-btn ygo-btn-action ygo-px-0 ygo-flex-grow-1" onClick={() => setTimeScale(2)}>
              2x
            </button>
            <button disabled={gameSpeed === 3} type="button" className="ygo-btn ygo-btn-action ygo-px-0 ygo-flex-grow-1" onClick={() => setTimeScale(3)}>
              3x
            </button>
          </div>
        </div>

        {isPlaying && isEngineRoom(duel.ygo?.options) && <ChainStopsSetting duel={duel} />}

        <div className="ygo-mt-6">
          <div>Game Settings</div>

          <div className="ygo-flex ygo-mt-4">
            <input
              style={{ display: "inline-block", width: "auto" }}
              type="checkbox"
              checked={!!settings.getConfigFromPath("showCardWhenPlayed")}
              onChange={e => onChangeCheckBox(e, "showCardWhenPlayed")}
            />
            <div style={{ display: "inline-block", flexGrow: 1 }}>
              Show Card details when card is played
            </div>
          </div>

          <VisualsSetting duel={duel} />

          <div className="ygo-flex ygo-mt-3">
            <input
              id="ygo-setting-opponent-activations"
              style={{ display: "inline-block", width: "auto" }}
              type="checkbox"
              checked={settings.getConfigFromPath("showOpponentActivations") !== false}
              onChange={e => onChangeCheckBox(e, "showOpponentActivations")}
            />
            <label htmlFor="ygo-setting-opponent-activations" style={{ display: "inline-block", flexGrow: 1 }} title="A banner names each card the opponent activates, with its chain link">
              Show the opponent's activations
            </label>
          </div>

          {isPlaying && isEngineRoom(duel.ygo?.options) && <TurnHintsSetting duel={duel} />}

          {isPlaying && <CoachSetting duel={duel} />}

          {isEngineDuel(duel) && <ManualAttacksSetting duel={duel} />}

          {isServerBotDuel(duel, YGOClientType.PLAYER) && <JudgeApplySetting duel={duel} />}

          {isPlaying && handDragAvailable(duel) && <div className="ygo-flex ygo-mt-3">
            <input
              id="ygo-setting-drag-from-hand"
              style={{ display: "inline-block", width: "auto" }}
              type="checkbox"
              checked={settings.getConfigFromPath("dragFromHand") !== false}
              onChange={e => onChangeCheckBox(e, "dragFromHand")}
            />
            <label htmlFor="ygo-setting-drag-from-hand" style={{ display: "inline-block", flexGrow: 1 }} title="Drag a card onto a glowing zone to Summon or Set it (Shift, or the Set chip: Set). Clicking a card still opens its menu">
              Drag cards from the hand
            </label>
          </div>}

          {isPlaying && handDragAvailable(duel) && <div className="ygo-flex ygo-mt-3">
            <input
              id="ygo-setting-double-click-action"
              style={{ display: "inline-block", width: "auto" }}
              type="checkbox"
              checked={settings.getConfigFromPath("doubleClickAction") !== false}
              onChange={e => onChangeCheckBox(e, "doubleClickAction")}
            />
            <label htmlFor="ygo-setting-double-click-action" style={{ display: "inline-block", flexGrow: 1 }} title="Double-click (or double-tap) a card to run its one obvious move: its only effect, its summon, its attack, or the card the effect asks for. A single click still opens its menu">
              Double-click for the quick action
            </label>
          </div>}

          <div className="ygo-flex ygo-mt-3">
            <input
              style={{ display: "inline-block", width: "auto" }}
              type="checkbox"
              checked={settings.getConfigFromPath("showFaceDownCardsTransparent")}
              onChange={e => onChangeCheckBox(e, "showFaceDownCardsTransparent")}
            />
            <div style={{ display: "inline-block", flexGrow: 1 }}>
              Show Card Transparent when face down
            </div>
          </div>

          {isReplay && <div className="ygo-flex ygo-mt-3">
            <input
              style={{ display: "inline-block", width: "auto" }}
              type="checkbox"
              checked={settings.getConfigFromPath("autoStartReplay")}
              onChange={e => onChangeCheckBox(e, "autoStartReplay")}
            />
            <div style={{ display: "inline-block", flexGrow: 1 }}>
              Auto Start Replay when loaded
            </div>
          </div>}

          {isManual && <div className="ygo-flex ygo-mt-3">
            <input
              id="ygo-setting-auto-place"
              style={{ display: "inline-block", width: "auto" }}
              type="checkbox"
              checked={!!settings.getConfigFromPath("autoPlaceZone")}
              onChange={e => onChangeCheckBox(e, "autoPlaceZone")}
            />
            <label htmlFor="ygo-setting-auto-place" style={{ display: "inline-block", flexGrow: 1 }} title="Summon, set and move cards to the leftmost free zone without choosing one">
              Place cards in the first free zone automatically
            </label>
          </div>}

          {/* Solo: both sides are yours, so there's nobody to pass to. */}
          {isManual && !duel.ygo?.options?.controlOpponentCards && <ChainStopsSetting duel={duel} />}

          {isManual && <div className="ygo-flex ygo-mt-3">
            <input
              id="ygo-setting-chain-mode"
              style={{ display: "inline-block", width: "auto" }}
              type="checkbox"
              checked={settings.getConfigFromPath(CHAIN_MODE_SETTING) !== false}
              onChange={e => onChangeCheckBox(e, CHAIN_MODE_SETTING)}
            />
            <label htmlFor="ygo-setting-chain-mode" style={{ display: "inline-block", flexGrow: 1 }} title="Each Activate becomes the next chain link; resolve the chain link by link (it also resolves when the phase changes)">
              Chain mode: number activations as chain links
            </label>
          </div>}
        </div>

        {/* {duel.config.actions?.reportBug && <>
          <div className="ygo-mt-4">
            <div>
              Report Bug 🐞
            </div>

            <div className="ygo-flex ygo-mt-2">
              <button className="ygo-btn ygo-btn-action ygo-px-0 ygo-flex-grow-1" onClick={reportBug}>Report a Bug</button>
            </div>
          </div>
        </>} */}
      </div>
    </Modal.Body>
    <Modal.Footer>
      <button className="ygo-btn ygo-btn-action" onClick={closeSettings}>
        Close
      </button>
    </Modal.Footer>
  </Modal.Dialog >
}