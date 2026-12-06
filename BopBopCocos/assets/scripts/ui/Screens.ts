import { Label, Node, Sprite, SpriteFrame, Tween, tween, UIOpacity, Vec3 } from 'cc';
import { COUNTDOWN, SCORE, SCREEN_H, SCREEN_W } from '../core/GameConfig';
import { Assets, TEX } from '../game/Assets';
import { Dim, makeDim, makeLabel, makeNode, makeSprite, place, setFrame } from '../game/NodeKit';
import { Viewport } from '../game/Viewport';
import { buttonStates, SpriteButton, VolumeSlider } from './Widgets';

/** What the menus can ask the game to do. Implemented by GameController. */
export interface MenuActions {
    start(): void;
    resume(): void;
    restart(): void;
    home(): void;
    openOptions(): void;
    openIntroduce(): void;
    openExit(): void;
    back(): void;
    quit(): void;
    togglePause(): void;
    /** The on-screen dive button. */
    dive(): void;
    toggleSound(): void;
    setMusicVolume(v: number): void;
    setSfxVolume(v: number): void;
}

/** Font sizes of the original (Font.cpp). */
export const FONT = { small: 30, normal: 50, medium: 80, big: 140 };

/** Base class: a layer over the whole screen that pops in and out. */
abstract class Screen {
    readonly node: Node;
    /**
     * Parent for the panel: a 1280x720 block kept in the middle of the screen, laid out in
     * the original's coordinates ((x, y) from the block's top-left corner).
     */
    protected readonly layer: Node;
    /** Parent for things pinned to the screen's edges, in game space. */
    protected readonly edges: Node;
    private readonly dim: Dim | null;
    private readonly content: Node;
    private readonly opacity: UIOpacity;

    protected constructor(name: string, parent: Node, dimAlpha: number) {
        this.node = makeNode(name, parent);
        this.dim = dimAlpha > 0 ? makeDim('Dim', this.node, dimAlpha) : null;
        this.edges = makeNode('Edges', this.node);
        // Content sits at the screen centre so the pop animation scales from the middle;
        // the layer inside it moves the origin back to the block's top-left corner.
        this.content = makeNode('Content', this.node);
        this.layer = makeNode('Layer', this.content);
        this.layer.setPosition(-SCREEN_W / 2, SCREEN_H / 2, 0);
        this.opacity = this.node.addComponent(UIOpacity);
        this.node.active = false;
    }

    get visible(): boolean {
        return this.node.active;
    }

    layout(vp: Viewport): void {
        this.dim?.resize(0, vp.top, vp.width, vp.height);
        place(this.content, vp.centerX, vp.centerY);
    }

    show(animate = true): void {
        this.node.active = true;
        this.node.setSiblingIndex(this.node.parent!.children.length - 1);
        Tween.stopAllByTarget(this.content);
        Tween.stopAllByTarget(this.opacity);
        if (!animate) {
            this.content.setScale(Vec3.ONE);
            this.opacity.opacity = 255;
            return;
        }
        this.content.setScale(0.9, 0.9, 1);
        this.opacity.opacity = 0;
        tween(this.content).to(0.18, { scale: Vec3.ONE }, { easing: 'backOut' }).start();
        tween(this.opacity).to(0.12, { opacity: 255 }).start();
    }

    hide(): void {
        this.node.active = false;
    }
}

export class StartScreen extends Screen {
    private readonly credit: Label;
    private readonly info: SpriteButton;

