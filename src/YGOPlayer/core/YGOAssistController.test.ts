import { describe, expect, it, vi } from "vitest";
import { ASSIST_LOST_MS, ASSIST_NO_ANSWER, ASSIST_SLOW_MS, isNoAnswer, YGOAssistController } from "./YGOAssistController";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function setup() {
  const pending: ReturnType<typeof deferred<any>>[] = [];
  const listeners = new Map<string, Function[]>();
  const dispatch = vi.fn((event: string, payload?: any) => (listeners.get(event) ?? []).forEach((l) => l(payload)));
  const host: any = {
    assist: {
      query: vi.fn(() => { const d = deferred<any>(); pending.push(d); return d.promise; }),
      choose: vi.fn(async () => ({ ok: true })),
    },
    events: {
      dispatch,
      on: (e: string, l: Function) => listeners.set(e, [...(listeners.get(e) ?? []), l]),
      off: (e: string, l: Function) => listeners.set(e, (listeners.get(e) ?? []).filter((x) => x !== l)),
    },
    ygo: { state: { registerCardData: vi.fn() } },
  };
  const controller = new YGOAssistController(host);
  const published = () => dispatch.mock.calls.filter((c) => c[0] === "assist-options").map((c) => c[1]);
  return { host, controller, pending, published };
}

const a = { available: true, pending: "idle", options: {} } as any;
const b = { available: true, pending: "chain", respond: {} } as any;

