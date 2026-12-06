import { Color, Node, Rect, Size, Sprite, SpriteFrame, Texture2D, Vec2 } from 'cc';
import { makeNode, makeSprite, place } from './NodeKit';

/**
 * Visual effects that need no art: soft textures painted in code (glow, dust, sparkle,
 * ring, streak) and a small pooled particle system that
 * moves them. Everything here is decoration: the game logic never looks at it.
 */
export interface FxFrames {
    /** Soft round light, brightest in the middle. */
    glow: SpriteFrame;
    /** A puff: a disc with a soft edge. */
    puff: SpriteFrame;
    /** A four-pointed sparkle. */
    star: SpriteFrame;
    /** A thin circle, for shock waves. */
    ring: SpriteFrame;
    /** A horizontal line fading towards its tail (on the right). */
    streak: SpriteFrame;
}

type Shader = (u: number, v: number) => number;

/** Paints a white texture whose alpha is `alpha(u, v)`, u and v in -1..1 from the centre. */
export function paint(w: number, h: number, alpha: Shader): SpriteFrame {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            const a = alpha(((x + 0.5) / w) * 2 - 1, ((y + 0.5) / h) * 2 - 1);
            data[i] = data[i + 1] = data[i + 2] = 255;
            data[i + 3] = Math.round(255 * Math.min(1, Math.max(0, a)));
        }
    }
    const tex = new Texture2D();
    tex.reset({ width: w, height: h, format: Texture2D.PixelFormat.RGBA8888 });
    tex.uploadData(data);
    tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
    tex.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
    const frame = new SpriteFrame();
    frame.reset({ texture: tex, rect: new Rect(0, 0, w, h), originalSize: new Size(w, h), offset: new Vec2(0, 0), isRotate: false });
    return frame;
}

const smooth = (k: number): number => {
    const c = Math.min(1, Math.max(0, k));
    return c * c * (3 - 2 * c);
};

let frames: FxFrames | null = null;

export function fxFrames(): FxFrames {
    if (frames) return frames;
    frames = {
        glow: paint(64, 64, (u, v) => Math.pow(Math.max(0, 1 - Math.hypot(u, v)), 2.2)),
        puff: paint(48, 48, (u, v) => smooth((1 - Math.hypot(u, v)) * 2.2)),
        star: paint(64, 64, (u, v) => {
            // Two thin crossed spindles and a bright core.
            const arm = (a: number, b: number): number => Math.max(0, 1 - Math.abs(b) * 9 / Math.max(0.05, 1 - Math.abs(a))) * Math.max(0, 1 - Math.abs(a));
            return Math.max(arm(u, v), arm(v, u)) + Math.pow(Math.max(0, 1 - Math.hypot(u, v) * 2.4), 2);
        }),
        ring: paint(96, 96, (u, v) => smooth(1 - Math.abs(Math.hypot(u, v) - 0.84) / 0.12)),
        streak: paint(128, 8, (u, v) => smooth((1 - u) / 2) * smooth((u + 1) * 12) * Math.max(0, 1 - v * v)),
    };
    return frames;
}

/** One particle to launch. Positions in game space (y down), speeds in px/s. */
export interface Spark {
    frame: SpriteFrame;
    x: number;
    y: number;
    vx?: number;
    vy?: number;
    /** Downward acceleration, px/s2. */
    gravity?: number;
    /** Share of its speed lost per second. */
    drag?: number;
    /** Seconds to live. */
    life: number;
    /** Size in px at birth and at death (width; height follows the frame's shape). */
    size: number;
    endSize?: number;
    /** Stretches the width only (streaks). */
    stretch?: number;
    color: Color;
    /** Opacity at its peak, 0..1; it fades in quickly and out over the second half. */
    alpha?: number;
    angle?: number;
    spin?: number;
    /** Share of the world's scroll it is carried by (1: lies on the ground). */
    scroll?: number;
}

interface Particle extends Required<Omit<Spark, 'frame' | 'color'>> {
    sprite: Sprite;
    age: number;
    color: Color;
}

const MAX_PARTICLES = 260;

export class Particles {
    readonly node: Node;
    private readonly live: Particle[] = [];
    private readonly pool: Sprite[] = [];

