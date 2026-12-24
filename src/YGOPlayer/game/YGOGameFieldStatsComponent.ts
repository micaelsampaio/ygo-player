import * as THREE from "three";
import type { Card, PlayerField } from "ygo-core";
import type { YGODuel } from "../core/YGODuel";
import { seesBanishedCard } from "../domain/readable-card";
import { FieldStatsVisibility } from "./field-stats-visibility";

export class YGOGameFieldStatsComponent {
  public stats: YGOGameFieldStatsRender[];
  /** Shared by the middle-mouse hold and the "card counts" button, so the
   * button's pressed state always matches what's on the field. */
  public readonly visibility = new FieldStatsVisibility();

  private onMouseDown = (event: MouseEvent) => {
    if (event.button === 1) {
      event.preventDefault();
      this.visibility.setHeld(true);
    }
  };

  private onMouseUp = (event: MouseEvent) => {
    if (event.button === 1) {
      event.preventDefault();
      this.visibility.setHeld(false);
    }
  };

  // A release outside the window never fires mouseup here — don't leave the
  // peek stuck on.
  private onBlur = () => this.visibility.setHeld(false);

  constructor(duel: YGODuel) {
    this.stats = [0, 1].map(
      (playerIndex) => new YGOGameFieldStatsRender(duel, playerIndex)
    );

    this.applyVisibility(false);
    this.visibility.subscribe(visible => this.applyVisibility(visible));

    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("blur", this.onBlur);
  }

  public get isVisible() {
    return this.visibility.visible;
  }

  public toggle() {
    this.visibility.toggle();
  }

  public show() {
    this.visibility.setPinned(true);
  }

  public hide() {
    this.visibility.setPinned(false);
  }

  public update() {
    for (let i = 0; i < this.stats.length; ++i) {
      this.stats[i].render();
    }
  }

  public destroy() {
    window.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("blur", this.onBlur);
    this.visibility.clear();
    for (let i = 0; i < this.stats.length; ++i) {
      this.stats[i].destroy();
    }
  }

  private applyVisibility(visible: boolean) {
    for (let i = 0; i < this.stats.length; ++i) {
      if (visible) this.stats[i].show();
      else this.stats[i].hide();
    }
  }
}

class YGOGameFieldStatsRender {
  private currentStats: {
    normalSummons: number;
    specialSummons: number;
    fieldAtk: number;
  };

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private imageTexture: HTMLImageElement;
  private mesh: THREE.Mesh;
  private canvasTexture: THREE.CanvasTexture;

  private gyCounter: CardZoneCounter;
  private banishedZoneCounter: CardZoneCounter;
  private handCounter: CounterRender;
  private extraDeckCounter: CounterRender;
  private deckCounter: CounterRender;

  constructor(private duel: YGODuel, private player: number) {
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d")!;
    this.currentStats = { normalSummons: -1, specialSummons: -1, fieldAtk: -1 };
    this.imageTexture = duel.assets.getImage(duel.cardIconsUrl());

    this.canvas.width = 450;
    this.canvas.height = 200;

    const canvasTexture = new THREE.CanvasTexture(this.canvas);
    canvasTexture.needsUpdate = true;

    const material = new THREE.MeshBasicMaterial({
      map: canvasTexture,
      transparent: true,
    });

    const aspectRatio = this.canvas.width / this.canvas.height;
    const planeWidth = 5;
    const planeHeight = planeWidth / aspectRatio;
    const planeGeometry = new THREE.PlaneGeometry(planeWidth, planeHeight);
    this.mesh = new THREE.Mesh(planeGeometry, material);

    const isPlayerPov = this.duel.perspective.isPlayerPOV(player);

    if (isPlayerPov) {
      this.mesh.position.set(-8.25, 0.15 - 1.5, 2);
    } else {
      this.mesh.position.set(8.25, 1.5 - 0.15, 2);
    }

    this.canvasTexture = canvasTexture;

    const heightOffset = new THREE.Vector3(0, 0, 1);
    const gameField = this.duel.fields[this.player];
    const gyPos = gameField.graveyard.position.clone().add(heightOffset);
    const banishedzonePos = gameField.banishedZone.position.clone().add(heightOffset);
    const deckPos = gameField.mainDeck.gameObject.position.clone().add(new THREE.Vector3(isPlayerPov ? -1.6 : 1.6, isPlayerPov ? 1.5 : -1.5, 3));
    const extraDeckPos = gameField.extraDeck.gameObject.position.clone().add(new THREE.Vector3(isPlayerPov ? 1.6 : -1.6, isPlayerPov ? 1.5 : -1.5, 3));

    this.handCounter = new CounterRender(duel, new THREE.Vector3(0, isPlayerPov ? -7.5 : 7.5, 3), () => this.duel.ygo.getField(this.player)!.hand.length);
    this.deckCounter = new CounterRender(duel, deckPos, () => this.duel.ygo.getField(this.player)!.mainDeck.length);
    this.extraDeckCounter = new CounterRender(duel, extraDeckPos, () => this.duel.ygo.getField(this.player)!.extraDeck.length);
    this.gyCounter = new CardZoneCounter(duel, gyPos, () => this.duel.ygo.getField(this.player)!.graveyard);
    this.banishedZoneCounter = new CardZoneCounter(duel, banishedzonePos, () => this.duel.ygo.getField(this.player)!.banishedZone, (card) => seesBanishedCard(duel, card, this.player));

    duel.core.scene.add(this.mesh);
  }

