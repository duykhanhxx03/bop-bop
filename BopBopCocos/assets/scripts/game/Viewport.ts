import { macro, Node, ResolutionPolicy, screen, view } from 'cc';
import { SCREEN_H, SCREEN_W } from '../core/GameConfig';

/** The squarest picture the game is drawn in; a narrower window gets bars above and below. */
const MIN_ASPECT = 4 / 3;

/**
 * The visible area in game space, for any landscape screen, with no black bars.
 *
 * The game is landscape only. On a phone held upright the engine turns the picture a
 * quarter turn, so the player turns the phone; a desktop window narrower than 4:3 shows
 * the 4:3 picture between two bars.
 *
 * The design area is never smaller than 1280x720 and takes the screen's aspect ratio:
 * a wider screen shows more to the right (height stays 720), a squarer one shows more sky
 * (width stays 1280). The ground line and the left edge never move, so gameplay
 * coordinates stay the SDL original's: x from 0 to `width`, y from `top` (<= 0) to 720.
 */
export class Viewport {
    width = SCREEN_W;
    height = SCREEN_H;
    private readonly listeners: (() => void)[] = [];

    /**
     * @param root parent of every game node; kept at the game-space origin, so a child at
     *   local (x, -y) is drawn at game-space (x, y)
     */
    constructor(private readonly root: Node) {
        view.setOrientation(macro.ORIENTATION_LANDSCAPE);
        this.refresh();
        view.on('canvas-resize', this.refresh, this);
    }

    destroy(): void {
        view.off('canvas-resize', this.refresh, this);
    }

    /** Game-space y of the top edge of the screen (0 or negative). */
    get top(): number {
        return SCREEN_H - this.height;
    }

    get centerX(): number {
        return this.width / 2;
    }

    get centerY(): number {
        return this.top + this.height / 2;
    }

    /** Scale that makes a 1280x720 image cover the whole area. */
    get coverScale(): number {
        return Math.max(1, this.height / SCREEN_H);
    }

    /** Calls `layout` now and after every change of the screen size. */
    onChange(layout: () => void): void {
        this.listeners.push(layout);
        layout();
    }

    private refresh(): void {
        // Already turned when the engine has rotated the picture on an upright phone.
        const frame = screen.windowSize;
        const aspect = Math.max(MIN_ASPECT, frame.height > 0 ? frame.width / frame.height : SCREEN_W / SCREEN_H);
        if (aspect >= SCREEN_W / SCREEN_H) {
            this.width = SCREEN_H * aspect;
            this.height = SCREEN_H;
        } else {
            this.width = SCREEN_W;
            this.height = SCREEN_W / aspect;
        }
        // The design area has the screen's own aspect ratio (unless it is narrower than
        // 4:3), so SHOW_ALL fills the screen exactly.
        view.setDesignResolutionSize(this.width, this.height, ResolutionPolicy.SHOW_ALL);
        // The canvas is centred on the design area; game space starts at its left edge,
        // with y = 720 on its bottom edge.
        this.root.setPosition(-this.width / 2, SCREEN_H - this.height / 2, 0);
        for (const layout of this.listeners) layout();
    }
}
