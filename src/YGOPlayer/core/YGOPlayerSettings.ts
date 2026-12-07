import { EventBus } from "../scripts/event-bus"
import { deepMerge, getJsonFromLocalStorage, safeStringify } from "../scripts/utils"
import { safeSetItem } from "../scripts/safe-storage"
import { isVisualsLevel, migrateVisuals, osPrefersReducedMotion, visualsFlags, type VisualsLevel } from "./slim-mode"

export interface YGOPlayerSettings {
    musicVolume: number
    gameVolume: number
    gameSpeed: number
    showCardWhenPlayed: boolean
    autoStartReplay: boolean
    showFaceDownCardsTransparent: boolean
    /** The duel field's look (core/field-themes.ts); applies from the next duel. */
    fieldTheme: string
    /** Manual / editor duels: number each Activate as the next chain link
     * and resolve the chain link by link (domain/chain-mode.ts). Ignored in
     * engine rooms (Assisted Mode / bot duels). */
    chainMode: boolean
    /** Manual duels: a card goes straight to the leftmost free zone instead of asking which one. */
    autoPlaceZone: boolean
    /** Visuals (core/slim-mode.ts): full, reduced animations or slim. It sets reduceAnimations and
     * slimMode below (visualsFlags); change it with setVisuals, not those two flags. */
    visuals: VisualsLevel
    /** Fewer animations: no attack arrow, shake, flash, streaks, sparks, shatter or coin flips;
     * effects become plain fades (as with the OS "reduce motion" setting). */
    reduceAnimations: boolean
    /** Slim mode (core/slim-mode.ts): fewer frames, no shadows or bloom, reduced animations, no
     * command timeline. For slow machines and busy browsers; off unless the player turns it on. */
    slimMode: boolean
    /** Assisted Mode: drag a card from the hand onto a zone to play it (core/components/YGOHandDrag). */
    dragFromHand: boolean
    /** Assisted Mode: double-click (double-tap) a card for its quick action (ui/quick-action.ts). */
    doubleClickAction: boolean
    /** A Master Duel-style banner naming each card the opponent activates (ui/components/activation-banner). */
    showOpponentActivations: boolean
    /** The "Your turn" hint above the hand (ui/turn-hint.ts). null: shown to players new to bot
     * duels until it retires; true: switched on in the settings; false: switched off. */
    turnHints: boolean | null
}

export interface YGOPlayerSettingsAdapterOptions {
    autoSave?: boolean
}

type YGOPlayerSettingsChangeEvents = {
    [K in keyof YGOPlayerSettings as `on${Capitalize<string & K>}Change`]: (
        oldValue: YGOPlayerSettings[K],
        value: YGOPlayerSettings[K]
    ) => void;
};

export interface YGOPlayerSettingsEvents extends YGOPlayerSettingsChangeEvents {
    onMusicVolumeChange: (oldValue: number, value: number) => void
    onGameVolumeChange: (oldValue: number, value: number) => void
    onGameSpeedChange: (oldValue: number, value: number) => void
    onSettingsChanged: () => void
}

const DEFAULT_SETTINGS: YGOPlayerSettings = {
    musicVolume: 0.9,
    gameVolume: 0.9,
    gameSpeed: 1,
    showCardWhenPlayed: true,
    autoStartReplay: true,
    showFaceDownCardsTransparent: true,
    fieldTheme: "classic",
    chainMode: true,
    autoPlaceZone: false,
    visuals: "full",
    reduceAnimations: false,
    slimMode: false,
    dragFromHand: true,
    doubleClickAction: true,
    showOpponentActivations: true,
    turnHints: null
}

const YGO_SETTINGS_KEY = "ygo_player_settings";

export class YGOPlayerSettingsAdapter {
    private data: YGOPlayerSettings;
    private autoSave: boolean;
    public events: EventBus<YGOPlayerSettingsEvents>;
    private saveTimer: ReturnType<typeof setTimeout> | undefined;
    constructor(options?: YGOPlayerSettingsAdapterOptions) {
        this.autoSave = typeof options?.autoSave !== "undefined" ? !!options?.autoSave : true;
        this.saveTimer = undefined;
        this.data = this.loadConfig();
        this.events = new EventBus();
    }