  private shouldRenderFieldStats(field: PlayerField) {
    if (field.stats.normalSummons !== this.currentStats.normalSummons)
      return true;
    if (field.stats.specialSummons !== this.currentStats.specialSummons)
      return true;
    if (field.stats.fieldAtk !== this.currentStats.fieldAtk) return true;

    return false;
  }

  render() {
    const field = this.duel.ygo.getField(this.player)!;

    this.renderFieldStats(field);
    this.handCounter.render();
    this.deckCounter.render();
    this.extraDeckCounter.render();
    this.gyCounter.render();
    this.banishedZoneCounter.render();
  }

  renderFieldStats(field: PlayerField) {
    if (!this.shouldRenderFieldStats(field)) return;

    this.currentStats = { ...field.stats };

    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    const halfWidth = this.canvas.width / 2;
    const halfHeight = this.canvas.height / 2;
    const spacing = 10;

    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    ctx.fillRect(0, 0, this.canvas.width, halfHeight);
    ctx.fillRect(
      0,
      halfHeight + spacing,
      halfWidth - spacing / 2,
      halfHeight - spacing
    );
    ctx.fillRect(
      halfWidth + spacing,
      halfHeight + spacing,
      halfWidth - spacing / 2,
      halfHeight - spacing
    );

    this.drawIcon(0, 2, 80, 80, 20, 45);
    this.drawText("TOTAL", 80, 80, "24px Arial", "white", "left");
    this.drawText(
      field.stats.fieldAtk.toString(),
      this.canvas.width - 40,
      75,
      "bold 75px Arial",
      "white",
      "right"
    );

    this.drawIcon(0, 3, 60, 60, 30, halfHeight + spacing + 45);
    this.drawText(
      field.stats.normalSummons.toString(),
      120,
      halfHeight + spacing + 65,
      "bold 60px Arial",
      "white",
      "left"
    );

    this.drawIcon(
      0,
      4,
      60,
      60,
      halfWidth + spacing + 30,
      halfHeight + spacing + 45
    );
    this.drawText(
      field.stats.specialSummons.toString(),
      halfWidth + spacing + 120,
      halfHeight + spacing + 65,
      "bold 60px Arial",
      "white",
      "left"
    );

    this.canvasTexture.needsUpdate = true;
  }

  private drawIcon(
    spriteX: number,
    spriteY: number,
    size: number,
    destSize: number,
    x: number,
    y: number
  ) {
    const spriteSize = 128;
    this.ctx.drawImage(
      this.imageTexture,
      spriteY * spriteSize,
      spriteX * spriteSize,
      spriteSize,
      spriteSize,
      x,
      y - destSize / 2,
      destSize,
      destSize
    );
  }

  private drawText(
    text: string,
    x: number,
    y: number,
    font: string,
    color: string,
    align: CanvasTextAlign,
    baseline: CanvasTextBaseline = "alphabetic"
  ) {
    const ctx = this.ctx;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textBaseline = baseline;
    ctx.textAlign = align as CanvasTextAlign;
    ctx.fillText(text, x, y);
  }

  show() {
    this.mesh.visible = true;
    this.handCounter.mesh.visible = true;
    this.deckCounter.mesh.visible = true;
    this.extraDeckCounter.mesh.visible = true;
    this.gyCounter.mesh.visible = true;
    this.banishedZoneCounter.mesh.visible = true;
  }

  hide() {
    this.mesh.visible = false;
    this.handCounter.mesh.visible = false;
    this.deckCounter.mesh.visible = false;
    this.extraDeckCounter.mesh.visible = false;
    this.gyCounter.mesh.visible = false;
    this.banishedZoneCounter.mesh.visible = false;
  }

  destroy() {
    this.duel.core.scene.remove(this.mesh);
    disposeMesh(this.mesh);
    this.handCounter.destroy();
    this.deckCounter.destroy();
    this.extraDeckCounter.destroy();
    this.gyCounter.destroy();
    this.banishedZoneCounter.destroy();
  }
}

/** Free a mesh's geometry, material and the canvas texture it owns. Never use it on a
 * mesh whose map comes from the YGOAssets cache. */
function disposeMesh(mesh: THREE.Mesh) {
  mesh.geometry.dispose();
  const material = mesh.material as THREE.MeshBasicMaterial;
  material.map?.dispose();
  material.dispose();
}