describe("YGOAssistController", () => {
  it("stores and publishes each answer exactly once", async () => {
    const s = setup();
    const seen: any[] = [];
    s.controller.subscribe((o) => seen.push(o));
    const q = s.controller.query();
    s.pending[0].resolve(a);
    await expect(q).resolves.toBe(a);
    expect(s.controller.options).toBe(a);
    expect(s.published()).toEqual([a]);
    expect(seen).toEqual([a]);
  });

  it("drops an answer that arrives after a newer query was sent (still returned to its caller)", async () => {
    const s = setup();
    const first = s.controller.query();
    const second = s.controller.query();
    s.pending[1].resolve(b);
    await second;
    s.pending[0].resolve(a);
    await expect(first).resolves.toBe(a);
    expect(s.controller.options).toBe(b);
    expect(s.published()).toEqual([b]);
  });

  it("registers the card data the answer carries, even when superseded", async () => {
    const s = setup();
    const first = s.controller.query();
    s.controller.query();
    s.pending[0].resolve({ ...a, cards: [{ id: 1 }] });
    await first;
    expect(s.host.ygo.state.registerCardData).toHaveBeenCalledWith([{ id: 1 }]);
  });

  it("a failed newest query clears the options (refresh swallows the error, query rethrows)", async () => {
    const s = setup();
    s.controller.options = a;
    const r = s.controller.refresh();
    s.pending[0].reject(new Error("boom"));
    await r;
    expect(s.controller.options).toBeNull();
    expect(s.published()).toEqual([null]);
    const q = s.controller.query();
    s.pending[1].reject(new Error("again"));
    await expect(q).rejects.toThrow("again");
  });

  it("clear() drops the options and any answer still on its way", async () => {
    const s = setup();
    s.controller.options = a;
    const q = s.controller.query();
    s.controller.clear();
    s.pending[0].resolve(b);
    await q;
    expect(s.controller.options).toBeNull();
    expect(s.published()).toEqual([null]);
  });

  it("answered: the options shown were answered by a choice, until a query sent after it answers (item 65)", async () => {
    const s = setup();
    expect(s.controller.answered).toBe(false);
    const q1 = s.controller.query();
    s.pending[0].resolve(b);
    await q1;
    expect(s.controller.answered).toBe(false);
    await s.controller.choose({ commandType: "Pass", data: {} });
    expect(s.controller.answered).toBe(true);
    // The next query waits (the bot's search holds the engine): still answered.
    const q2 = s.controller.query();
    expect(s.controller.answered).toBe(true);
    s.pending[1].resolve(b);
    await q2;
    expect(s.controller.answered).toBe(false);
    expect(s.controller.options).toBe(b);
  });

  it("counts queries in flight", async () => {
    const s = setup();
    const q = s.controller.query();
    expect(s.controller.inFlight).toBe(1);
    s.pending[0].resolve(a);
    await q;
    expect(s.controller.inFlight).toBe(0);
  });

  it("without assist, query answers null and choose rejects", async () => {
    const s = setup();
    delete s.host.assist;
    await expect(s.controller.query()).resolves.toBeNull();
    await expect(s.controller.choose({ commandType: "Pass", data: {} })).rejects.toThrow();
  });

  it("space action / hand pick: removing only clears its own handler", () => {
    const s = setup();
    const first = () => true;
    const removeFirst = s.controller.setSpaceAction(first);
    const second = () => false;
    s.controller.setSpaceAction(second);
    removeFirst();
    expect(s.controller.spaceAction).toBe(second);
    const pick = () => true;
    const removePick = s.controller.setHandPick(pick);
    expect(s.controller.handPick).toBe(pick);
    removePick();
    expect(s.controller.handPick).toBeNull();
  });

  describe("drop intent (drag from the hand)", () => {
    const prompt = { available: true, pending: "prompt", prompt: { kind: "place" } } as any;
    const intent = { code: 1, zone: "M-2", faceDown: false, at: 0 };

    it("lives through the move's prompts and ends on the next non-prompt answer", async () => {
      const s = setup();
      s.controller.setDropIntent(intent);
      await s.controller.choose({ commandType: "Normal Summon", data: { id: 1 } });
      const q1 = s.controller.query();
      s.pending[0].resolve(prompt);
      await q1;
      expect(s.controller.dropIntent).toEqual(intent);
      s.controller.markDropPlaced();
      expect(s.controller.dropIntent?.placed).toBe(true);
      const q2 = s.controller.query();
      s.pending[1].resolve(a);
      await q2;
      expect(s.controller.dropIntent).toBeNull();
    });

    it("is kept while the move is still on its way, even if an answer comes in meanwhile", async () => {
      const s = setup();
      const choice = deferred<any>();
      s.host.assist.choose.mockImplementationOnce(() => choice.promise);
      s.controller.setDropIntent(intent);
      const chosen = s.controller.choose({ commandType: "Normal Summon", data: { id: 1 } });
      const q = s.controller.query();
      s.pending[0].resolve(a);
      await q;
      expect(s.controller.dropIntent).toEqual(intent);
      choice.resolve({});
      await chosen;
    });

    it("drops answers to queries sent before the drop", async () => {
      const s = setup();
      const before = s.controller.query();
      s.controller.setDropIntent(intent);
      s.pending[0].resolve(a);
      await before;
      expect(s.published()).toEqual([]);
      expect(s.controller.dropIntent).toEqual(intent);
    });

    it("ends when the move is refused", async () => {
      const s = setup();
      s.host.assist.choose.mockImplementationOnce(async () => { throw new Error("stale"); });
      s.controller.setDropIntent(intent);
      await expect(s.controller.choose({ commandType: "Normal Summon", data: {} })).rejects.toThrow("stale");
      expect(s.controller.dropIntent).toBeNull();
    });
  });

  it("a long bot think (the turn search holds the engine ~60 s): a query waits, shows no error and keeps the options; its answer then applies", async () => {
    vi.useFakeTimers();
    try {
      const s = setup();
      s.controller.options = a;
      const q = s.controller.query();
      await vi.advanceTimersByTimeAsync(59_000);
      expect(s.published()).toEqual([]);
      expect(s.controller.options).toBe(a);
      s.pending[0].resolve(b);
      expect(await q).toBe(b);
      expect(s.published()).toEqual([b]);
      expect(s.controller.inFlight).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a choice during a long bot think: one calm 'still waiting' signal, then its answer as usual", async () => {
    vi.useFakeTimers();
    try {
      const s = setup();
      const ack = deferred<any>();
      s.host.assist.choose = vi.fn(() => ack.promise);
      const slow = vi.fn();
      s.controller.onSlowChoice = slow;
      const done = s.controller.choose({ commandType: "Attack", data: { attackingId: 1 } });
      await vi.advanceTimersByTimeAsync(ASSIST_SLOW_MS - 1);
      expect(slow).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(slow).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(40_000);
      ack.resolve({ success: true, notices: ["ok"] });
      expect(await done).toEqual({ notices: ["ok"] });
      expect(slow).toHaveBeenCalledTimes(1);
      expect(s.host.assist.choose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a lost choice ack: given up on (no answer, not a refusal), never sent again; a late ack only refreshes the options", async () => {
    vi.useFakeTimers();
    try {
      const s = setup();
      const ack = deferred<any>();
      s.host.assist.choose = vi.fn(() => ack.promise);
      const done = s.controller.choose({ commandType: "Attack", data: { attackingId: 1 } }).catch((e) => e);
      await vi.advanceTimersByTimeAsync(ASSIST_LOST_MS);
      const err = await done;
      expect(isNoAnswer(err)).toBe(true);
      expect(err).toEqual({ error: ASSIST_NO_ANSWER });
      expect(s.host.assist.query).not.toHaveBeenCalled();
      ack.resolve({ success: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(s.host.assist.choose).toHaveBeenCalledTimes(1);
      expect(s.host.assist.query).toHaveBeenCalledTimes(1);
      s.pending[0].resolve(b);
      await vi.advanceTimersByTimeAsync(0);
      expect(s.published()).toEqual([b]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a lost query ack: given up on without clearing the options, the in-flight count freed; a late answer still applies if it is the newest", async () => {
    vi.useFakeTimers();
    try {
      const s = setup();
      s.controller.options = a;
      const q = s.controller.query().catch((e) => e);
      expect(s.controller.inFlight).toBe(1);
      await vi.advanceTimersByTimeAsync(ASSIST_LOST_MS);
      expect(isNoAnswer(await q)).toBe(true);
      expect(s.controller.inFlight).toBe(0);
      expect(s.published()).toEqual([]);
      expect(s.controller.options).toBe(a);
      s.pending[0].resolve(b);
      await vi.advanceTimersByTimeAsync(0);
      expect(s.published()).toEqual([b]);
      expect(s.controller.inFlight).toBe(0);
      // Superseded by a newer query: a late answer is dropped.
      const newer = s.controller.query();
      const older = s.pending[1];
      void s.controller.query();
      older.resolve(a);
      await vi.advanceTimersByTimeAsync(0);
      expect(s.published()).toEqual([b]);
      s.pending[2].resolve(b);
      await newer.catch(() => undefined);
    } finally {
      vi.useRealTimers();
    }
  });
});
