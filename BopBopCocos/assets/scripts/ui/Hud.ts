import { Color, EventTouch, Label, Node, screen, Sprite, SpriteFrame, sys, Tween, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { POWER_IDS, powerDef, PowerId } from '../core/Catalog';
import { LIVES } from '../core/GameConfig';
import { Assets, TEX } from '../game/Assets';
import { fxFrames, paint } from '../game/Fx';
import { makeLabel, makeNode, makeSprite, place } from '../game/NodeKit';
import { Viewport } from '../game/Viewport';
import { FONT, MenuActions } from './Screens';
import { SpriteButton } from './Widgets';

const GOLD = new Color(255, 221, 64, 255);
const HOT = new Color(255, 120, 70, 255);
const WHITE = new Color(255, 255, 255, 255);
const COOL = new Color(120, 235, 255, 255);
/** Room kept between a message and the edges of the screen. */
const EDGE = 30;

/** Diameter of the dive button and its distance from the corner, px. */
const DIVE_SIZE = 150;
const DIVE_MARGIN = 28;
const DIVE_IDLE = 150;
const DIVE_PRESSED = 255;

const band = (x: number, from: number, to: number): number => (x >= from && x <= to ? 1 : 0);

/** A faint disc with a rim and an arrow pointing down. */
function diveFrame(): SpriteFrame {
    return paint(DIVE_SIZE, DIVE_SIZE, (u, v) => {
        const r = Math.hypot(u, v);
        const disc = r < 0.96 ? 0.22 : 0;
        const rim = band(r, 0.9, 0.96) * 0.75;
        const shaft = band(Math.abs(u), 0, 0.085) * band(v, -0.48, 0.12);
        const head = band(v, 0.04, 0.52) * (Math.abs(u) < (0.52 - v) * 0.85 ? 1 : 0);
        return Math.max(disc, rim, shaft * 0.95, head * 0.95);
    });
}

/** Four corner brackets on a faint disc; pointing inwards when `leave`. */
function fullscreenFrame(leave: boolean): SpriteFrame {
    return paint(65, 65, (u, v) => {
        const a = Math.abs(u);
        const b = Math.abs(v);
        const disc = Math.hypot(u, v) < 0.97 ? 0.28 : 0;
        const box = band(a, 0.26, 0.58) * band(b, 0.26, 0.58);
        const corner = leave ? (a < 0.37 || b < 0.37 ? 1 : 0) : (a > 0.47 || b > 0.47 ? 1 : 0);
        return Math.max(disc, box * corner * 0.95);
    });
}

/** Hearts and running power-ups, under the buttons: sizes and spacing, px. */
const STATUS = { x: 34, y: 92, heart: 40, heartStep: 46, gap: 26, power: 40, powerStep: 96 };
const HEART_LOST = new Color(40, 30, 40, 130);
type Timed = Exclude<PowerId, 'heart'>;
const TIMED: readonly Timed[] = POWER_IDS.filter((id): id is Timed => id !== 'heart');

/** Game-space y of the bottom edge of the screen. */
const SCREEN_BOTTOM = 720;

/** Once the game fills the screen it can ask to stay on its side (not every browser agrees). */
function lockLandscape(): void {
    try {
        const o = (globalThis as { screen?: { orientation?: { lock?: (kind: string) => Promise<void> } } }).screen?.orientation;
        o?.lock?.('landscape').catch(() => undefined);
    } catch {
        // No such API: nothing to lock.
    }
}

/** How a popup is said: `soft` a "+10", `loud` a word someone shouts, `cool` a feat of the otter. */
export type PopupStyle = 'soft' | 'loud' | 'cool';

/**
 * In-game overlay: score, high score, the pause / home / sound buttons, "+10" popups and
 * banners. Buttons hug the top-left corner, the score the top-right one and the high score
 * the top centre, on any screen shape. The score is one number (distance + pickups); the
 * SDL version showed the pickup bonus as a separate "+N" line.
 */
export class Hud {
    readonly node: Node;
    private readonly buttons: Node;
    private readonly score: Label;
    private readonly best: Label;
    private readonly multiplier: Label;
    private readonly pause: SpriteButton;
    private readonly sound: SpriteButton;
    private readonly pauseFrames: SpriteFrame[];
    private readonly soundFrames: SpriteFrame[];
    private readonly fx: Node;
    /** Touch screens only: a button to dive with, and one to fill the screen. */
    private readonly diveButton: Node | null = null;
    private readonly fullscreen: SpriteButton | null = null;
    private inGame = false;
    private readonly status: Node;
    private readonly hearts: Sprite[] = [];
    private readonly timers: Record<Timed, { node: Node; label: Label }>;
    private shownLives = -1;
    private shownTimers = '';
    private shownScale = -1;
    private bannerNode: Node | null = null;
    private bannerX = 0;
    private bannerY = 0;
    private width = 0;
    private top = 0;
    private shownScore = -1;
    private shownBest = -1;

    /**
     * @param buttonsParent the buttons go on a layer above the menus, so pause / home / sound
     *   stay usable on the pause and game-over screens (as in the original)
     */
    constructor(parent: Node, buttonsParent: Node, private readonly assets: Assets, act: MenuActions) {
        this.node = makeNode('Hud', parent);
        this.fx = makeNode('Fx', this.node);

        this.buttons = makeNode('HudButtons', buttonsParent);
        this.pauseFrames = assets.row(TEX.ui.hudPause, 2, 65, 65);
        this.soundFrames = assets.row(TEX.ui.hudSound, 2, 65, 65);
        const homeFrame = assets.frame(TEX.ui.hudHome, 65, 0, 65, 65);
        this.pause = new SpriteButton('Pause', this.buttons, [this.pauseFrames[0]], 30, 10, () => act.togglePause());
        new SpriteButton('Home', this.buttons, [homeFrame], 115, 10, () => act.home());
        this.sound = new SpriteButton('Sound', this.buttons, [this.soundFrames[0]], 200, 10, () => act.toggleSound());

        if (sys.isMobile) {
            const dive = makeSprite('Dive', this.node, diveFrame(), 0, 0, 0.5, 0.5);
            const opacity = dive.node.addComponent(UIOpacity);
            opacity.opacity = DIVE_IDLE;
            // It dives the moment it is touched, not when the finger lifts.
            dive.node.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
                e.propagationStopped = true;
                opacity.opacity = DIVE_PRESSED;
                act.dive();
            });
            const lift = (): void => { opacity.opacity = DIVE_IDLE; };
            dive.node.on(Node.EventType.TOUCH_END, lift);
            dive.node.on(Node.EventType.TOUCH_CANCEL, lift);
            this.diveButton = dive.node;

            if (screen.supportsFullScreen) {
                const frames = [fullscreenFrame(false), fullscreenFrame(true)];
                const button = this.fullscreen = new SpriteButton('Fullscreen', buttonsParent, [frames[0]], 30, 10, () => {
                    const leave = screen.fullScreen();
                    (leave ? screen.exitFullScreen() : screen.requestFullScreen())
                        .then(() => { if (!leave) lockLandscape(); })
                        .catch(() => undefined);
                });
                screen.on('fullscreen-change', () => { if (button.node.isValid) button.setFrames([frames[screen.fullScreen() ? 1 : 0]]); });
            }
        }

        // Lives as hearts, then the power-ups that are running, each with its seconds left.
        this.status = makeNode('Status', this.node);
        const heart = assets.frame(powerDef('heart').texture);
        for (let i = 0; i < LIVES.max; i++) {
            const sprite = makeSprite(`Heart${i}`, this.status, heart, STATUS.x + i * STATUS.heartStep, 0);
            sprite.node.setScale(STATUS.heart / 48, STATUS.heart / 48, 1);
            this.hearts.push(sprite);
        }
        const timers = {} as Record<Timed, { node: Node; label: Label }>;
        for (const id of TIMED) {
            const node = makeNode(`Timer-${id}`, this.status);
            const icon = makeSprite('Icon', node, assets.frame(powerDef(id).texture), 0, 0);
            icon.node.setScale(STATUS.power / 48, STATUS.power / 48, 1);
            const label = makeLabel('Seconds', node, assets.font, FONT.small, '', STATUS.power + 6, 4, 0, 1);
            node.active = false;
            timers[id] = { node, label };
        }
        this.timers = timers;

        this.best = makeLabel('Best', this.node, assets.font, FONT.normal, '', 0, 0, 0.5, 1);
        this.score = makeLabel('Score', this.node, assets.font, FONT.normal, '', 0, 0, 1, 1);
        this.multiplier = makeLabel('Multiplier', this.node, assets.font, FONT.small, '', 0, 0, 1, 1, HOT);
    }

    layout(vp: Viewport): void {
        place(this.buttons, 0, vp.top);
        this.top = vp.top;
        this.width = vp.width;
        if (this.diveButton) place(this.diveButton, DIVE_MARGIN + DIVE_SIZE / 2, SCREEN_BOTTOM - DIVE_MARGIN - DIVE_SIZE / 2);
        place(this.status, 0, vp.top + STATUS.y);
        this.placeFullscreen();
        place(this.best.node, vp.centerX, vp.top + 10);
        place(this.score.node, vp.width - 20, vp.top + 10);
        place(this.multiplier.node, vp.width - 20, vp.top + 66);
        this.bannerX = vp.centerX;
        this.bannerY = vp.centerY - 160;
        this.width = vp.width;
    }

    /** In a run: buttons and score visible. At home: only the high score. */
    setInGame(inGame: boolean): void {
        this.buttons.active = inGame;
        this.inGame = inGame;
        if (this.diveButton) this.diveButton.active = inGame;
        this.status.active = inGame;
        this.placeFullscreen();
        this.score.node.active = inGame;
        this.setMultiplier(1);
        if (!inGame) {
            this.fx.removeAllChildren();
            this.bannerNode = null;
        }
    }

    /** Next to the other buttons in a run; in the top-right corner on the home screen. */
    private placeFullscreen(): void {
        this.fullscreen?.moveTo(this.inGame ? 285 : this.width - 95, this.top + 10);
    }

    setPaused(paused: boolean): void {
        this.pause.setFrames([this.pauseFrames[paused ? 1 : 0]]);
    }

    setMuted(muted: boolean): void {
        this.sound.setFrames([this.soundFrames[muted ? 1 : 0]]);
    }

    /** The score rolls up to its value instead of jumping when a bonus lands. */
    setScore(score: number, best: number, dt = 0): void {
        if (score !== this.shownScore) {
            const gap = score - this.shownScore;
            const far = gap < 0 || gap > 400 || this.shownScore < 0 || dt <= 0;
            this.shownScore = far ? score : this.shownScore + Math.min(gap, Math.max(1, Math.ceil(gap * Math.min(1, 14 * dt))));
            this.score.string = `${this.shownScore}`;
        }
        if (best !== this.shownBest) {
            this.shownBest = best;
            this.best.string = `HI: ${best}`;
        }
    }

    /**
     * Something was picked up at (x, y): a spark flies to the score, which jumps as it lands.
     */
    collect(x: number, y: number, gem: boolean): void {
        const spark = makeSprite('Spark', this.fx, fxFrames().glow, x, y, 0.5, 0.5);
        spark.color = gem ? COOL : GOLD;
        spark.node.setScale(0.45, 0.45, 1);
        spark.node.addComponent(UIOpacity).opacity = 170;
        const to = this.score.node.position.clone().add(new Vec3(-40, -28, 0));
        // An arc: sideways at an even pace, upwards with a swing.
        const from = spark.node.position.clone();
        const flight = { k: 0 };
        tween(flight)
            .to(0.38, { k: 1 }, {
                easing: 'quadIn',
                onUpdate: () => {
                    if (!spark.node.isValid) return;
                    const k = flight.k;
                    spark.node.setPosition(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k + 60 * Math.sin(Math.PI * k), 0);
                },
            })
            .call(() => {
                if (spark.node.isValid) spark.node.destroy();
                const node = this.score.node;
                if (!node.isValid) return;
                Tween.stopAllByTarget(node);
                node.setScale(1.08, 1.08, 1);
                tween(node).to(0.18, { scale: Vec3.ONE }, { easing: 'quadOut' }).start();
            })
            .start();
    }

    /** Shows "x2" under the score while points are multiplied. */
    setMultiplier(scale: number): void {
        if (scale === this.shownScale) return;
        this.shownScale = scale;
        this.multiplier.string = scale > 1 ? `x${scale}` : '';
    }

    /** Hearts for the lives left, and the seconds left of each running power-up. */
    setStatus(lives: number, powers: Readonly<Record<Timed, number>>): void {
        if (lives !== this.shownLives) {
            const lost = lives < this.shownLives;
            this.shownLives = lives;
            this.hearts.forEach((heart, i) => {
                heart.color = i < lives ? WHITE : HEART_LOST;
                // The heart that has just changed hands makes itself seen.
                if (i !== (lost ? lives : lives - 1) || !this.inGame) return;
                const k = STATUS.heart / 48;
                Tween.stopAllByTarget(heart.node);
                heart.node.setScale(k * 1.7, k * 1.7, 1);
                tween(heart.node).to(0.3, { scale: new Vec3(k, k, 1) }, { easing: 'backOut' }).start();
            });
        }
        const seconds = TIMED.map((id) => Math.ceil(powers[id]));
        const key = seconds.join(',');
        if (key === this.shownTimers) return;
        this.shownTimers = key;
        let x = STATUS.x + LIVES.max * STATUS.heartStep + STATUS.gap;
        TIMED.forEach((id, i) => {
            const { node, label } = this.timers[id];
            node.active = seconds[i] > 0;
            if (!node.active) return;
            label.string = `${seconds[i]}`;
            place(node, x, 0);
            x += STATUS.powerStep;
        });
    }

    /**
     * Floating text where something happened (game-space position), kept inside the screen.
     * A loud one is bigger and stays a little longer.
     */
    popup(text: string, x: number, y: number, style: PopupStyle = 'soft'): void {
        const loud = style === 'loud';
        const color = loud ? WHITE : style === 'cool' ? COOL : GOLD;
        const label = makeLabel('Popup', this.fx, this.assets.font, loud ? FONT.normal : FONT.small, text, x, y, 0.5, 0.5, color);
        const node = label.node;
        const half = this.measure(label) / 2 + EDGE;
        if (half * 2 < this.width) place(node, Math.min(this.width - half, Math.max(half, x)), y);
        const opacity = node.addComponent(UIOpacity);
        const time = loud ? 1 : 0.7;
        const end = node.position.clone().add(new Vec3(0, 70, 0));
        if (loud) {
            node.setScale(0.4, 0.4, 1);
            tween(node).to(0.15, { scale: Vec3.ONE }, { easing: 'backOut' }).start();
        }
        tween(node).to(time, { position: end }, { easing: 'quadOut' }).call(() => node.destroy()).start();
        tween(opacity).delay(time - 0.4).to(0.35, { opacity: 0 }).start();
    }

    /** Short centred message (level, swarm, rush...). A new one replaces the previous. */
    banner(text: string, hot = false): void {
        if (this.bannerNode?.isValid) this.bannerNode.destroy();
        const label = makeLabel('Banner', this.fx, this.assets.font, FONT.medium, text, this.bannerX, this.bannerY, 0.5, 0.5, hot ? HOT : GOLD);
        const node = label.node;
        this.bannerNode = node;
        const opacity = node.addComponent(UIOpacity);
        // A long title is shrunk to fit a narrow screen.
        const fit = Math.min(1, (this.width - 2 * EDGE) / Math.max(1, this.measure(label)));
        node.setScale(0.5 * fit, 0.5 * fit, 1);
        tween(node).to(0.25, { scale: new Vec3(fit, fit, 1) }, { easing: 'backOut' }).delay(1.1).call(() => node.destroy()).start();
        tween(opacity).delay(1).to(0.3, { opacity: 0 }).start();
    }

    /** Width of a label's text, px. */
    private measure(label: Label): number {
        label.updateRenderData(true);
        return label.node.getComponent(UITransform)!.contentSize.width;
    }
}
