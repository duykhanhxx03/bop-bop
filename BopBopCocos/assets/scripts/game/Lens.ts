import { Camera, director, EffectAsset, Layers, Material, Node, RenderTexture, screen, Sprite, SpriteFrame, sys, UITransform, Vec4 } from 'cc';
import { makeNode, place } from './NodeKit';
import { Viewport } from './Viewport';

/** The world is drawn on this layer, which only the lens camera sees. */
export const WORLD_LAYER = Layers.Enum.UI_3D;

/** Longest side of the picture the lens works on, px. */
const MAX_PIXELS = 2560;
/**
 * On phones and tablets the world is drawn at about the size its art was made for: their
 * screens have several times more pixels than that, and filling them all with five layers
 * of background is what makes the frame rate drop. The HUD stays at full resolution.
 */
const MAX_PIXELS_MOBILE = 1280;
/** How the picture is graded at rest: a little less colour and light than the raw art. */
const SATURATION = 0.86;
const BRIGHTNESS = 0.96;
const VIGNETTE = 0.3;
/** Springs: stiffness and damping of the bulge and the swirl. */
const STIFFNESS = 90;
const DAMPING = 11;
/** Shock wave: how fast it grows (screen heights per second) and how long it lasts. */
const RIPPLE_SPEED = 1.5;
const RIPPLE_LIFE = 0.75;

/** What the lens follows every frame. */
export interface LensMood {
    /** 0 at the start speed .. 1 at top speed. */
    speed: number;
    rush: boolean;
    moon: boolean;
    /** The otter is diving. */
    dive: boolean;
    /** After a crash: the picture drains of colour. */
    crashed: boolean;
}

/**
 * The camera's lens. The world is drawn into a texture by a second camera, and shown
 * through a shader (resources/effects/lens) that bends it: a fisheye bulge at speed, a
 * pinch on a crash, a swirl when the world turns over, shock waves from impacts, a
 * wobble on the moon, colour fringes at the edges. The HUD and menus are not behind it.
 */
export class Lens {
    private readonly camera: Camera;
    private readonly target = new RenderTexture();
    private readonly sprite: Sprite;
    private readonly material = new Material();
    private readonly lens = new Vec4();
    private readonly rippleV = new Vec4(0.5, 0.5, 0, 0);
    private readonly shape = new Vec4(16 / 9, 0.07, 0, 0);
    private readonly grade = new Vec4(SATURATION, BRIGHTNESS, VIGNETTE, 0);
    private width = 1280;
    private height = 720;
    private top = 0;
    private time = 0;
    /** Bulge and swirl, each a damped spring around its resting value. */
    private bulge = 0;
    private bulgeSpeed = 0;
    private swirl = 0;
    private swirlSpeed = 0;
    private fringe = 0;
    private wobble = 0;
    private colour = SATURATION;
    private rippleAge = RIPPLE_LIFE;
    private rippleStrength = 0;

    constructor(root: Node, effect: EffectAsset, viewport: Viewport) {
        const main = director.getScene()!.getComponentInChildren(Camera)!;
        main.visibility &= ~WORLD_LAYER;

        // Same place and same view as the canvas camera, but only the world, into a texture.
        const node = new Node('LensCamera');
        main.node.addChild(node);
        this.camera = node.addComponent(Camera);
        this.camera.projection = Camera.ProjectionType.ORTHO;
        this.camera.near = main.near;
        this.camera.far = main.far;
        this.camera.clearFlags = Camera.ClearFlag.SOLID_COLOR;
        this.camera.visibility = WORLD_LAYER;
        this.camera.priority = main.priority - 1;
        this.target.reset({ width: 1280, height: 720 });
        this.camera.targetTexture = this.target;

        this.material.initialize({ effectAsset: effect, defines: { USE_TEXTURE: true, SAMPLE_FROM_RT: true } });
        const out = makeNode('Lens', root);
        this.sprite = out.addComponent(Sprite);
        this.sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this.sprite.trim = false;
        this.sprite.customMaterial = this.material;

        viewport.onChange(() => this.layout(viewport));
    }

    private layout(vp: Viewport): void {
        this.width = vp.width;
        this.height = vp.height;
        this.top = vp.top;
        this.camera.orthoHeight = vp.height / 2;

        const size = screen.windowSize;
        const k = Math.min(1, (sys.isMobile ? MAX_PIXELS_MOBILE : MAX_PIXELS) / Math.max(size.width, size.height, 1));
        const w = Math.max(2, Math.round(Math.max(size.width, size.height) * k));
        const h = Math.max(2, Math.round((w * vp.height) / vp.width));
        if (this.target.width !== w || this.target.height !== h) this.target.resize(w, h);
        const frame = new SpriteFrame();
        frame.packable = false;
        frame.texture = this.target;
        this.sprite.spriteFrame = frame;
        this.sprite.node.getComponent(UITransform)!.setContentSize(vp.width, vp.height);
        place(this.sprite.node, 0, vp.top);
        this.shape.x = vp.width / vp.height;
    }

    /** A shock wave from a point of the screen (game space), `strength` in screen heights. */
    ripple(x: number, y: number, strength: number): void {
        this.rippleV.x = x / this.width;
        this.rippleV.y = (y - this.top) / this.height;
        this.rippleAge = 0;
        this.rippleStrength = strength;
    }

    /** Knocks the bulge: positive swells the middle of the picture, negative pinches it. */
    kick(amount: number): void {
        this.bulgeSpeed += amount * 22;
    }

    /** Gives the picture a twist that unwinds by itself. */
    twist(radians: number): void {
        this.swirlSpeed += radians * 20;
    }

    /** A burst of colour fringes. */
    jolt(amount: number): void {
        this.fringe = Math.max(this.fringe, amount);
    }

    update(dt: number, mood: LensMood): void {
        this.time += dt;
        // The faster the world, the more the lens swells; a dive pulls it in a little.
        const rest = 0.03 * mood.speed + (mood.rush ? 0.07 : 0) - (mood.dive ? 0.04 : 0);
        this.bulgeSpeed += ((rest - this.bulge) * STIFFNESS - this.bulgeSpeed * DAMPING) * dt;
        this.bulge = Math.min(0.45, Math.max(-0.45, this.bulge + this.bulgeSpeed * dt));
        this.swirlSpeed += (-this.swirl * STIFFNESS * 0.6 - this.swirlSpeed * DAMPING * 0.7) * dt;
        this.swirl += this.swirlSpeed * dt;

        const fringeRest = 0.001 * mood.speed + (mood.rush ? 0.0025 : 0);
        this.fringe += (fringeRest - this.fringe) * Math.min(1, 5 * dt);
        this.wobble += ((mood.moon ? 0.006 : 0) - this.wobble) * Math.min(1, 2 * dt);
        this.colour += ((mood.crashed ? 0.35 : SATURATION) - this.colour) * Math.min(1, 2.5 * dt);
        this.rippleAge = Math.min(RIPPLE_LIFE, this.rippleAge + dt);

        const fade = 1 - this.rippleAge / RIPPLE_LIFE;
        this.lens.set(this.bulge, this.fringe, this.wobble, this.time);
        this.rippleV.z = this.rippleAge * RIPPLE_SPEED;
        this.rippleV.w = this.rippleStrength * fade * fade;
        this.shape.z = this.swirl;
        this.grade.x = this.colour;
        this.material.setProperty('lens', this.lens);
        this.material.setProperty('ripple', this.rippleV);
        this.material.setProperty('shape', this.shape);
        this.material.setProperty('grade', this.grade);
    }
}