    constructor(parent: Node, a: Assets, act: MenuActions, canQuit: boolean) {
        super('StartScreen', parent, 0);
        const L = this.layer;
        const big = FONT.big;
        makeLabel('Title1', L, a.font, big, 'BOP!', 200, 150);
        makeLabel('Title2', L, a.font, big, 'BOP!', 300, 300);

        makeSprite('Box', L, a.frame(TEX.ui.startBox), 820, (SCREEN_H - 585) / 2);
        const sheet = TEX.ui.startButtons;
        const rowY = [0, 122, 244];
        const cells = (row: number): SpriteFrame[] => buttonStates(a.row(sheet, 4, 320, 113, 320, rowY[row]));
        // Without a quit option (browsers) the two remaining buttons are re-centred in the box.
        const ys = canQuit ? [210, 330, 450] : [270, 390];
        new SpriteButton('Start', L, cells(0), 870, ys[0], () => act.start());
        new SpriteButton('Options', L, cells(1), 870, ys[1], () => act.openOptions());
        new SpriteButton('Exit', L, cells(2), 870, 450, () => act.openExit()).visible = canQuit;

        // Pinned to the screen's left edge, whatever its shape.
        this.credit = makeLabel('Credit', this.edges, a.font, FONT.small, '@duykhanhxx03', 10, 20);
        this.info = new SpriteButton('Info', this.edges, a.column(TEX.ui.infoButton, 3, 110, 116), 10, 595, () => act.openIntroduce());
    }

    layout(vp: Viewport): void {
        super.layout(vp);
        place(this.credit.node, 10, vp.top + 20);
        this.info.moveTo(10, 595);
    }
}

export class PauseScreen extends Screen {
    constructor(parent: Node, a: Assets, act: MenuActions) {
        super('PauseScreen', parent, 90);
        const L = this.layer;
        makeSprite('Box', L, a.frame(TEX.ui.pauseBox), (SCREEN_W - 417) / 2, (SCREEN_H - 665) / 2);
        const sheet = TEX.ui.pauseButtons;
        const cells = (y: number): SpriteFrame[] => buttonStates(a.row(sheet, 4, 320, 113, 320, y));
        const x = (SCREEN_W - 320) / 2;
        new SpriteButton('Resume', L, cells(0), x, 160, () => act.resume());
        new SpriteButton('Restart', L, cells(122), x, 280, () => act.restart());
        new SpriteButton('Options', L, cells(241), x, 400, () => act.openOptions());
        new SpriteButton('Exit', L, cells(361), x, 515, () => act.openExit());
    }
}

/** Handle travel of the volume sliders (SDL: THRESHOLD_CONTROLER_LEFT/RIGHT minus the handle). */
const SLIDER_MIN_X = 570;
const SLIDER_MAX_X = 850 - 36;

export class OptionsScreen extends Screen {
    private readonly music: VolumeSlider;
    private readonly sfx: VolumeSlider;

    constructor(parent: Node, a: Assets, act: MenuActions) {
        super('OptionsScreen', parent, 90);
        const L = this.layer;
        makeSprite('Box', L, a.frame(TEX.ui.optionsBox), (SCREEN_W - 566) / 2, (SCREEN_H - 567) / 2);
        this.sfx = new VolumeSlider('Sfx', L, a.frame(TEX.ui.sfxHandle), SLIDER_MIN_X, SLIDER_MAX_X, 285, (v) => act.setSfxVolume(v));
        this.music = new VolumeSlider('Bgm', L, a.frame(TEX.ui.bgmHandle), SLIDER_MIN_X, SLIDER_MAX_X, 385, (v) => act.setMusicVolume(v));
        new SpriteButton('Back', L, a.column(TEX.ui.optionsBack, 3, 144, 152, 156), 320, 470, () => act.back());
    }

    sync(music: number, sfx: number): void {
        this.music.set(music);
        this.sfx.set(sfx);
    }
}

export class IntroduceScreen extends Screen {
    constructor(parent: Node, a: Assets, act: MenuActions) {
        super('IntroduceScreen', parent, 90);
        const L = this.layer;
        makeSprite('Box', L, a.frame(TEX.ui.introduceBox), (SCREEN_W - 782) / 2, (SCREEN_H - 600) / 2);
        new SpriteButton('Back', L, a.column(TEX.ui.introduceBack, 3, 144, 152, 156), 200, 470, () => act.back());
    }
}

