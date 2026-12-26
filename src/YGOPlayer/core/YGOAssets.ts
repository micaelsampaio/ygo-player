import * as THREE from "three";
import type { YGODuel } from "./YGODuel";
import { PoolObjects } from "./PoolObjects";
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader';
import type { Card } from "ygo-core";
import { fullCardImageUrl, isExtraDeckCard, smallCardImageUrl } from "./card-images";
import { boardTileUrl, isKnownCard, type CardLike } from "../domain/card-tile";

/** What the board needs of a card to draw it: its picture, and its data for the tile when that fails. */
type DrawnCard = Pick<Card, "images"> & CardLike;

interface TextureWaiter {
    resolve: (texture: THREE.Texture) => void;
    reject: (error: unknown) => void;
}

export class YGOAssets {
    private duel: YGODuel;
    private textures: Map<string, THREE.Texture>;
    /** loadTexture callers waiting on a texture that is still loading, by url. */
    private textureWaiters: Map<string, TextureWaiter[]>;
    private images: Map<string, HTMLImageElement>;
    private poolObjects: Map<string, PoolObjects>;
    public models: Map<string, GLTF>;
    /** Textures that finished loading (a counter: the board's card images, particles). */
    private texturesLoadedCount = 0;
    /** The board draws cards from the small CDN variant (core/card-images.ts); set by YGODuel. */
    public smallCardImages = false;
    /** The same for main deck cards only: the small file is large enough for them on this screen. */
    public smallMainDeckImages = false;

    constructor(duel: YGODuel) {
        this.duel = duel;
        this.models = new Map();
        this.textures = new Map();
        this.textureWaiters = new Map();
        this.images = new Map<string, HTMLImageElement>();
        this.poolObjects = new Map();
    }

    /** Textures requested and still loading. */
    get texturesPending(): number {
        return this.textureWaiters.size;
    }

    /**
     * The board's images have finished loading: at least one texture loaded and none still on its
     * way (a failed one counts as done). The duel page reports it when a bot duel is left
     * (ygo101-web bot-leave.ts), to tell a player who left before the board showed up.
     */
    imagesLoaded(): boolean {
        return this.texturesLoadedCount > 0 && this.textureWaiters.size === 0;
    }

    async loadTextures(urls: string[]) {
        await Promise.all(urls.map(url => this.loadTexture(url)));
    }

    async loadTexture(url: string): Promise<THREE.Texture> {
        const texture = this.getTexture(url);
        const waiters = this.textureWaiters.get(url);
        if (!waiters) return texture; // already loaded
        return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    }

    /**
     * The loaded image of `url`. It goes through the texture cache, so a url that is both an
     * image (a canvas source) and a texture, or that is asked for several times while it loads,
     * is downloaded once (one in-flight request per url).
     */
    async loadImage(url: string): Promise<HTMLImageElement> {
        const cached = this.images.get(url);
        if (cached) return cached;
        try {
            const texture = await this.loadTexture(url);
            const img = texture.image as HTMLImageElement;
            this.images.set(url, img);
            return img;
        } catch (error) {
            throw new Error("cant load image from " + url, { cause: error });
        }
    }
    async loadImages(...urls: string[]) {
        await Promise.allSettled(urls.map(url => this.loadImage(url)));
    }

    public getImage(url: string): HTMLImageElement {
        return this.images.get(url)!;
    }

    public async loadGLTF(url: string): Promise<GLTF> {
        const model = await this.duel.core.loadGLTFAsync(url)
        this.models.set(url, model);
        return model;
    }

    getTexture(url: string): THREE.Texture {
        return this.textures.get(url) ?? this.requestTexture(url);
    }

    /**
     * What each card picture shows when it does not load, by url. A url names one card, so whoever
     * asks for it (the field, the hand, the Graveyard counter) gets the same tile. Copied when asked
     * for: a placeholder becomes the real card in place, and the card back must never get its name.
     */
    private tiles: Map<string, CardLike> = new Map();

