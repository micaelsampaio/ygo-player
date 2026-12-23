/** What the HUD hands its host for Try again (a new room: see ygo-socket-server puzzle:retry). */
export interface PuzzleRetryRequest {
  roomId: string;
  puzzleId: string;
  attempt: number;
}

/** What the HUD hands its host for Next challenge: the solved one, so the host opens the one after it. */
export interface PuzzleNextRequest {
  roomId: string;
  puzzleId: string;
}