export class ExitScreen extends Screen {
    constructor(parent: Node, a: Assets, act: MenuActions) {
        super('ExitScreen', parent, 90);
        const L = this.layer;
        makeSprite('Box', L, a.frame(TEX.ui.exitBox), (SCREEN_W - 567) / 2, (SCREEN_H - 431) / 2);
        const sheet = TEX.ui.exitButtons;
        new SpriteButton('No', L, a.column(sheet, 3, 144, 154, 154, 0), 410, 450, () => act.back());
        new SpriteButton('Yes', L, a.column(sheet, 3, 144, 154, 154, 156), 725, 450, () => act.quit());
    }
}

export class GameOverScreen extends Screen {
    private readonly stars: { sprite: Sprite; on: SpriteFrame; off: SpriteFrame }[];
    private readonly title: Label;
    private readonly score: Label;
    private readonly quip: Label;

    constructor(parent: Node, a: Assets, act: MenuActions) {
        super('GameOverScreen', parent, 90);
        const L = this.layer;
        makeSprite('Box', L, a.frame(TEX.ui.loseBox), (SCREEN_W - 542) / 2, 60);
        const pos = [[512, 210], [602, 190], [702, 210]];
        this.stars = TEX.ui.stars.map((s, i) => {
            const off = a.frame(s.off);
            const on = a.frame(s.on);
            const sprite = makeSprite(`Star${i + 1}`, L, off, pos[i][0], pos[i][1]);
            return { sprite, on, off };
        });
        this.title = makeLabel('Title', L, a.font, FONT.normal, 'YOUR SCORE', SCREEN_W / 2, 290, 0.5, 1);
        this.score = makeLabel('Score', L, a.font, FONT.medium, '0', SCREEN_W / 2, 350, 0.5, 1);
        new SpriteButton('Restart', L, a.column(TEX.ui.restart, 3, 144, 154), 568, 450, () => act.restart());
        this.quip = makeLabel('Quip', L, a.font, 40, '', SCREEN_W / 2, 618, 0.5, 1);
    }

    /** @param quip a word about what just happened, under the panel */
    present(score: number, isHighScore: boolean, quip = ''): void {
        this.title.string = isHighScore ? 'HIGH SCORE' : 'YOUR SCORE';
        this.score.string = `${score}`;
        this.quip.string = quip;
        this.stars.forEach((s, i) => {
            const lit = score >= SCORE.stars[i];
            setFrame(s.sprite, lit ? s.on : s.off);
            s.sprite.node.setScale(Vec3.ONE);
            if (lit) {
                s.sprite.node.setScale(0, 0, 1);
                tween(s.sprite.node).delay(0.15 + i * 0.15).to(0.25, { scale: Vec3.ONE }, { easing: 'backOut' }).start();
            }
        });
        this.show();
    }
}

/** 3, 2, 1, GO! before play resumes (LCountDown). */
export class CountdownScreen extends Screen {
    private readonly label: Label;
    private step = -1;
    private time = 0;
    private onDone: (() => void) | null = null;

    constructor(parent: Node, a: Assets) {
        super('Countdown', parent, 0);
        this.label = makeLabel('Text', this.layer, a.font, FONT.big, '', SCREEN_W / 2, SCREEN_H / 2, 0.5, 0.5);
    }

    run(onDone: () => void): void {
        this.onDone = onDone;
        this.step = -1;
        this.time = 0;
        this.show(false);
        this.advance();
    }

    cancel(): void {
        this.onDone = null;
        this.hide();
    }

    tick(dt: number): void {
        if (!this.visible || !this.onDone) return;
        this.time += dt;
        if (this.time >= COUNTDOWN.stepTime) {
            this.time -= COUNTDOWN.stepTime;
            this.advance();
        }
    }

    private advance(): void {
        this.step++;
        if (this.step >= COUNTDOWN.steps.length) {
            const done = this.onDone;
            this.cancel();
            done?.();
            return;
        }
        this.label.string = COUNTDOWN.steps[this.step];
        const n = this.label.node;
        n.setScale(1.4, 1.4, 1);
        Tween.stopAllByTarget(n);
        tween(n).to(0.2, { scale: Vec3.ONE }, { easing: 'quadOut' }).start();
    }
}
