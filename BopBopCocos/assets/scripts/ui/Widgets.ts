import { EventTouch, Node, Sprite, SpriteFrame, Tween, tween, UITransform, Vec3 } from 'cc';
import { makeNode, makeSprite, setFrame } from '../game/NodeKit';

const PRESSED_SCALE = new Vec3(0.94, 0.94, 1);

/**
 * A button drawn from sprite-sheet cells: normal, hover and pressed (replaces LButton and
 * its hand-written mouse hit tests). (x, y) is the top-left corner in game space; the node
 * itself is centred so the press animation scales around the middle.
 */
export class SpriteButton {
    readonly node: Node;
    private readonly sprite: Sprite;
    private frames: SpriteFrame[];
    private hovered = false;
    private pressed = false;

    constructor(
        name: string, parent: Node, frames: SpriteFrame[], x: number, y: number,
        private readonly onClick: () => void,
    ) {
        this.frames = frames;
        const w = frames[0].rect.width;
        const h = frames[0].rect.height;
        this.sprite = makeSprite(name, parent, frames[0], x + w / 2, y + h / 2, 0.5, 0.5);
        this.node = this.sprite.node;

        this.node.on(Node.EventType.MOUSE_ENTER, () => { this.hovered = true; this.refresh(); });
        this.node.on(Node.EventType.MOUSE_LEAVE, () => { this.hovered = false; this.pressed = false; this.refresh(); });
        this.node.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            e.propagationStopped = true;
            this.pressed = true;
            this.refresh();
        });
        this.node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            const wasPressed = this.pressed;
            this.pressed = false;
            this.refresh();
            if (wasPressed) this.onClick();
        });
        this.node.on(Node.EventType.TOUCH_CANCEL, () => { this.pressed = false; this.refresh(); });
    }

    /** Swaps the cells, e.g. a toggle's on/off icon. A single cell serves every state. */
    setFrames(frames: SpriteFrame[]): void {
        this.frames = frames;
        this.refresh();
    }

    set visible(v: boolean) {
        this.node.active = v;
    }

    /** Moves the button: (x, y) is its top-left corner in game space. */
    moveTo(x: number, y: number): void {
        const size = this.frames[0].rect;
        this.node.setPosition(x + size.width / 2, -(y + size.height / 2), 0);
    }

    private refresh(): void {
        const f = this.frames;
        const frame = this.pressed ? f[2] ?? f[0] : this.hovered ? f[1] ?? f[0] : f[0];
        setFrame(this.sprite, frame);
        Tween.stopAllByTarget(this.node);
        tween(this.node).to(0.06, { scale: this.pressed ? PRESSED_SCALE : Vec3.ONE }).start();
    }
}

/** First three cells of a 4-cell button sheet row: normal, hover, pressed. */
export function buttonStates(cells: SpriteFrame[]): SpriteFrame[] {
    return cells.slice(0, 3);
}

/**
 * A volume slider: the handle sprite moves along the track drawn in the options panel art.
 * Drag the handle or tap anywhere on the track. Values are 0..1.
 */
export class VolumeSlider {
    private readonly handle: Node;
    private readonly track: Node;
    private value = 0;

    constructor(
        name: string, parent: Node, handleFrame: SpriteFrame,
        private readonly minX: number, private readonly maxX: number, private readonly y: number,
        private readonly onChange: (v: number) => void,
    ) {
        const handleW = handleFrame.rect.width;
        const trackX = minX - 24;
        const trackW = maxX - minX + handleW + 48;
        this.track = makeNode(`${name}Track`, parent, trackX, y - 16, trackW, 52);
        this.handle = makeSprite(`${name}Handle`, parent, handleFrame, minX, y).node;

        const drag = (e: EventTouch): void => {
            e.propagationStopped = true;
            const loc = e.getUILocation();
            const local = this.track.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(loc.x, loc.y, 0));
            const handleX = trackX + local.x - handleW / 2;
            this.set((handleX - this.minX) / (this.maxX - this.minX));
            this.onChange(this.value);
        };
        this.track.on(Node.EventType.TOUCH_START, drag);
        this.track.on(Node.EventType.TOUCH_MOVE, drag);
    }

    set(v: number): void {
        this.value = Math.min(1, Math.max(0, v));
        const x = this.minX + (this.maxX - this.minX) * this.value;
        this.handle.setPosition(x, -this.y, 0);
    }
}