    constructor(parent: Node, name = 'Particles') {
        this.node = makeNode(name, parent);
    }

    emit(s: Spark): void {
        if (this.live.length >= MAX_PARTICLES) return;
        const sprite = this.pool.pop() ?? makeSprite('P', this.node, s.frame, 0, 0, 0.5, 0.5);
        if (sprite.spriteFrame !== s.frame) sprite.spriteFrame = s.frame;
        sprite.node.active = true;
        this.live.push({
            sprite, age: 0, x: s.x, y: s.y, vx: s.vx ?? 0, vy: s.vy ?? 0, gravity: s.gravity ?? 0, drag: s.drag ?? 0,
            life: s.life, size: s.size, endSize: s.endSize ?? s.size, stretch: s.stretch ?? 1,
            color: s.color.clone(), alpha: s.alpha ?? 1, angle: s.angle ?? 0, spin: s.spin ?? 0, scroll: s.scroll ?? 0,
        });
    }

    /** @param scrollSpeed how fast the ground moves, px/s */
    step(dt: number, scrollSpeed: number): void {
        for (let i = this.live.length - 1; i >= 0; i--) {
            const p = this.live[i];
            p.age += dt;
            if (p.age >= p.life) {
                p.sprite.node.active = false;
                this.pool.push(p.sprite);
                this.live[i] = this.live[this.live.length - 1];
                this.live.pop();
                continue;
            }
            const k = p.age / p.life;
            const slow = Math.exp(-p.drag * dt);
            p.vx *= slow;
            p.vy = p.vy * slow + p.gravity * dt;
            p.x += (p.vx - scrollSpeed * p.scroll) * dt;
            p.y += p.vy * dt;
            p.angle += p.spin * dt;
            const rect = p.sprite.spriteFrame!.rect;
            const size = (p.size + (p.endSize - p.size) * k) / rect.width;
            const node = p.sprite.node;
            node.setScale(size * p.stretch, size, 1);
            node.angle = p.angle;
            place(node, p.x, p.y);
            p.color.a = Math.round(255 * p.alpha * Math.min(1, k * 8) * Math.min(1, (1 - k) * 2));
            p.sprite.color = p.color;
        }
    }

    clear(): void {
        for (const p of this.live) {
            p.sprite.node.active = false;
            this.pool.push(p.sprite);
        }
        this.live.length = 0;
    }
}

const rand = (min: number, max: number): number => min + Math.random() * (max - min);

/** Ready-made bursts. */
export const burst = {
    /** Dust kicked up from the ground at (x, y): `spread` px/s sideways. */
    dust(ps: Particles, x: number, y: number, count: number, spread: number, color: Color): void {
        const f = fxFrames().puff;
        for (let i = 0; i < count; i++) {
            ps.emit({
                frame: f, x: x + rand(-14, 14), y: y + rand(-4, 2), vx: rand(-spread, spread), vy: rand(-70, -15), drag: 2.5,
                life: rand(0.3, 0.55), size: rand(10, 18), endSize: rand(30, 46), color, alpha: rand(0.35, 0.6), scroll: 1,
            });
        }
    },

    /** Sparkles flying out of (x, y). */
    stars(ps: Particles, x: number, y: number, count: number, speed: number, color: Color, size = 26): void {
        const f = fxFrames().star;
        for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2 + rand(-0.3, 0.3);
            const v = speed * rand(0.5, 1);
            ps.emit({
                frame: f, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.2, gravity: speed * 1.6, drag: 2.2,
                life: rand(0.35, 0.6), size: size * rand(0.7, 1.2), endSize: size * 0.2, color, spin: rand(-240, 240), scroll: 0.6,
            });
        }
    },

    /** A circle that grows and fades. */
    ring(ps: Particles, x: number, y: number, size: number, color: Color, life = 0.35): void {
        ps.emit({ frame: fxFrames().ring, x, y, life, size: size * 0.25, endSize: size, color, alpha: 0.85, scroll: 0.6 });
    },

    /** A soft light that swells and goes out. */
    pop(ps: Particles, x: number, y: number, size: number, color: Color, life = 0.3): void {
        ps.emit({ frame: fxFrames().glow, x, y, life, size: size * 0.5, endSize: size, color, alpha: 0.8, scroll: 0.6 });
    },
};
