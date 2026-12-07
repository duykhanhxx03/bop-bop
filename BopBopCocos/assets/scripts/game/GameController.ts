import { game, Game, Node, sys, UITransform } from 'cc';
import { JOKE_OPENERS, Mod, PITY_OPENER, THEME_TITLES } from '../core/Director';
import { Phase, World, WorldEvent } from '../core/World';
import { AudioService } from '../services/AudioService';
import { Action, InputService } from '../services/InputService';
import { SaveData } from '../services/SaveData';
import { Hud } from '../ui/Hud';
import {
    CountdownScreen, ExitScreen, GameOverScreen, IntroduceScreen, MenuActions, OptionsScreen, PauseScreen, StartScreen,
} from '../ui/Screens';
import { PLAYER, POWERS } from '../core/GameConfig';
import { Assets } from './Assets';
import { closeLine, gagLine, hurtLine, modLine, partingLine, powerLine, QUICK_RUN, runLine, smashLine, soonLine, stompLine } from './Banter';
import { Lens } from './Lens';
import { makeNode, place } from './NodeKit';
import { Viewport } from './Viewport';
import { WorldView } from './WorldView';

export enum Mode {
    Home,
    Playing,
    Paused,
    Countdown,
    GameOver,
}

/** Longest simulated step, so a stalled frame cannot tunnel the otter through an obstacle. */
const MAX_STEP = 1 / 30;
/**
 * Browsers report frame times that jitter by a millisecond or two around the screen's
 * refresh period, and moving the world by those uneven amounts shows as judder. The clock
 * learns the period from the frames themselves (their median, so it works at 60, 75, 90,
 * 120, 144 Hz or anything else) and reports each frame as a whole number of periods.
 */
class FrameClock {
    /** Seconds since the game started. */
    now = 0;
    private readonly recent: number[] = [];
    private period = 0;

    steady(dt: number): number {
        if (dt <= 0) return dt;
        this.now += dt;
        this.recent.push(dt);
        if (this.recent.length > FRAME_SAMPLES) this.recent.shift();
        if (this.recent.length >= FRAME_SAMPLES / 2) {
            const sorted = this.recent.slice().sort((x, y) => x - y);
            const median = sorted[sorted.length >> 1];
            // The estimate moves slowly, so a few odd frames do not change the pace.
            this.period = this.period > 0 && Math.abs(median - this.period) < this.period * 0.02 ? this.period : median;
        }
        if (this.period <= 0) return dt;
        const periods = Math.round(dt / this.period);
        if (periods < 1 || Math.abs(dt - periods * this.period) > this.period * FRAME_TOLERANCE) return dt;
        return periods * this.period;
    }
}

/** Coins taken within this long of each other ring up the scale. */
const COIN_STREAK_TIME = 0.7;
const COIN_NOTES = ['coin0', 'coin1', 'coin2', 'coin3', 'coin4', 'coin5', 'coin6', 'coin7'] as const;
/** Pickups are the most frequent sound of the game: they stay under everything else. */
const PICKUP_VOLUME = 0.6;

const FRAME_SAMPLES = 40;
const FRAME_TOLERANCE = 0.25;
/** Impacts stop time for an instant; after a crash it then runs slow and picks up again. */
const HIT_STOP = { stomp: 0.045, hurt: 0.07, crash: 0.09 };
const SLOW_MOTION = 0.3;
const SLOW_RECOVERY = 1.6;

type Overlay = OptionsScreen | IntroduceScreen | ExitScreen;

/** A crash within this run distance of a jump over a mirage is the mirage's doing. */
const FOOLED_DISTANCE = 900;
/** This many runs in a row that end at once, and the next one starts with a present. */
const PITY_AFTER = 3;
const MODS: readonly Mod[] = ['mirror', 'flip', 'moon', 'fog'];

