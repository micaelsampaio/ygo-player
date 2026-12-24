/// CSS
import "./YGOPlayer/style/style.css";

/// TS
export * from "./YGOPlayer/web";
export * from "./YGOPlayer/core/YGODuel";
export * from "./YGOPlayer/core/field-themes";
export type { CoachHost, CoachOppAnswers, CoachStats, YGOAssistActions, YGOEndGameAction, YGOEndGameActionLabels, YGOEndGameInfo } from "./YGOPlayer/types";
export type { YGOPlayerErrorHandler, YGOPlayerErrorContext } from "./YGOPlayer/core/YGOPlayerLogger";

// ygo-core is an external (webpack.config.js): hosts import it themselves. Only these two
// are re-exported (a host that mocks ygo-player still gets YGOGameUtils).
import { YGOGameUtils, YGOCore } from "ygo-core";

export { YGOGameUtils, YGOCore };
