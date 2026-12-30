import { useEffect, useLayoutEffect, useState, type CSSProperties } from "react";
import * as THREE from "three";
import type { YGODuel } from "../../../core/YGODuel";
import { placePlates, type PlatePlace, type PlateBoard, type ScreenRect } from "../../../domain/plate-placement";
import { getCardGeometry } from "../../../game/materials/card-mesh-resources";

/** The board draws no hand wider than six cards: more cards only lie closer together (game/Hand.ts). */
const WIDEST_HAND = 6;
/** A replay's Play / Prev / Next row along a phone's bottom edge (menu-panel/left-menu.css). */
const REPLAY_BAR = 48;

/** The screen box of `geometry` at `matrix`, seen by the duel's camera. */
function screenBox(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, camera: THREE.Camera): ScreenRect {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const out: ScreenRect = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  const corner = new THREE.Vector3();
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
    corner.set(x, y, z).applyMatrix4(matrix).project(camera);
    const left = (corner.x + 1) / 2 * window.innerWidth;
    const top = (1 - corner.y) / 2 * window.innerHeight;
    out.left = Math.min(out.left, left);
    out.right = Math.max(out.right, left);
    out.top = Math.min(out.top, top);
    out.bottom = Math.max(out.bottom, top);
  }
  return out;
}

const around = (boxes: ScreenRect[]): ScreenRect => ({
  left: Math.min(...boxes.map((b) => b.left)), top: Math.min(...boxes.map((b) => b.top)),
  right: Math.max(...boxes.map((b) => b.right)), bottom: Math.max(...boxes.map((b) => b.bottom)),
});

/** The board as it stands on the screen; null while the duel is still loading. */
export function measurePlateBoard(duel: YGODuel): PlateBoard | null {
  const camera = duel.core?.camera;
  if (!camera || duel.fields?.length !== 2) return null;
  camera.updateMatrixWorld();
  const boxOf = (object: THREE.Object3D | undefined) => {
    const geometry = (object as THREE.Mesh | undefined)?.geometry;
    if (!object || !geometry) return [];
    object.updateWorldMatrix(true, false);
    return [screenBox(geometry, object.matrixWorld, camera)];
  };
  const board = around(duel.fields.flatMap((field) => [
    ...field.monsterZone, ...field.spellTrapZone, field.fieldZone, field.mainDeck, field.extraDeck, field.graveyard, field.banishedZone,
  ].flatMap((zone) => boxOf(zone?.gameObject))));
  const handBox = (player: number) => {
    const hand = duel.fields[player].hand;
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler().setFromVector3(hand.getCardsRotation()));
    return around(hand.getCardsTransforms(WIDEST_HAND).map(({ position, scale }) =>
      screenBox(getCardGeometry(), new THREE.Matrix4().compose(position, rotation, scale), camera)));
  };
  const { localSide, otherSide } = duel.perspective;
  const sides = duel.perspective.isPlayerPOV(localSide) ? [localSide, otherSide] : [otherSide, localSide];
  const mobile = duel.core.isMobileLayout;
  return {
    width: window.innerWidth, height: window.innerHeight, mobile, board,
    ownHand: handBox(sides[0]), otherHand: handBox(sides[1]),
    bottomBar: mobile && duel.config.gameMode === "REPLAY" ? REPLAY_BAR : 0,
  };
}

/** This plate's place, measured again when the board is fitted to the screen anew. Null: not known yet. */
export function usePlatePlacement(duel: YGODuel, bottomSide: boolean): PlatePlace | null {
  const [place, setPlace] = useState<PlatePlace | null>(null);
  const known = !!place;
  const measure = () => {
    const board = measurePlateBoard(duel);
    if (!board) return;
    const next = placePlates(board)[bottomSide ? "own" : "other"];
    setPlace((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  };
  useLayoutEffect(() => {
    measure();
    const events = duel.core?.events;
    events?.on("resize", measure);
    return () => events?.off("resize", measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel, bottomSide]);
  // Mounted before the board was built: try again until it stands.
  useEffect(() => {
    if (known || !duel.core?.camera) return;
    duel.events.on("render-ui", measure);
    return () => duel.events.off("render-ui", measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel, known]);
  return place;
}

/** Beside the board, a phone held sideways has its camera notch on one of the two edges. */
function columnSide(place: PlatePlace): CSSProperties {
  const onLeft = place.left < window.innerWidth / 2;
  const edge = onLeft ? place.left : window.innerWidth - place.left - place.width;
  const inset = `max(${edge}px, env(safe-area-inset-${onLeft ? "left" : "right"}, 0px))`;
  return {
    left: onLeft ? inset : "auto",
    right: onLeft ? "auto" : inset,
    width: `min(${place.width}px, calc(${place.width + edge}px - ${inset}))`,
  };
}

export function plateStyle(place: PlatePlace | null): CSSProperties | undefined {
  if (!place) return undefined;
  return {
    ...(place.shape === "column" ? columnSide(place) : { left: place.left, right: "auto", width: place.width }),
    top: place.edge === "top" ? place.offset : "auto",
    bottom: place.edge === "bottom" ? place.offset : "auto",
    "--ygo-plate-lp": `${place.lpSize}px`,
    "--ygo-plate-left": `${place.left}px`,
  } as CSSProperties;
}

export function plateClass(place: PlatePlace | null): string {
  if (!place) return "";
  return ` ygo-plate ygo-plate-${place.shape}${place.avatar ? "" : " ygo-plate-no-avatar"}`;
}