/**
 * The game's state machine. One `mode` (home, playing, paused, countdown, game over) plus a
 * stack of overlays (options, how-to-play, quit) that "back" closes in order. This replaces
 * the SDL version's global menuStatus / menuPre / gameStatus flags and handle(TO_DO).
 */
export class GameController implements MenuActions {
    mode = Mode.Home;
    readonly world = new World();

    private readonly view: WorldView;
    private readonly hud: Hud;
    private readonly input: InputService;
    private readonly startScreen: StartScreen;
    private readonly pauseScreen: PauseScreen;
    private readonly gameOverScreen: GameOverScreen;
    private readonly countdown: CountdownScreen;
    private readonly options: OptionsScreen;
    private readonly introduce: IntroduceScreen;
    private readonly exitScreen: ExitScreen;
    private readonly overlays: Overlay[] = [];
    /** Where (run distance) the otter last jumped over a mirage, and what it then ran into. */
    private fooledAt = -Infinity;
    private partingWord = '';
    /** How long this run has lasted, and how many in a row were over at once. */
    private runSeconds = 0;
    private quickDeaths = 0;
    private diedQuickly = false;
    /** Seconds of hit-stop left, and how fast time runs (1: normally). */
    private hitStop = 0;
    private readonly clock = new FrameClock();
    private coinStreak = 0;
    private lastCoinAt = -1;
    private timeScale = 1;
    private readonly canQuit = sys.isNative;

    constructor(
        root: Node, assets: Assets, viewport: Viewport,
        private readonly save: SaveData, private readonly audio: AudioService, lens: Lens | null = null,
    ) {
        // Draw order: world, touch area, HUD, menus, HUD buttons.
        this.view = new WorldView(root, assets, lens);
        const touchArea = makeNode('TouchArea', root);
        const hudLayer = makeNode('HudLayer', root);
        const menus = makeNode('Menus', root);
        this.hud = new Hud(hudLayer, makeNode('HudButtonsLayer', root), assets, this);
        this.startScreen = new StartScreen(menus, assets, this, this.canQuit);
        this.pauseScreen = new PauseScreen(menus, assets, this);
        this.gameOverScreen = new GameOverScreen(menus, assets, this);
        this.countdown = new CountdownScreen(menus, assets);
        this.options = new OptionsScreen(menus, assets, this);
        this.introduce = new IntroduceScreen(menus, assets, this);
        this.exitScreen = new ExitScreen(menus, assets, this);

        this.input = new InputService((a) => this.onAction(a), touchArea);
        game.on(Game.EVENT_HIDE, this.onHide, this);

        // Everything follows the screen: now, and whenever its size changes.
        const screens = [
            this.startScreen, this.pauseScreen, this.gameOverScreen, this.countdown,
            this.options, this.introduce, this.exitScreen,
        ];
        viewport.onChange(() => {
            this.world.setViewWidth(viewport.width);
            this.view.layout(viewport);
            this.hud.layout(viewport);
            for (const screen of screens) screen.layout(viewport);
            place(touchArea, 0, viewport.top);
            touchArea.getComponent(UITransform)!.setContentSize(viewport.width, viewport.height);
        });

        this.hud.setMuted(audio.muted);
        this.home();
    }

    destroy(): void {
        this.input.destroy();
        game.off(Game.EVENT_HIDE, this.onHide, this);
    }

