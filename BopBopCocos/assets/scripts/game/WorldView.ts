import { Color, Graphics, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import { ALL_ENTITY_DEFS, EntityDef } from '../core/Catalog';
import { Gag } from '../core/Entity';
import { GROUND_Y, MODS, OBSTACLE_BOTTOM_Y, PHYSICS, PLAYER, POWERS, SCREEN_H, SCREEN_W, SPEED, TRICKS } from '../core/GameConfig';
import { PlayerState } from '../core/Player';
import { Entity, entityFrame, Phase, World } from '../core/World';
import { Mod } from '../core/Director';
import { Assets, TEX } from './Assets';
import { burst, fxFrames, Particles } from './Fx';
import { Lens, WORLD_LAYER } from './Lens';
import { makeNode, makeSprite, place, setFrame } from './NodeKit';
import { Viewport } from './Viewport';

interface ScrollLayer {
    root: Node;
    frame: SpriteFrame;
    tiles: Sprite[];
    /** Full-screen art: scaled to cover tall screens and anchored to the bottom. */
    cover: boolean;
    /** Top edge in game space, for layers that are not full-screen. */
    y: number;
    /** Share of the world speed this layer moves at (1 = with the ground). */
    factor: number;
    tileW: number;
    offset: number;
}

/**
 * Endless parallax background (gBackground): three far layers, bushes and ground.
 * Each layer is a row of tiles, as many as the screen is wide. Far layers are full-screen
 * paintings: on a screen taller than 16:9 they are scaled up from the bottom so they still
 * reach the top. Layers move at a share of the world speed, so they slow down and stop
 * with the world instead of jumping between fixed speeds.
 */
class BackgroundView {
    private readonly layers: ScrollLayer[] = [];
    private readonly tint = new Color(255, 255, 255, 255);
    private viewWidth = SCREEN_W;

    constructor(parent: Node, assets: Assets) {
        const root = makeNode('Background', parent);
        TEX.bg.forEach((path, i) => this.add(root, assets.frame(path), true, 0, SPEED.parallax[i]));
        this.add(root, assets.frame(TEX.bgNear), false, SCREEN_H - 205, 1);
        this.add(root, assets.frame(TEX.ground), false, SCREEN_H - 110, 1);
    }

    layout(vp: Viewport): void {
        this.viewWidth = vp.width;
        for (const layer of this.layers) {
            const scale = layer.cover ? vp.coverScale : 1;
            // Whole pixels, so neighbouring tiles never leave a seam.
            const w = Math.ceil(layer.frame.rect.width * scale);
            const h = Math.ceil(layer.frame.rect.height * scale);
            layer.tileW = w;
            const count = Math.ceil(vp.width / w) + 1;
            while (layer.tiles.length < count) {
                const sprite = makeSprite(`${layer.root.name}_${layer.tiles.length}`, layer.root, layer.frame);
                sprite.color = this.tint;
                layer.tiles.push(sprite);
            }
            layer.tiles.forEach((tile, i) => {
                tile.node.active = i < count;
                // One pixel wider than its slot, so no seam shows between tiles at sub-pixel positions.
                tile.node.getComponent(UITransform)!.setContentSize(w + 1, h);
            });
            if (layer.cover) layer.y = SCREEN_H - h;
        }
        this.place();
    }

    step(dt: number, worldSpeed: number): void {
        for (const layer of this.layers) {
            const speed = worldSpeed * layer.factor;
            // Far layers are scaled with the screen, and so is their motion.
            const scale = layer.cover ? layer.tileW / layer.frame.rect.width : 1;
            layer.offset = (layer.offset - speed * scale * dt) % layer.tileW;
        }
        this.place();
    }

    /** Colours the whole background (time of day, rush). */
    setTint(color: Color): void {
        if (this.tint.equals(color)) return;
        this.tint.set(color);
        for (const layer of this.layers) for (const tile of layer.tiles) tile.color = this.tint;
    }

    private place(): void {
        for (const layer of this.layers) {
            // Not rounded: slow layers glide instead of stepping a pixel at a time.
            const x = layer.offset;
            layer.tiles.forEach((tile, i) => place(tile.node, x + i * layer.tileW, layer.y));
        }
    }

    private add(root: Node, frame: SpriteFrame, cover: boolean, y: number, factor: number): void {
        const layerRoot = makeNode(`Layer${this.layers.length + 1}`, root);
        this.layers.push({ root: layerRoot, frame, tiles: [], cover, y, factor, tileW: frame.rect.width, offset: 0 });
    }
}

/**
 * LIGHTS OUT: darkness over the road ahead, from a soft edge to the right end of the
 * screen. It is drawn once per screen size and only moved afterwards.
 */
class FogView {
    private readonly node: Node;
    private readonly graphics: Graphics;
    private readonly opacity: UIOpacity;
    private amount = 0;
    private top = 0;

    constructor(parent: Node) {
        this.node = makeNode('Fog', parent);
        this.graphics = this.node.addComponent(Graphics);
        this.opacity = this.node.addComponent(UIOpacity);
        this.node.active = false;
    }

    layout(vp: Viewport): void {
        this.top = vp.top;
        const g = this.graphics;
        const h = vp.height;
        g.clear();
        for (let i = 0; i < FOG_STEPS; i++) {
            const k = (i + 1) / FOG_STEPS;
            g.fillColor = new Color(FOG.r, FOG.g, FOG.b, Math.round(FOG.a * k * k * (3 - 2 * k)));
            // Whole pixels side by side: an overlap would show as a darker line.
            g.rect((i * FOG_EDGE) / FOG_STEPS, -h, FOG_EDGE / FOG_STEPS, h);
            g.fill();
        }
        g.fillColor = FOG;
        g.rect(FOG_EDGE, -h, vp.width, h);
        g.fill();
    }

    /** @param from where the darkness begins, game-space x */
    /** 0..1: how dark it is. */
    get strength(): number {
        return this.amount;
    }

    render(on: boolean, from: number, dt: number): void {
        this.amount = Math.min(1, Math.max(0, this.amount + (on ? dt : -dt) * FOG_RATE));
        this.node.active = this.amount > 0;
        if (!this.node.active) return;
        this.opacity.opacity = Math.round(255 * this.amount);
        place(this.node, Math.round(from - FOG_EDGE / 2), this.top);
    }
}

/** Fireflies and pollen floating between the trees; they shine more as the day goes dark. */
class Motes {
    private readonly motes: { sprite: Sprite; x: number; y: number; phase: number; depth: number }[] = [];
    private readonly color = new Color(255, 250, 170, 255);
    private span = SCREEN_W;
    private top = 0;
    private time = 0;

    constructor(parent: Node) {
        const root = makeNode('Motes', parent);
        for (let i = 0; i < MOTES; i++) {
            const depth = 0.35 + 0.65 * Math.abs(Math.sin(i * 3.7));
            const sprite = makeSprite('Mote', root, fxFrames().glow, 0, 0, 0.5, 0.5);
            sprite.node.setScale((10 + 16 * depth) / 64, (10 + 16 * depth) / 64, 1);
            this.motes.push({ sprite, x: Math.abs(Math.sin(i * 12.9)), y: Math.abs(Math.sin(i * 7.3)), phase: i * 2.1, depth });
        }
    }

    layout(vp: Viewport): void {
        this.span = vp.width + 80;
        this.top = vp.top;
    }

    step(dt: number, worldSpeed: number, night: number): void {
        this.time += dt;
        const height = GROUND_Y - 60 - this.top;
        for (const m of this.motes) {
            m.x = (((m.x - (worldSpeed * 0.3 * m.depth + 14) * dt / this.span) % 1) + 1) % 1;
            const twinkle = Math.max(0, Math.sin(this.time * (1.1 + m.depth) + m.phase));
            this.color.a = Math.round(Math.min(1, 0.1 + 1.1 * night) * 200 * twinkle * m.depth);
            m.sprite.color = this.color;
            place(
                m.sprite.node,
                m.x * this.span - 40 + 18 * Math.sin(this.time * 0.9 + m.phase),
                this.top + m.y * height + 22 * Math.sin(this.time * 0.6 + m.phase * 1.7),
            );
        }
    }
}

/** Sprites that follow entities (a shadow, a halo): one per entity id, pooled. */
class Followers {
    private readonly live = new Map<number, Sprite>();
    private readonly pool: Sprite[] = [];

    constructor(private readonly parent: Node, private readonly frame: SpriteFrame) {}

    get(id: number): Sprite {
        let sprite = this.live.get(id);
        if (!sprite) {
            sprite = this.pool.pop() ?? makeSprite('Follower', this.parent, this.frame, 0, 0, 0.5, 0.5);
            sprite.node.active = true;
            this.live.set(id, sprite);
        }
        return sprite;
    }

    /** Puts away the sprites of the entities that were not asked for this frame. */
    sweep(seen: Set<number>): void {
        for (const [id, sprite] of this.live) {
            if (seen.has(id)) continue;
            sprite.node.active = false;
            this.pool.push(sprite);
            this.live.delete(id);
        }
    }
}

const MOTES = 10;
const WHITE = new Color(255, 255, 255, 255);
const DUST = new Color(236, 222, 190, 255);
const LEAF = new Color(140, 220, 110, 255);
const GOLD = new Color(255, 226, 110, 255);
const GEM = new Color(170, 235, 255, 255);
const HURT = new Color(255, 150, 110, 255);
const CURSE = new Color(170, 60, 230, 255);
/** The light around each power-up, and around the otter while it has it. */
const POWER_COLORS: Record<string, Color> = {
    star: new Color(255, 214, 90, 255),
    magnet: new Color(120, 190, 255, 255),
    double: new Color(120, 190, 255, 255),
    heart: new Color(255, 130, 140, 255),
};
/** Blinks a second while the otter cannot be hurt, and while a power-up is running out. */
const BLINK_RATE = 9;

/** The star's lightning: bolts crawl over the otter and are drawn anew this many times a second. */
const BOLT = {
    rate: 16,
    count: 3,
    /** Half-size of the oval they run on, px, and how far a joint strays from it. */
    rx: 90,
    ry: 52,
    jitter: 13,
    /** A bolt spans this much of the oval, radians, in this many pieces. */
    arc: [0.7, 1.5],
    pieces: 7,
    glow: new Color(255, 214, 92, 90),
    core: new Color(255, 250, 222, 235),
};

/** Lightning around the otter while the star lasts. */
class Bolts {
    readonly node: Node;
    private readonly graphics: Graphics;
    private tick = -1;

    constructor(parent: Node) {
        this.node = makeNode('Bolts', parent);
        this.graphics = this.node.addComponent(Graphics);
        this.graphics.lineJoin = Graphics.LineJoin.ROUND;
        this.graphics.lineCap = Graphics.LineCap.ROUND;
        this.node.active = false;
    }

    /** @param left seconds of star left: the clock the bolts are redrawn on */
    sync(left: number, faint: boolean): void {
        const tick = Math.floor(left * BOLT.rate);
        if (tick === this.tick) return;
        this.tick = tick;
        const g = this.graphics;
        g.clear();
        const count = faint ? 1 : BOLT.count;
        const paths: number[][] = [];
        for (let b = 0; b < count; b++) {
            const from = Math.random() * Math.PI * 2;
            const arc = BOLT.arc[0] + Math.random() * (BOLT.arc[1] - BOLT.arc[0]);
            const path: number[] = [];
            for (let i = 0; i <= BOLT.pieces; i++) {
                const a = from + (arc * i) / BOLT.pieces;
                // The ends stay on the oval; the joints between them stray.
                const stray = i === 0 || i === BOLT.pieces ? 0 : (Math.random() * 2 - 1) * BOLT.jitter;
                path.push(Math.cos(a) * (BOLT.rx + stray), Math.sin(a) * (BOLT.ry + stray));
            }
            // Now and then a short branch leaves the bolt outwards.
            if (Math.random() < 0.5) {
                const k = 2 * (1 + Math.floor(Math.random() * (BOLT.pieces - 1)));
                const x = path[k];
                const y = path[k + 1];
                paths.push([x, y, x * 1.14 + (Math.random() * 2 - 1) * 10, y * 1.14 + (Math.random() * 2 - 1) * 10, x * 1.3, y * 1.3]);
            }
            paths.push(path);
        }
        // A soft wide stroke under a thin bright one.
        for (const [width, color] of [[11, BOLT.glow], [4.5, BOLT.core]] as [number, Color][]) {
            g.lineWidth = width;
            g.strokeColor = color;
            for (const path of paths) {
                g.moveTo(path[0], path[1]);
                for (let i = 2; i < path.length; i += 2) g.lineTo(path[i], path[i + 1]);
            }
            g.stroke();
        }
    }
}
const SHADOW = new Color(0, 0, 0, 255);
const DIVE_TRAIL = new Color(190, 230, 255, 255);
const RUSH_TRAIL = new Color(255, 200, 130, 255);
/** Where shadows lie, and the height at which a shadow has shrunk to its smallest. */
const SHADOW_Y = GROUND_Y - 3;
const SHADOW_FADE_HEIGHT = 320;
/** Afterimages of the otter: how many, how often, how long they last. */
const TRAIL_COUNT = 8;
const TRAIL_EVERY = 0.03;
const TRAIL_LIFE = 0.24;
/** Camera: the shake dies out in about half a second, the zoom punch faster. */
const SHAKE_DECAY = 1.9;
const SHAKE_PX = 18;
const PUNCH_DECAY = 9;
/** How fast the otter's tilt follows what it is doing, per second. */
const TILT_RATE = 16;
/** Tells of the tricky entities. */
const GHOST = new Color(255, 255, 255, 120);
const HOPPER = new Color(150, 215, 255, 255);
const DIVER = new Color(255, 120, 110, 255);
const DASHER = new Color(255, 140, 60, 255);
const STALLER = new Color(130, 235, 130, 255);
const CURSED = new Color(95, 55, 120, 255);
const BOOMERANG = new Color(150, 255, 150, 255);
const SQUASHED = new Color(255, 255, 255, 215);
const FOG = new Color(10, 12, 28, 246);
const FOG_EDGE = 224;
const FOG_STEPS = 28;
/** Per second: the fog comes and goes in half a second, the world turns over in less. */
const FOG_RATE = 2;
const FLIP_RATE = 5.5;
/** The nod that announces a turn: how many dips, and how far the last one squeezes the stage. */
const NOD_COUNT = 3;
const NOD_DEPTH = 0.1;
/** A squashed bee drops to the ground at this acceleration, px/s2. */
const DROP_GRAVITY = 3200;
/** Where the otter's nose is in its frame. */
const OTTER_NOSE = 183;
/** Background colour per level, cycling: day, late afternoon, dusk, night, dawn. */
const LEVEL_TINTS = [
    WHITE,
    new Color(250, 236, 220, 255),
    new Color(232, 208, 222, 255),
    new Color(158, 166, 212, 255),
    new Color(222, 216, 238, 255),
];
const RUSH_TINT = new Color(255, 226, 210, 255);
const BONUS_TINT = new Color(255, 248, 224, 255);
/** The background is drawn a little dimmer than what is played with, so that stands out. */
const BACKDROP = 0.9;
/** How fast the tint moves to its target, per second. */
const TINT_RATE = 1.6;
/** Crash: degrees per second of tumble, and pixels per second thrown back. */
const TUMBLE_SPEED = 600;
const THROW_SPEED = 160;
/** Middle of the otter's body, from the feet anchor (x right, y up), the tumble's pivot. */
const BODY_CENTER = { x: 21, y: 32 };

/**
 * Draws a World: background, obstacles, pickups and the otter. Sprites for entities are
 * pooled and matched to entities by id every frame.
 */
export class WorldView {
    /** Shaken on impacts. */
    readonly node: Node;
    /** Inside it: mirrored or turned upside down by the world modifiers. */
    private readonly stage: Node;
    private readonly fog: FogView;
    private readonly motes: Motes;
    private readonly shadows: Followers;
    private readonly glows: Followers;
    private readonly otterShadow: Sprite;
    /** The light of a power-up around the otter. */
    private readonly aura: Sprite;
    private readonly auraColor = new Color();
    private readonly bolts: Bolts;
    private readonly otterColor = new Color(255, 255, 255, 255);
    private readonly lantern: Sprite;
    private readonly trail: { sprite: Sprite; age: number; x: number }[] = [];
    private readonly trailColor = new Color();
    private trailTimer = 0;
    private trailNext = 0;
    /** Dust and sparks in the world; speed lines over everything. */
    private readonly particles: Particles;
    private readonly haloColor = new Color();
    private readonly shadowColor = SHADOW.clone();
    /** Camera shake (0..1, squared when applied), zoom punch and a clock for the shake's wobble. */
    private trauma = 0;
    private zoom = 0;
    private clock = 0;
    private tilt = 0;
    private dustRun = 0;
    private lineTimer = 0;
    private viewWidth = SCREEN_W;
    private viewTop = 0;
    private world: World | null = null;
    private readonly background: BackgroundView;
    private readonly entityLayer: Node;
    private readonly player: Sprite;
    private readonly frames = new Map<EntityDef, SpriteFrame[]>();
    private readonly live = new Map<number, Sprite>();
    private readonly pool: Sprite[] = [];
    private readonly playerFrames: { idle: SpriteFrame[]; run: SpriteFrame[]; jump: SpriteFrame; fall: SpriteFrame };
    private readonly tint = new Color(255, 255, 255, 255);
    /** The tint's channels as floats, so slow fades do not stall on rounding. */
    private readonly channels = [255, 255, 255];
    /** Squash (< 0) and stretch (> 0) of the otter; springs back to 0. */
    private squash = 0;
    /** Crash tumble: degrees turned and pixels thrown back so far. */
    private tumble = 0;
    private thrown = 0;
    /** Scale of the stage on each axis: 1, or -1 once mirrored / upside down. */
    private flipX = 1;
    private flipY = 1;
    private mirrored = false;
    private flipped = false;
    /** The nod before a turn: its axis, its length and what is left of it, seconds. */
    private nodAxis: 'x' | 'y' = 'y';
    private nodTime = 0;
    private nodLeft = 0;
    /** Middle of the visible area, which the stage turns around. */
    private centerX = SCREEN_W / 2;
    private centerY = SCREEN_H / 2;

    /** @param lens the camera lens the world is seen through, if there is one */
    constructor(parent: Node, assets: Assets, private readonly lens: Lens | null = null) {
        this.node = makeNode('World', parent);
        // Everything made under it from here on is on the lens camera's layer.
        if (lens) this.node.layer = WORLD_LAYER;
        this.stage = makeNode('Stage', this.node);
        this.background = new BackgroundView(this.stage, assets);
        const fx = fxFrames();
        this.motes = new Motes(this.stage);
        const shadowLayer = makeNode('Shadows', this.stage);
        this.shadows = new Followers(shadowLayer, fx.puff);
        this.otterShadow = makeSprite('OtterShadow', shadowLayer, fx.puff, 0, 0, 0.5, 0.5);
        const glowLayer = makeNode('Glows', this.stage);
        this.glows = new Followers(glowLayer, fx.glow);
        this.lantern = makeSprite('Lantern', glowLayer, fx.glow, 0, 0, 0.5, 0.5);
        this.entityLayer = makeNode('Entities', this.stage);
        const trailLayer = makeNode('Trail', this.stage);

        for (const def of ALL_ENTITY_DEFS) {
            this.frames.set(def, assets.row(def.texture, def.frames, def.frameW, def.frameH, def.frameStride));
        }
        const P = PLAYER;
        this.playerFrames = {
            idle: assets.row(TEX.player.idle, P.idleFrames, P.idleFrameW, P.frameH),
            run: assets.row(TEX.player.run, P.runFrames, P.frameW, P.frameH),
            jump: assets.frame(TEX.player.jump, 0, 0, P.frameW, P.frameH),
            fall: assets.frame(TEX.player.land, 0, 0, P.frameW, P.frameH),
        };
        // Anchored at the feet, so squash, stretch and tilt pivot on the ground.
        for (let i = 0; i < TRAIL_COUNT; i++) {
            const sprite = makeSprite('Afterimage', trailLayer, this.playerFrames.jump, 0, 0, 0.5, 0);
            sprite.node.active = false;
            this.trail.push({ sprite, age: TRAIL_LIFE, x: 0 });
        }
        this.aura = makeSprite('Aura', this.stage, fx.glow, 0, 0, 0.5, 0.5);
        this.aura.node.active = false;
        this.player = makeSprite('Otter', this.stage, this.playerFrames.idle[0], 0, 0, 0.5, 0);
        this.bolts = new Bolts(this.stage);
        this.particles = new Particles(this.stage);
        this.fog = new FogView(this.stage);
    }

    layout(vp: Viewport): void {
        this.background.layout(vp);
        this.fog.layout(vp);
        this.motes.layout(vp);
        this.centerX = vp.centerX;
        this.centerY = vp.centerY;
        this.viewWidth = vp.width;
        this.viewTop = vp.top;
        this.placeStage();
    }

    /** Where a point of the world is drawn (game space), now that it may be mirrored or upside down. */
    toScreen(x: number, y: number): { x: number; y: number } {
        return { x: this.mirrored ? 2 * this.centerX - x : x, y: this.flipped ? 2 * this.centerY - y : y };
    }

    /**
     * @param scrollSpeed how fast the ground moves this frame (0 while paused and on the home screen)
     */
    render(world: World, dt: number, scrollSpeed: number): void {
        this.world = world;
        this.background.step(dt, scrollSpeed);
        this.updateTint(world, dt);
        // 0 by day .. 1 at night, from how dark the sky tint is.
        const night = Math.min(1, Math.max(0, (255 - (this.channels[0] + this.channels[1]) / 2) / 90));
        this.motes.step(dt, scrollSpeed, night);
        this.syncEntities(world);
        this.syncPlayer(world, dt);
        this.updateTrail(world, dt, scrollSpeed);
        this.emitSpeedLines(world, dt);
        this.particles.step(dt, scrollSpeed);
        this.updateMods(world, dt);
        this.updateCamera(world, dt);
    }

    /** The otter stretches as it takes off, in a puff of dust... */
    onJump(air = false): void {
        this.squash = 0.16;
        const p = this.world?.player;
        if (!p) return;
        // Off the ground: dust. In the air: a puff of nothing to push against.
        if (air) burst.ring(this.particles, p.x + 105, p.y + PLAYER.frameH - 8, 90, DUST, 0.28);
        else burst.dust(this.particles, p.x + 105, GROUND_Y - 4, 5, 90, DUST);
    }

    /** ...and squashes as it lands, harder after a dive. */
    onLand(dive: boolean): void {
        this.squash = dive ? -0.3 : -0.16;
        const p = this.world?.player;
        if (p) burst.dust(this.particles, p.x + 115, GROUND_Y - 4, dive ? 12 : 6, dive ? 260 : 130, DUST);
        if (dive) {
            if (p) this.lens?.ripple(...this.lensPoint(p.x + 115, GROUND_Y - 8), 0.022);
            this.shake(0.4);
        }
    }

    /** Sparkles where something was picked up. */
    onPickup(e: Entity): void {
        const gem = e.def.kind === 'gem';
        const color = gem ? GEM : GOLD;
        const x = e.x + e.def.frameW / 2;
        const y = e.y + e.def.frameH / 2;
        // The thing itself lifts off and fades: taken, not blown up.
        const frame = this.frames.get(e.def)?.[entityFrame(e)];
        if (frame) this.particles.emit({ frame, x, y, vy: -190, drag: 3, life: 0.26, size: e.def.frameW, endSize: e.def.frameW * 1.25, color: WHITE, alpha: 0.9, scroll: 0.6 });
        burst.stars(this.particles, x, y, gem ? 5 : 3, gem ? 200 : 150, color, gem ? 20 : 15);
    }

    /** A power-up was taken: its light bursts, and the lens swells for a moment. */
    onPower(e: Entity): void {
        const color = POWER_COLORS[e.def.id];
        const x = e.x + e.def.frameW / 2;
        const y = e.y + e.def.frameH / 2;
        burst.stars(this.particles, x, y, 7, 300, color, 24);
        burst.ring(this.particles, x, y, 220, color, 0.4);
        this.lens?.kick(0.05);
    }

    /** A hit that cost a life: felt, but not the end. */
    onHurt(): void {
        const p = this.world?.player;
        if (!p) return;
        burst.stars(this.particles, p.x + 150, p.y + 120, 10, 400, HURT, 28);
        burst.ring(this.particles, p.x + 150, p.y + 120, 220, WHITE, 0.3);
        this.shake(0.6);
        this.lens?.kick(-0.12);
        this.lens?.jolt(0.004);
    }

    /** Under a star the otter ran something over. */
    onSmash(e: Entity): void {
        const x = e.x + e.def.frameW / 2;
        burst.stars(this.particles, x, e.y + e.def.frameH / 2, 8, 380, POWER_COLORS.star, 26);
        burst.dust(this.particles, x, e.def.kind === 'air' ? e.y + 20 : GROUND_Y - 4, 6, 200, DUST);
        this.shake(0.2);
    }

    /** Something got squashed: a shock wave, stars, and the camera feels it. */
    onStomp(e: Entity): void {
        const x = e.x + e.def.frameW / 2;
        burst.ring(this.particles, x, e.y + 10, 240, WHITE);
        burst.stars(this.particles, x, e.y + 10, 10, 420, GOLD, 30);
        burst.dust(this.particles, x, e.def.kind === 'air' ? e.y + 20 : GROUND_Y - 4, 8, 220, DUST);
        this.squash = 0.2;
        this.shake(0.3);
        this.punch(0.03);
        this.lens?.ripple(...this.lensPoint(x, e.y + 10), 0.035);
        this.lens?.kick(0.1);
    }

    /** The crash: everything at once. */
    onCrash(by: Entity): void {
        const p = this.world?.player;
        const x = p ? p.x + 150 : by.x;
        const y = p ? p.y + 120 : by.y;
        burst.stars(this.particles, x, y, 16, 520, HURT, 34);
        burst.stars(this.particles, x, y, 8, 300, WHITE, 22);
        burst.ring(this.particles, x, y, 320, WHITE, 0.4);
        this.shake(1);
        this.punch(0.05);
        // The lens takes the blow: a pinch, a shock wave and a burst of colour fringes.
        this.lens?.ripple(...this.lensPoint(x, y), 0.06);
        this.lens?.kick(-0.24);
        this.lens?.jolt(0.008);
    }

    /** A new level: the lens swells for a moment. */
    onLevelUp(): void {
        this.punch(0.02);
        this.lens?.kick(0.12);
    }

    /** The world changes its rules: the picture twists and unwinds. */
    /** The picture turns in `time` seconds: until then the stage nods the way it will go. */
    onModSoon(mod: Mod, time: number): void {
        this.nodAxis = mod === 'mirror' ? 'x' : 'y';
        this.nodTime = this.nodLeft = time;
    }

    onModChange(): void {
        this.lens?.twist(0.5);
        this.lens?.kick(0.22);
        this.lens?.jolt(0.006);
    }

    /** A point of the world as the lens sees it (the stage may be mirrored or upside down). */
    private lensPoint(x: number, y: number): [number, number] {
        const at = this.toScreen(x, y);
        return [at.x, at.y];
    }

    /** A trick was played: a little something where it happened. */
    onGag(kind: Gag, e: Entity): void {
        const x = e.x + e.def.frameW / 2;
        const base = e.baseY + e.def.frameH;
        switch (kind) {
            case 'hop': burst.dust(this.particles, x, base, 7, 160, DUST); break;
            case 'pop':
                burst.dust(this.particles, x, base, 8, 170, LEAF);
                burst.stars(this.particles, x, base - 30, 5, 240, LEAF, 20);
                break;
            case 'dash':
            case 'flee': burst.dust(this.particles, x + 20, base, 8, 200, DUST); break;
            case 'stall': burst.dust(this.particles, x - 20, base, 6, 120, DUST); break;
            case 'dive':
            case 'back': burst.ring(this.particles, x, e.y + e.def.frameH / 2, 150, HURT, 0.3); break;
            case 'fake': burst.pop(this.particles, x, e.y + e.def.frameH / 2, 160, WHITE, 0.4); break;
            default: break;
        }
    }

    /** Shakes the world: 1 for a crash, less for a hard landing. The shake swells and dies out smoothly. */
    shake(strength = 1): void {
        this.trauma = Math.min(1, Math.max(this.trauma, 0.3 + 0.7 * strength));
    }

    /** A quick zoom in and back: `amount` is the extra scale at its peak. */
    punch(amount: number): void {
        this.zoom = Math.max(this.zoom, amount);
    }

    private updateCamera(world: World, dt: number): void {
        this.clock += dt;
        this.trauma = Math.max(0, this.trauma - SHAKE_DECAY * dt);
        this.zoom *= Math.exp(-PUNCH_DECAY * dt);
        const power = this.trauma * this.trauma * SHAKE_PX;
        const wobble = (t: number): number => (Math.sin(t) + 0.5 * Math.sin(t * 2.3 + 1.7)) / 1.5;
        // Zoomed in a touch while it shakes, so the shake never shows the edge of the world.
        const s = 1 + this.zoom + (power / SHAKE_PX) * 0.035;
        this.node.setScale(s, s, 1);
        this.node.setPosition(
            this.centerX * (1 - s) + power * wobble(this.clock * 34),
            -this.centerY * (1 - s) + power * 0.7 * wobble(this.clock * 41 + 5),
            0,
        );

        const p = world.player;
        this.lens?.update(dt, {
            speed: Math.min(1, Math.max(0, (world.speed - SPEED.start) / (SPEED.max - SPEED.start))),
            rush: world.running && world.scoreScale > 1,
            moon: world.mods.moon,
            dive: p.state === PlayerState.Dive,
            crashed: world.phase === Phase.Crashing || world.phase === Phase.Over,
        });
    }

    /** Afterimages behind the otter while it dives, bounces or rushes. */
    private updateTrail(world: World, dt: number, scrollSpeed: number): void {
        const p = world.player;
        const rushing = world.scoreScale > 1 && world.running;
        const fast = p.state === PlayerState.Dive || (p.airborne && Math.abs(p.vy) > PHYSICS.jumpVelocity * world.tempo * 0.95);
        this.trailTimer -= dt;
        if ((fast || rushing) && this.trailTimer <= 0 && dt > 0) {
            this.trailTimer = TRAIL_EVERY;
            const t = this.trail[this.trailNext];
            this.trailNext = (this.trailNext + 1) % TRAIL_COUNT;
            const from = this.player.node;
            setFrame(t.sprite, this.player.spriteFrame!);
            t.sprite.node.setScale(from.scale);
            t.sprite.node.angle = from.angle;
            t.sprite.node.setPosition(from.position);
            t.sprite.node.active = true;
            t.age = 0;
            t.x = from.position.x;
        }
        const color = fast ? DIVE_TRAIL : RUSH_TRAIL;
        for (const t of this.trail) {
            if (!t.sprite.node.active) continue;
            t.age += dt;
            if (t.age >= TRAIL_LIFE) {
                t.sprite.node.active = false;
                continue;
            }
            // Left behind by the world going by.
            t.x -= scrollSpeed * 0.35 * dt;
            const pos = t.sprite.node.position;
            t.sprite.node.setPosition(t.x, pos.y, 0);
            this.trailColor.set(color.r, color.g, color.b, Math.round(70 * (1 - t.age / TRAIL_LIFE)));
            t.sprite.color = this.trailColor;
        }
    }

    /** Streaks of air flying past during a rush. */
    private emitSpeedLines(world: World, dt: number): void {
        if (!world.running || world.scoreScale <= 1) return;
        this.lineTimer -= dt;
        while (this.lineTimer <= 0) {
            this.lineTimer += 0.08;
            const thickness = 2.5 + Math.random() * 3;
            const length = 180 + Math.random() * 260;
            const speed = world.speed * (1.5 + Math.random());
            this.particles.emit({
                frame: fxFrames().streak, x: this.viewWidth + length / 2, y: this.viewTop + 30 + Math.random() * (GROUND_Y - 70 - this.viewTop),
                vx: -speed, life: (this.viewWidth + length) / speed, size: thickness * 16, stretch: length / (thickness * 16),
                color: WHITE, alpha: 0.07 + Math.random() * 0.1,
            });
        }
    }

    /** Turns the stage over like a card when the world is mirrored or flipped, and moves the fog. */
    private updateMods(world: World, dt: number): void {
        this.mirrored = world.mods.mirror;
        this.flipped = world.mods.flip;
        const step = FLIP_RATE * dt;
        const toX = this.mirrored ? -1 : 1;
        const toY = this.flipped ? -1 : 1;
        const nodding = this.nodLeft > 0;
        this.nodLeft = Math.max(0, this.nodLeft - dt);
        if (this.flipX !== toX || this.flipY !== toY || nodding) {
            this.flipX += Math.max(-step, Math.min(step, toX - this.flipX));
            this.flipY += Math.max(-step, Math.min(step, toY - this.flipY));
            this.placeStage();
        }
        // The otter always sees a good second ahead, however fast the world goes.
        const sight = Math.max(MODS.fogMinPx, world.speed * MODS.fogSeconds);
        this.fog.render(world.mods.fog, world.player.x + OTTER_NOSE + sight, dt);
    }

    private placeStage(): void {
        // Before a turn the stage dips towards it, a little more each time, and comes back.
        let nod = 1;
        if (this.nodLeft > 0) {
            const k = 1 - this.nodLeft / this.nodTime;
            nod = 1 - NOD_DEPTH * (0.4 + 0.6 * k) * Math.sin(Math.PI * NOD_COUNT * k) ** 2;
        }
        const sx = this.flipX * (this.nodAxis === 'x' ? nod : 1);
        const sy = this.flipY * (this.nodAxis === 'y' ? nod : 1);
        this.stage.setScale(sx, sy, 1);
        this.stage.setPosition(this.centerX * (1 - sx), -this.centerY * (1 - sy), 0);
    }

    private updateTint(world: World, dt: number): void {
        let target = LEVEL_TINTS[(world.level - 1) % LEVEL_TINTS.length];
        if (world.scoreScale > 1) target = RUSH_TINT;
        else if (world.speedScale < 1) target = BONUS_TINT;
        const k = Math.min(1, TINT_RATE * dt);
        const c = this.tint;
        this.channels[0] += (target.r - this.channels[0]) * k;
        this.channels[1] += (target.g - this.channels[1]) * k;
        this.channels[2] += (target.b - this.channels[2]) * k;
        c.set(Math.round(this.channels[0] * BACKDROP), Math.round(this.channels[1] * BACKDROP), Math.round(this.channels[2] * BACKDROP), 255);
        this.background.setTint(c);
    }
    private syncEntities(world: World): void {
        const seen = new Set<number>();
        const draw = (e: Entity): void => {
            seen.add(e.id);
            let sprite = this.live.get(e.id);
            if (!sprite) {
                sprite = this.pool.pop() ?? makeSprite('Entity', this.entityLayer, this.frames.get(e.def)![0]);
                sprite.node.active = true;
                this.live.set(e.id, sprite);
            }
            setFrame(sprite, this.frames.get(e.def)![entityFrame(e)]);
            this.pose(sprite, e);
            this.adorn(e, world);
        };
        world.obstacles.forEach(draw);
        world.pickups.forEach(draw);
        this.shadows.sweep(seen);
        this.glows.sweep(seen);

        for (const [id, sprite] of this.live) {
            if (seen.has(id)) continue;
            sprite.node.active = false;
            this.pool.push(sprite);
            this.live.delete(id);
        }
    }

    /** A gentle float for the things that hang in the air: coins, gems, honest bees. */
    private bob(e: Entity): number {
        if (e.squashed) return 0;
        if (e.def.kind === 'power') return 7 * Math.sin(e.animTime * 4 + e.id);
        if (e.def.kind === 'coin' || e.def.kind === 'gem') return e.trick === 'runner' ? 0 : 4 * Math.sin(e.animTime * 3.4 + e.id * 0.8);
        return e.def.kind === 'air' && !e.trick ? 3 * Math.sin(e.animTime * 7 + e.id) : 0;
    }

    /** What goes with an entity: a halo around a coin or a gem, a shadow under an obstacle. */
    private adorn(e: Entity, world: World): void {
        const { frameW, frameH } = e.def;
        const cx = e.x + frameW / 2;
        if (e.def.kind === 'power') {
            const pulse = 0.5 + 0.5 * Math.sin(e.animTime * 6);
            const glow = this.glows.get(e.id);
            const color = POWER_COLORS[e.def.id];
            this.haloColor.set(color.r, color.g, color.b, Math.round(80 + 40 * pulse));
            glow.color = this.haloColor;
            glow.node.setScale((150 + 24 * pulse) / 64, (150 + 24 * pulse) / 64, 1);
            place(glow.node, cx, e.y + frameH / 2 - this.bob(e));
            return;
        }
        if (e.def.kind === 'coin' || e.def.kind === 'gem') {
            const cursed = e.trick === 'cursed';
            const pulse = 0.5 + 0.5 * Math.sin(e.animTime * 5 + e.id);
            const glow = this.glows.get(e.id);
            const size = (cursed ? 140 : e.def.kind === 'gem' ? 115 : 100) + 14 * pulse;
            const color = cursed ? CURSE : e.def.kind === 'gem' ? GEM : GOLD;
            this.haloColor.set(color.r, color.g, color.b, Math.round((cursed ? 140 : 42) + 22 * pulse));
            glow.color = this.haloColor;
            glow.node.setScale(size / 64, size / 64, 1);
            place(glow.node, cx, e.y + frameH / 2 - this.bob(e));
            return;
        }
        if (e.trick === 'ghost') return;
        // The higher it flies, the smaller and fainter its shadow.
        const height = Math.max(0, OBSTACLE_BOTTOM_Y - (e.y + frameH));
        const k = Math.max(0.35, 1 - height / SHADOW_FADE_HEIGHT);
        const shadow = this.shadows.get(e.id);
        this.shadowColor.a = Math.round(95 * k);
        shadow.color = this.shadowColor;
        shadow.node.setScale((frameW * (e.squashed ? 1.3 : 1.05) * k) / 48, 16 / 48, 1);
        place(shadow.node, cx, SHADOW_Y);
        // A charging mushroom leaves streaks of air behind it.
        if (e.trick === 'dasher' && e.stage === 1 && !e.squashed && world.running && Math.random() < 0.5) {
            this.particles.emit({
                frame: fxFrames().streak, x: e.x + frameW + 70, y: e.y + frameH * (0.2 + 0.7 * Math.random()), vx: 260, life: 0.22,
                size: 64, stretch: 2.2, color: WHITE, alpha: 0.5, scroll: 1,
            });
        }
    }

    /**
     * Places an entity and gives the tricky ones their tell: a mirage flickers, a hopper
     * is blue and cannot stand still, a diver has red eyes and wings, is bigger and shakes
     * with anger, a runaway gem skips along, a dasher is orange and revs, a staller is green
     * and nods off, a sprout is a flat tuft until it pops, a cursed coin is dark and
     * jitters, a boomerang bee is green.
     */
    private pose(sprite: Sprite, e: Entity): void {
        let color = WHITE;
        let sx = 1;
        let sy = 1;
        let angle = 0;
        let lift = 0;
        let shift = 0;
        switch (e.squashed ? 'squashed' : e.trick) {
            case 'squashed':
                // Flat as a pancake; a bee also drops out of the sky.
                color = SQUASHED;
                sx = 1.35;
                sy = 0.22;
                if (e.def.kind === 'air') {
                    lift = -Math.min(OBSTACLE_BOTTOM_Y - (e.y + e.def.frameH), 0.5 * DROP_GRAVITY * e.progress * e.progress);
                }
                break;
            case 'dasher':
                color = DASHER;
                if (e.stage === 1) {
                    // Flat out.
                    sx = 1.28;
                    sy = 0.82;
                } else {
                    // Revving.
                    sx = 1.08;
                    sy = 0.94;
                    shift = 3 * Math.sin(e.animTime * 50);
                }
                break;
            case 'staller':
                color = STALLER;
                if (e.stage === 1) {
                    // Dug in.
                    sx = 1.14;
                    sy = 0.82;
                } else {
                    // Nodding off.
                    const sway = Math.sin(e.animTime * 3);
                    sx = 1 + 0.06 * sway;
                    sy = 1 - 0.06 * sway;
                    shift = 5 * sway;
                }
                break;
            case 'sprout': {
                // A tuft in the grass, then it springs up.
                const spring = e.stage === 0 ? 1 : Math.exp(-12 * e.progress) * Math.cos(24 * e.progress);
                sx = 1 - 0.3 * spring;
                sy = 1 - 0.8 * spring + (e.stage === 0 ? 0.03 * Math.sin(e.animTime * 12) : 0);
                break;
            }
            case 'cursed':
                color = CURSED;
                sx = sy = 1.08 + 0.12 * Math.sin(e.animTime * 14);
                shift = 2.5 * Math.sin(e.animTime * 47);
                break;
            case 'boomerang':
                color = BOOMERANG;
                lift = 4 * Math.sin(e.animTime * 9);
                // Turns round behind the otter, and comes back facing the other way.
                if (e.stage === 1) sx = Math.cos(Math.PI * Math.min(1, e.progress / TRICKS.boomerangWait));
                else if (e.stage === 2) sx = -1;
                break;
            case 'ghost':
                GHOST.a = 105 + 55 * Math.sin(e.animTime * 17);
                color = GHOST;
                break;
            case 'hopper':
                color = HOPPER;
                if (e.stage === 1) {
                    // Stretched in the air.
                    sx = 0.88;
                    sy = 1.16;
                } else {
                    // Impatient: bounces on the spot.
                    const bounce = Math.abs(Math.sin(e.animTime * 9));
                    sx = 1.1 - 0.16 * bounce;
                    sy = 0.86 + 0.2 * bounce;
                    lift = 10 * bounce;
                }
                break;
            case 'diver':
                color = DIVER;
                sx = sy = 1.15;
                lift = 3 * Math.sin(e.animTime * 42);
                // Nose down while it drops.
                angle = 28 * Math.sin(Math.PI * e.progress);
                break;
            case 'runner':
                if (e.stage === 1) lift = 26 * Math.abs(Math.sin(e.animTime * 15));
                else sx = sy = 1 + 0.1 * Math.sin(e.animTime * 10);
                break;
        }
        sprite.color = color;
        const node = sprite.node;
        node.setScale(sx, sy, 1);
        node.angle = angle;
        // Anchored at the top-left corner: scale around the middle of the feet instead.
        const { frameW, frameH } = e.def;
        // Not rounded to whole pixels: things glide at any speed instead of juddering.
        place(node, e.x + (frameW * (1 - sx)) / 2 + shift, e.y + frameH * (1 - sy) - lift - this.bob(e));
    }

    /** The otter blinks while it cannot be hurt; a star or a magnet shows as light around it,
     *  and the star as lightning too. */
    private syncPowers(world: World): void {
        const p = world.player;
        const blink = world.running && world.hurtTime > 0 && Math.floor(world.hurtTime * BLINK_RATE) % 2 === 0;
        this.otterColor.a = blink ? 90 : 255;
        this.player.color = this.otterColor;

        const power = world.powers.star > 0 ? 'star' : world.powers.magnet > 0 ? 'magnet' : null;
        const node = this.aura.node;
        node.active = world.running && power !== null;
        this.bolts.node.active = node.active && power === 'star';
        if (!node.active || !power) return;
        const left = world.powers[power];
        // It flickers when it is about to go out.
        const fading = left < POWERS.warning && Math.floor(left * BLINK_RATE) % 2 === 0;
        if (power === 'star') {
            this.bolts.sync(left, left < POWERS.warning);
            place(this.bolts.node, p.x + 112, p.y + 134);
        }
        const pulse = 0.5 + 0.5 * Math.sin(left * 9);
        const color = POWER_COLORS[power];
        this.auraColor.set(color.r, color.g, color.b, fading ? 30 : Math.round((power === 'star' ? 150 : 95) + 40 * pulse));
        this.aura.color = this.auraColor;
        const size = (power === 'star' ? 300 : 250) + 26 * pulse;
        node.setScale(size / 64, (size * 0.72) / 64, 1);
        place(node, p.x + 118, p.y + 122);
    }

    private syncPlayer(world: World, dt: number): void {
        const p = world.player;
        const f = this.playerFrames;
        const node = this.player.node;
        let angle = 0;
        if (p.state !== PlayerState.Crashed) this.tumble = this.thrown = 0;
        switch (p.state) {
            case PlayerState.Idle: setFrame(this.player, f.idle[p.idleFrame]); break;
            case PlayerState.Run:
                setFrame(this.player, f.run[p.runFrame]);
                // Leans into the run, more as the world speeds up.
                angle = -4 * Math.min(1, world.speed / SPEED.max);
                break;
            case PlayerState.Jump:
            case PlayerState.Fall:
                setFrame(this.player, p.state === PlayerState.Jump ? f.jump : f.fall);
                // Nose up while rising, down while falling.
                angle = Math.max(-14, Math.min(10, (-p.vy / (PHYSICS.jumpVelocity * world.tempo)) * 10));
                break;
            case PlayerState.Dive:
                setFrame(this.player, f.fall);
                angle = -20;
                break;
            case PlayerState.Crashed:
                // Thrown back, tumbling, on the frame of the hit; ends up on its back.
                if (!p.resting) {
                    this.tumble += TUMBLE_SPEED * dt;
                    this.thrown += THROW_SPEED * dt;
                } else {
                    const onBack = Math.ceil((this.tumble - 180) / 360) * 360 + 180;
                    this.tumble = Math.min(onBack, this.tumble + TUMBLE_SPEED * 1.5 * dt);
                }
                angle = this.tumble;
                break;
        }

        // The tilt eases towards its pose instead of snapping; the tumble is its own motion.
        if (p.state === PlayerState.Crashed || p.state === PlayerState.Idle) this.tilt = angle;
        else this.tilt += (angle - this.tilt) * Math.min(1, TILT_RATE * dt);
        angle = this.tilt;

        // Spring back to the normal shape.
        this.squash *= Math.exp(-14 * dt);
        if (p.state === PlayerState.Idle || p.state === PlayerState.Crashed) this.squash = 0;
        node.setScale(1 - this.squash * 0.7, 1 + this.squash, 1);
        node.angle = angle;

        this.syncPowers(world);

        // Shadow on the ground, shrinking as the otter rises; dust from its feet as it runs.
        const height = Math.max(0, GROUND_Y - (p.y + PLAYER.frameH));
        const k = Math.max(0.4, 1 - height / SHADOW_FADE_HEIGHT);
        this.shadowColor.a = Math.round(105 * k);
        this.otterShadow.color = this.shadowColor;
        this.otterShadow.node.setScale((125 * k) / 48, 18 / 48, 1);
        place(this.otterShadow.node, p.x + 122 - this.thrown, SHADOW_Y);
        if (p.state === PlayerState.Run && world.running) {
            this.dustRun += world.speed * dt;
            if (this.dustRun > 95) {
                this.dustRun = 0;
                burst.dust(this.particles, p.x + 80, GROUND_Y - 3, 1, 40, DUST);
            }
        }
        // In the dark the otter carries its own light.
        const light = this.fog.strength;
        this.lantern.node.active = light > 0;
        if (light > 0) {
            this.haloColor.set(255, 236, 170, Math.round(70 * light));
            this.lantern.color = this.haloColor;
            this.lantern.node.setScale(620 / 64, 620 / 64, 1);
            place(this.lantern.node, p.x + 125, p.y + 115);
        }

        // The node is anchored at the feet; the tumble turns around the body instead.
        const rad = (angle * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const pivotX = BODY_CENTER.x * (1 - cos) + BODY_CENTER.y * sin;
        const pivotY = BODY_CENTER.y * (cos - 1) + BODY_CENTER.x * sin;
        const tumbling = p.state === PlayerState.Crashed;
        const width = node.getComponent(UITransform)!.contentSize.width;
        place(
            node,
            p.x + width / 2 - this.thrown + (tumbling ? pivotX : 0),
            p.y + PLAYER.frameH + (tumbling ? pivotY : 0),
        );
    }
}
