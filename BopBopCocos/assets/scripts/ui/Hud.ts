import { Color, Label, Node, SpriteFrame, Tween, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { Assets, TEX } from '../game/Assets';
import { fxFrames } from '../game/Fx';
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
    private bannerNode: Node | null = null;
    private bannerX = 0;
    private bannerY = 0;
    private width = 0;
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

        this.best = makeLabel('Best', this.node, assets.font, FONT.normal, '', 0, 0, 0.5, 1);
        this.score = makeLabel('Score', this.node, assets.font, FONT.normal, '', 0, 0, 1, 1);
        this.multiplier = makeLabel('Multiplier', this.node, assets.font, FONT.small, '', 0, 0, 1, 1, HOT);
    }

    layout(vp: Viewport): void {
        place(this.buttons, 0, vp.top);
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
        this.score.node.active = inGame;
        this.setMultiplier(1);
        if (!inGame) {
            this.fx.removeAllChildren();
            this.bannerNode = null;
        }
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
        spark.node.setScale(0.7, 0.7, 1);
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
                node.setScale(1.22, 1.22, 1);
                tween(node).to(0.18, { scale: Vec3.ONE }, { easing: 'quadOut' }).start();
            })
            .start();
    }

    /** Shows "x2" under the score while points are multiplied. */
    setMultiplier(scale: number): void {
        this.multiplier.string = scale > 1 ? `x${scale}` : '';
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