    tick(frameDt: number): void {
        const rawDt = this.clock.steady(frameDt);
        let dt = Math.min(rawDt, MAX_STEP);
        if (this.mode === Mode.Playing) {
            if (this.hitStop > 0) {
                this.hitStop -= dt;
                dt = 0;
            } else {
                dt *= this.timeScale;
                this.timeScale = Math.min(1, this.timeScale + SLOW_RECOVERY * rawDt);
            }
        }
        if (this.mode === Mode.Playing && dt > 0) {
            if (this.world.running) this.runSeconds += dt;
            for (const e of this.world.step(dt)) this.onWorldEvent(e);
        } else if (this.mode === Mode.Home) {
            this.world.step(dt); // idle animation only
        }
        this.countdown.tick(dt);

        // While paused nothing moves; otherwise the background follows the world, also
        // while it brakes after a crash.
        const frozen = this.mode === Mode.Paused || this.mode === Mode.Countdown;
        this.view.render(this.world, frozen ? 0 : dt, frozen || this.mode === Mode.Home ? 0 : this.world.speed);
        const score = this.world.score;
        this.hud.setStatus(this.world.lives, this.world.powers);
        this.hud.setMultiplier(this.mode !== Mode.Home && this.world.running ? this.world.scale : 1);
        this.hud.setScore(score, Math.max(this.save.highScore, this.mode === Mode.Home ? 0 : score), rawDt);
    }

    // ---- MenuActions -------------------------------------------------------------------

    start(): void {
        this.audio.ensureMusic();
        this.beginRun();
    }

    restart(): void {
        this.beginRun();
    }

    resume(): void {
        if (this.mode !== Mode.Paused) return;
        this.closeOverlays();
        this.pauseScreen.hide();
        this.mode = Mode.Countdown;
        this.countdown.run(() => {
            this.mode = Mode.Playing;
            this.hud.setPaused(false);
        });
    }

    home(): void {
        this.closeOverlays();
        this.pauseScreen.hide();
        this.gameOverScreen.hide();
        this.countdown.cancel();
        this.world.clear();
        this.mode = Mode.Home;
        this.hud.setInGame(false);
        this.hud.setPaused(false);
        this.startScreen.show();
    }

    dive(): void {
        this.onAction(Action.Down);
    }

    togglePause(): void {
        switch (this.mode) {
            case Mode.Playing:
            case Mode.Countdown: this.pause(); break;
            case Mode.Paused: this.resume(); break;
            case Mode.GameOver: this.home(); break;
            default: break;
        }
    }

    openOptions(): void {
        this.options.sync(this.audio.muted ? 0 : this.audio.musicVolume, this.audio.muted ? 0 : this.audio.sfxVolume);
        this.pushOverlay(this.options);
    }

    openIntroduce(): void {
        this.pushOverlay(this.introduce);
    }

    openExit(): void {
        this.pushOverlay(this.exitScreen);
    }

    back(): void {
        this.overlays.pop()?.hide();
    }

    quit(): void {
        if (this.canQuit) {
            game.end();
            return;
        }
        // A browser tab cannot close itself: quitting a run goes back to the home screen.
        this.home();
    }

    toggleSound(): void {
        this.audio.setMuted(!this.audio.muted);
        this.hud.setMuted(this.audio.muted);
        if (this.options.visible) this.openOptions();
    }

    setMusicVolume(v: number): void {
        const wasMuted = this.audio.muted;
        this.audio.setMusicVolume(v);
        this.afterVolumeChange(wasMuted);
    }

    setSfxVolume(v: number): void {
        const wasMuted = this.audio.muted;
        this.audio.setSfxVolume(v);
        this.afterVolumeChange(wasMuted);
    }

    /** Moving a slider unmutes; the other slider then shows its restored volume again. */
    private afterVolumeChange(wasMuted: boolean): void {
        this.hud.setMuted(false);
        if (wasMuted) this.options.sync(this.audio.musicVolume, this.audio.sfxVolume);
    }

    // ---- internals ---------------------------------------------------------------------