    /** The url the board draws `card` from: its small variant when that is used for this card. */
    cardImageUrl(card: DrawnCard): string {
        const url = card.images.small_url;
        return this.smallCardImages || (this.smallMainDeckImages && !isExtraDeckCard(card)) ? smallCardImageUrl(url) : url;
    }

    /** The board texture of `card` (see cardImageUrl): its picture, or its name and frame when that does not load. */
    getCardTexture(card: DrawnCard): THREE.Texture {
        return this.getTexture(this.tiledUrl(card));
    }

    /** getCardTexture, resolved once loaded. */
    loadCardTexture(card: DrawnCard): Promise<THREE.Texture> {
        return this.loadTexture(this.tiledUrl(card));
    }

    private tiledUrl(card: DrawnCard): string {
        const url = this.cardImageUrl(card);
        if (!this.tiles.has(url) && isKnownCard(card)) {
            const { id, name, type, typeline, frameType, atk, def, linkval } = card;
            this.tiles.set(url, { id, name, type, typeline, frameType, atk, def, linkval });
        }
        return url;
    }

    /** Card Info, lists and dialogs show the small file of a card the board has no picture of (listImageUrl); set by YGODuel. */
    public smallListImages = false;
    /** The file each card's list tile uses, by its full url: once chosen it stays, so a tile never loads both. */
    private listImages: Map<string, string> = new Map();

    /** The url Card Info and a small tile in a list or dialog show `card` from: the file the board has loaded, else the small one. */
    listImageUrl(card: Pick<Card, "images">): string {
        const full = card.images.small_url;
        if (this.smallCardImages || !this.smallListImages) return this.cardImageUrl(card);
        const chosen = this.listImages.get(full) ?? (this.textures.has(full) ? full : smallCardImageUrl(full));
        this.listImages.set(full, chosen);
        return chosen;
    }

    /**
     * Start loading `url` and cache the Texture right away, so every request made while
     * it is still loading shares the same Texture (and GPU upload) instead of creating
     * its own. A small card variant that fails loads the full image into the same Texture,
     * and a card picture that fails altogether its tile (name and frame).
     * A failed load is dropped from the cache so a later request can retry.
     */
    private requestTexture(url: string): THREE.Texture {
        const waiters: TextureWaiter[] = [];
        let failed = false;
        this.textureWaiters.set(url, waiters);
        const loader = this.duel.core.textureLoader;
        const done = (data: THREE.Texture) => {
            this.texturesLoadedCount++;
            this.textureWaiters.delete(url);
            waiters.forEach(waiter => waiter.resolve(data));
        };
        const fail = (error: unknown) => {
            failed = true;
            if (this.textureWaiters.get(url) === waiters) {
                this.textureWaiters.delete(url);
                this.textures.delete(url);
            }
            waiters.forEach(waiter => waiter.reject(error));
        };
        const into = (data: THREE.Texture) => {
            texture.image = data.image;
            texture.needsUpdate = true;
        };
        // The next request asks for the picture again; what is on the board now keeps the tile.
        const drawTile = (error: unknown) => {
            const card = this.tiles.get(url);
            const tile = boardTileUrl(card);
            if (!tile) return fail(error);
            loader.load(tile, (drawn) => {
                into(drawn);
                this.textures.delete(url);
                done(texture);
            }, undefined, () => fail(error));
        };
        const texture = loader.load(url, done, undefined, (error) => {
            const fallbackUrl = fullCardImageUrl(url);
            if (!fallbackUrl) return drawTile(error);
            loader.load(fallbackUrl, (full) => {
                into(full);
                done(texture);
            }, undefined, drawTile);
        });
        if (!failed) this.textures.set(url, texture);
        return texture;
    }

    createPool(pool: PoolObjects) {
        this.poolObjects.set(pool.name, pool);
        pool.create();
    }

    getPool(key: string): PoolObjects {
        return this.poolObjects.get(key)!;
    }
}