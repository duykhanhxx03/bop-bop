import { BlockInputEvents, Color, Graphics, HorizontalTextAlignment, Label, Layers, Node, Sprite, SpriteFrame, TTFFont, UITransform } from 'cc';

/**
 * Helpers that build UI nodes in game space: (x, y) is measured from the top-left corner of
 * the screen with y going down, like the SDL original. Every node made here lives under a
 * root placed at the canvas' top-left corner, so a game-space point (x, y) is the local
 * position (x, -y). The anchor says which point of the node sits at (x, y).
 */
export const WHITE = new Color(255, 255, 255, 255);

export function place(node: Node, x: number, y: number): void {
    node.setPosition(x, -y, 0);
}

export function makeNode(name: string, parent: Node | null, x = 0, y = 0, w = 0, h = 0, ax = 0, ay = 1): Node {
    const node = new Node(name);
    // On its parent's layer: the world is drawn on its own, for the lens camera.
    node.layer = parent ? parent.layer : Layers.Enum.UI_2D;
    const ui = node.addComponent(UITransform);
    ui.setContentSize(w, h);
    ui.setAnchorPoint(ax, ay);
    if (parent) parent.addChild(node);
    place(node, x, y);
    return node;
}

/** A sprite whose top-left corner (by default) is at (x, y); size defaults to the frame's. */
export function makeSprite(
    name: string, parent: Node, frame: SpriteFrame, x = 0, y = 0, ax = 0, ay = 1,
): Sprite {
    const node = makeNode(name, parent, x, y, frame.rect.width, frame.rect.height, ax, ay);
    const sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.trim = false;
    sprite.spriteFrame = frame;
    return sprite;
}

export function setFrame(sprite: Sprite, frame: SpriteFrame): void {
    if (sprite.spriteFrame === frame) return;
    sprite.spriteFrame = frame;
    sprite.node.getComponent(UITransform)!.setContentSize(frame.rect.width, frame.rect.height);
}

export function makeLabel(
    name: string, parent: Node, font: TTFFont, size: number, text: string,
    x: number, y: number, ax = 0, ay = 1, color: Color = WHITE,
): Label {
    const node = makeNode(name, parent, x, y, 0, 0, ax, ay);
    const label = node.addComponent(Label);
    label.useSystemFont = false;
    label.font = font;
    label.fontSize = size;
    label.lineHeight = size;
    label.color = color;
    label.horizontalAlign = ax === 0 ? HorizontalTextAlignment.LEFT : ax === 1 ? HorizontalTextAlignment.RIGHT : HorizontalTextAlignment.CENTER;
    label.overflow = Label.Overflow.NONE;
    label.string = text;
    return label;
}

export interface Dim {
    node: Node;
    /** Covers the game-space rectangle (x, y, w, h). */
    resize(x: number, y: number, w: number, h: number): void;
}

/** A node that dims what is behind it and swallows touches; size it with resize(). */
export function makeDim(name: string, parent: Node, alpha: number): Dim {
    const node = makeNode(name, parent);
    const g = node.addComponent(Graphics);
    // Touches stop here instead of reaching the play area underneath.
    node.addComponent(BlockInputEvents);
    return {
        node,
        resize(x, y, w, h): void {
            place(node, x, y);
            node.getComponent(UITransform)!.setContentSize(w, h);
            g.clear();
            g.fillColor = new Color(0, 0, 0, alpha);
            g.rect(0, -h, w, h);
            g.fill();
        },
    };
}