    private beginRun(): void {
        this.closeOverlays();
        this.startScreen.hide();
        this.pauseScreen.hide();
        this.gameOverScreen.hide();
        this.countdown.cancel();
        this.mode = Mode.Playing;
        this.hud.setInGame(true);
        this.hud.setPaused(false);

        // No two runs start alike: the opener and the first themed level are dealt from
        // bags that remember what this player has already seen, the rest is shuffled.
        const run = this.save.startRun();
        // (A first run starts honestly whatever is drawn, so nothing is drawn for it.)
        let opener = run <= 1 ? JOKE_OPENERS[0] : JOKE_OPENERS[this.save.draw('opener', JOKE_OPENERS.length)];
        if (this.quickDeaths >= PITY_AFTER) {
            opener = PITY_OPENER;
            this.quickDeaths = 0;
        }
        const first = this.save.draw('theme', THEME_TITLES.length);
        const rest = THEME_TITLES.map((_, i) => i).filter((i) => i !== first);
        for (let i = rest.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [rest[i], rest[j]] = [rest[j], rest[i]];
        }
        this.world.start({ run, opener, themes: [first, ...rest] });
        const line = runLine(run, this.diedQuickly);
        if (line) this.hud.banner(line);

        this.fooledAt = -Infinity;
        this.partingWord = '';
        this.runSeconds = 0;
        this.diedQuickly = false;
        this.hitStop = 0;
        this.timeScale = 1;
    }

    /** A point of the world, where the view draws it (the world can be mirrored or upside down). */
    private popupAt(text: string, x: number, y: number, style: 'soft' | 'loud' | 'cool' = 'soft'): void {
        const at = this.view.toScreen(x, y);
        this.hud.popup(text, at.x, at.y, style);
    }

    private pause(): void {
        if (this.mode !== Mode.Playing && this.mode !== Mode.Countdown) return;
        this.countdown.cancel();
        this.world.player.releaseJump();
        this.mode = Mode.Paused;
        this.hud.setPaused(true);
        this.pauseScreen.show();
    }

    private pushOverlay(screen: Overlay): void {
        if (this.overlays.includes(screen)) return;
        this.overlays.push(screen);
        screen.show();
    }

    private closeOverlays(): void {
        while (this.overlays.length) this.overlays.pop()!.hide();
    }

    private onHide(): void {
        this.pause();
    }

    private onAction(action: Action): void {
        if (action === Action.JumpRelease) {
            this.world.player.releaseJump();
            return;
        }
        if (this.overlays.length) {
            if (action === Action.Back) this.back();
            return;
        }
        switch (this.mode) {
            case Mode.Home:
                if (action === Action.Confirm) this.start();
                break;
            case Mode.Playing:
                if (this.world.phase === Phase.Crashing) break;
                if (action === Action.JumpPress) this.world.player.tap();
                else if (action === Action.Down) this.world.player.pressDown();
                else if (action === Action.Back) this.pause();
                break;
            case Mode.Paused:
                if (action === Action.Back || action === Action.Confirm) this.resume();
                break;
            case Mode.Countdown:
                if (action === Action.Back) this.pause();
                break;
            case Mode.GameOver:
                if (action === Action.Confirm) this.restart();
                else if (action === Action.Back) this.home();
                break;
        }
    }