class CardZoneCounter {
  public mesh: THREE.Group;
  private cardMaterial: THREE.MeshBasicMaterial;
  private badgeCanvas: HTMLCanvasElement;
  private badgeTexture: THREE.CanvasTexture;
  private badgeMesh: THREE.Mesh;
  private cardMesh: THREE.Mesh;
  private currentUrl = "";

  constructor(private duel: YGODuel, pivot: THREE.Vector3, private getCards: () => Card[], private mayShow: (card: Card) => boolean = () => true) {
    this.mesh = new THREE.Group();
    this.mesh.position.copy(pivot);

    this.cardMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 });
    this.cardMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.25), this.cardMaterial);
    this.mesh.add(this.cardMesh);

    this.badgeCanvas = document.createElement("canvas");
    this.badgeCanvas.width = this.badgeCanvas.height = 60;
    this.badgeTexture = new THREE.CanvasTexture(this.badgeCanvas);
    const badgeMesh = this.badgeMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.75, 0.75),
      new THREE.MeshBasicMaterial({ map: this.badgeTexture, transparent: true })
    );
    badgeMesh.position.set(0.38, -0.75, 0.01);
    this.mesh.add(badgeMesh);

    duel.core.scene.add(this.mesh);
  }

  render() {
    const cards = this.getCards();
    const last = cards[cards.length - 1];
    const url = last?.images?.small_url && this.mayShow(last) ? this.duel.assets.cardImageUrl(last) : "";

    if (url !== this.currentUrl) {
      this.currentUrl = url;
      if (url) {
        // Card images are shared through the asset cache (the same texture the field
        // card uses), so swapping the map never needs a dispose here.
        this.duel.assets.loadCardTexture(last).then(tex => {
          // A newer top card may have replaced this one while it was loading.
          if (this.currentUrl !== url) return;
          this.cardMaterial.map = tex;
          this.cardMaterial.opacity = 1;
          this.cardMaterial.needsUpdate = true;
        }, error => this.duel.logger.swallowed("CardZoneCounter.render", error, { url }));
      } else {
        this.cardMaterial.map = null;
        this.cardMaterial.opacity = 0;
        this.cardMaterial.needsUpdate = true;
      }
    }

    const ctx = this.badgeCanvas.getContext("2d")!;
    ctx.clearRect(0, 0, 60, 60);
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.beginPath(); ctx.arc(30, 30, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "white";
    ctx.font = "bold 26px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(cards.length.toString(), 30, 30);
    this.badgeTexture.needsUpdate = true;
  }

  destroy() {
    this.duel.core.scene.remove(this.mesh);
    disposeMesh(this.badgeMesh);
    // The card map belongs to the asset cache: detach it, don't dispose it.
    this.cardMaterial.map = null;
    this.cardMaterial.dispose();
    this.cardMesh.geometry.dispose();
  }
}

class CounterRender {

  private currentValue: number;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public mesh: THREE.Mesh;
  private canvasTexture: THREE.CanvasTexture;

  constructor(private duel: YGODuel, private pivot: THREE.Vector3, private getValue: () => number) {
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d")!;
    this.currentValue = -1;

    this.canvas.width = 100;
    this.canvas.height = 100;

    const canvasTexture = new THREE.CanvasTexture(this.canvas);
    canvasTexture.needsUpdate = true;

    const material = new THREE.MeshBasicMaterial({
      map: canvasTexture,
      transparent: true,
    });

    const planeWidth = 1.5;
    const planeHeight = 1.5;
    const planeGeometry = new THREE.PlaneGeometry(planeWidth, planeHeight);
    this.mesh = new THREE.Mesh(planeGeometry, material);
    this.mesh.position.copy(this.pivot)
    this.canvasTexture = canvasTexture;

    duel.core.scene.add(this.mesh);
  }

  render() {
    if (this.currentValue === this.getValue()) return;
    this.currentValue = this.getValue();

    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    const text = this.currentValue.toString();
    this.ctx.font = "bold 40px Arial";

    const textMetrics = this.ctx.measureText(text);
    const textWidth = textMetrics.width;
    const textHeight = 30;

    const centerX = this.canvas.width / 2;
    const centerY = this.canvas.height / 2;

    const padding = 25;

    // this.ctx.fillStyle = "rgba(1, 0, 0, 0.5)";
    // this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    this.ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    this.ctx.fillRect(
      centerX - textWidth / 2 - padding,
      centerY - textHeight / 2 - padding,
      textWidth + padding * 2,
      textHeight + padding * 2
    );

    this.ctx.fillStyle = "white";
    this.ctx.textAlign = "center";
    this.ctx.textBaseline = "middle";
    this.ctx.fillText(text, centerX, centerY);

    this.canvasTexture.needsUpdate = true;
  }

  destroy() {
    this.duel.core.scene.remove(this.mesh);
    disposeMesh(this.mesh);
  }
}