    loadConfig() {
        const userSettings = getJsonFromLocalStorage(YGO_SETTINGS_KEY);
        const settings = deepMerge<YGOPlayerSettings>({ ...DEFAULT_SETTINGS }, userSettings);

        settings.gameSpeed = Math.min(Math.max(0, settings.gameSpeed), 3);
        // Item 32: one Visuals level; settings saved before it are migrated from the old flags.
        settings.visuals = migrateVisuals(userSettings, osPrefersReducedMotion());
        Object.assign(settings, visualsFlags(settings.visuals));
        // The old "Always redraw the field" setting (removed, item 32): only ?render=always forces it now.
        delete (settings as Partial<YGOPlayerSettings> & { alwaysRender?: unknown }).alwaysRender;

        return settings;
    }

    public getMusicVolume() {
        return this.data.musicVolume;
    }

    public setMusicVolume(value: number) {
        if (value !== this.data.musicVolume) {
            const oldValue = this.data.musicVolume;
            this.data.musicVolume = value;

            this.dispatchInternalSave();

            this.events.dispatch("onMusicVolumeChange", oldValue, value);
            this.events.dispatch("onSettingsChanged");
        }
    }

    public getGameVolume() {
        return this.data.gameVolume;
    }

    public setGameVolume(value: number) {
        if (value !== this.data.gameVolume) {
            const oldValue = this.data.gameVolume;
            this.data.gameVolume = value;

            this.dispatchInternalSave();

            this.events.dispatch("onGameVolumeChange", oldValue, value);
            this.events.dispatch("onSettingsChanged");
        }
    }

    public getGameSpeed() {
        return this.data.gameSpeed;
    }

    public setGameSpeed(value: number) {
        if (value !== this.data.gameSpeed) {
            const oldValue = this.data.gameSpeed;
            this.data.gameSpeed = Math.min(Math.max(0, value), 3);

            this.dispatchInternalSave();

            this.events.dispatch("onGameSpeedChange", oldValue, this.data.gameSpeed);
            this.events.dispatch("onSettingsChanged");
        }
    }

    public getShowFaceDownCardsTransparent() {
        return this.data.showFaceDownCardsTransparent;
    }

    public setShowFaceDownCardsTransparent(value: boolean) {
        if (value !== this.data.showFaceDownCardsTransparent) {
            const oldValue = this.data.showFaceDownCardsTransparent;
            this.data.showFaceDownCardsTransparent = value;

            this.dispatchInternalSave();

            this.events.dispatch("onShowFaceDownCardsTransparentChange", oldValue, value);
            this.events.dispatch("onSettingsChanged");
        }
    }

    public getFieldTheme() {
        return this.data.fieldTheme;
    }

    public setFieldTheme(value: string) {
        if (value !== this.data.fieldTheme) {
            const oldValue = this.data.fieldTheme;
            this.data.fieldTheme = value;
            this.dispatchInternalSave();
            this.events.dispatch("onFieldThemeChange", oldValue, value);
            this.events.dispatch("onSettingsChanged");
        }
    }

    public getVisuals(): VisualsLevel {
        return this.data.visuals;
    }

    /** The Visuals level, with the reduceAnimations / slimMode flags it maps to. */
    public setVisuals(value: VisualsLevel) {
        if (!isVisualsLevel(value)) return;
        const changed = value !== this.data.visuals;
        this.data.visuals = value;
        Object.assign(this.data, visualsFlags(value));
        if (changed) {
            this.dispatchInternalSave();
            this.events.dispatch("onSettingsChanged");
        }
    }

    private dispatchInternalSave() {
        if (this.autoSave) {
            clearTimeout(this.saveTimer);
            this.saveTimer = setTimeout(() => {
                this.save();
            }, 1000);
        }
    }

    public getStorageKey(): string {
        return YGO_SETTINGS_KEY;
    }

    public setConfigFromPath<K extends keyof YGOPlayerSettings>(key: K, value: YGOPlayerSettings[K]) {
        if (key === "visuals") {
            this.setVisuals(value as VisualsLevel);
            return;
        }
        this.data[key] = value;
        this.events.dispatch("onSettingsChanged");
        this.dispatchInternalSave();
    }

    public getConfigFromPath<K extends keyof YGOPlayerSettings>(key: K): YGOPlayerSettings[K] {
        return this.data[key];
    }

    public save() {
        const settingsAsString = safeStringify(this.data);
        safeSetItem(YGO_SETTINGS_KEY, settingsAsString);
    }
}