    private onWorldEvent(e: WorldEvent): void {
        switch (e.type) {
            case 'jump':
                this.audio.play('jump');
                this.view.onJump(e.air);
                break;
            case 'land':
                this.view.onLand(e.dive);
                break;
            case 'pickup':
                // Coins come in rows: each one taken soon after the last rings a note higher,
                // quietly. Only a gem is worth a number on the screen.
                if (e.entity.def.kind === 'gem') {
                    this.audio.play('gem', PICKUP_VOLUME);
                    this.popupAt(`+${e.points}`, e.entity.x + e.entity.def.frameW / 2, e.entity.y);
                } else {
                    this.coinStreak = this.clock.now - this.lastCoinAt < COIN_STREAK_TIME ? Math.min(COIN_NOTES.length - 1, this.coinStreak + 1) : 0;
                    this.lastCoinAt = this.clock.now;
                    this.audio.play(COIN_NOTES[this.coinStreak], PICKUP_VOLUME);
                }
                this.view.onPickup(e.entity);
                {
                    const at = this.view.toScreen(e.entity.x + e.entity.def.frameW / 2, e.entity.y + e.entity.def.frameH / 2);
                    this.hud.collect(at.x, at.y, e.entity.def.kind === 'gem');
                }
                break;
            case 'levelUp':
                this.audio.play('pass');
                this.hud.banner(e.title);
                this.view.onLevelUp();
                break;
            case 'banner':
                this.hud.banner(e.text, true);
                break;
            case 'rush':
                if (e.on) {
                    this.audio.play('pass');
                    this.hud.banner(`RUSH! x${this.world.scoreScale}`, true);
                }
                break;
            case 'bonus':
                if (e.on) this.hud.banner('BONUS TIME!');
                break;
            case 'gag': {
                const { sfx, word } = gagLine(e.kind);
                if (sfx) this.audio.play(sfx);
                this.view.onGag(e.kind, e.entity);
                if (e.kind === 'fake') {
                    // Said over the otter, which is in the air looking silly.
                    this.fooledAt = this.world.distance;
                    this.popupAt(word, this.world.player.x + PLAYER.frameW / 2, this.world.player.y + 60, 'loud');
                } else {
                    this.popupAt(word, e.entity.x + e.entity.def.frameW / 2, e.entity.y - 30, 'loud');
                }
                break;
            }
            case 'stomp':
                this.audio.play('squish');
                this.view.onStomp(e.entity);
                this.hitStop = HIT_STOP.stomp;
                this.popupAt(stompLine(e.combo, e.points), e.entity.x + e.entity.def.frameW / 2, e.entity.y - 30, 'loud');
                break;
            case 'close':
                this.audio.play('tick');
                this.popupAt(closeLine(e.points), this.world.player.x + PLAYER.frameW / 2, this.world.player.y + 50, 'cool');
                break;
            case 'modSoon':
                this.audio.play('tick');
                this.view.onModSoon(e.mod, e.time);
                if (!e.quiet) this.hud.banner(soonLine(e.mod, e.on));
                break;
            case 'mod':
                // The view follows world.mods by itself; a themed level's title already says it.
                this.audio.play('warp');
                this.view.onModChange();
                if (!e.quiet) this.hud.banner(modLine(e.mod, e.on), e.on);
                break;
            case 'hurt':
                this.audio.play('nope');
                this.view.onHurt();
                this.hitStop = HIT_STOP.hurt;
                this.popupAt(hurtLine(e.lives), this.world.player.x + PLAYER.frameW / 2, this.world.player.y + 40, 'loud');
                break;
            case 'power':
                this.audio.play('gem');
                this.view.onPower(e.entity);
                this.popupAt(
                    powerLine(e.power, e.spare ? POWERS.spareHeart * this.world.scale : 0),
                    this.world.player.x + PLAYER.frameW / 2, this.world.player.y + 30, 'cool',
                );
                break;
            case 'powerEnd':
                this.audio.play('tick');
                break;
            case 'smash':
                this.audio.play('squish');
                this.view.onSmash(e.entity);
                this.popupAt(smashLine(e.points), e.entity.x + e.entity.def.frameW / 2, e.entity.y - 30);
                break;
            case 'crash':
                this.audio.play('lose');
                this.view.onCrash(e.by);
                this.hitStop = HIT_STOP.crash;
                this.timeScale = SLOW_MOTION;
                this.diedQuickly = this.runSeconds < QUICK_RUN;
                this.quickDeaths = this.diedQuickly ? this.quickDeaths + 1 : 0;
                this.partingWord = partingLine({
                    by: e.by,
                    fooled: this.world.distance - this.fooledAt < FOOLED_DISTANCE,
                    seconds: this.runSeconds,
                    mod: MODS.find((m) => this.world.mods[m]) ?? null,
                });
                break;
            case 'gameOver': {
                const score = this.world.score;
                const isHighScore = this.save.submitScore(score);
                this.mode = Mode.GameOver;
                this.gameOverScreen.present(score, isHighScore, this.partingWord);
                break;
            }
        }
    }
}
