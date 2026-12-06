import { EventKeyboard, EventTouch, input, Input, KeyCode, Node } from 'cc';

export enum Action {
    /** SPACE, UP, W. */
    JumpPress,
    JumpRelease,
    /** A touch on the play area: a jump from the ground, a dive in the air. */
    Tap,
    /** DOWN, S, or a downward swipe. */
    Down,
    /** ESC or P: pause / resume / back. */
    Back,
    /** SPACE or ENTER: the default choice of the current screen. */
    Confirm,
}

const JUMP_KEYS = new Set<number>([KeyCode.SPACE, KeyCode.ARROW_UP, KeyCode.KEY_W]);
const DOWN_KEYS = new Set<number>([KeyCode.ARROW_DOWN, KeyCode.KEY_S]);
const BACK_KEYS = new Set<number>([KeyCode.ESCAPE, KeyCode.KEY_P]);
const CONFIRM_KEYS = new Set<number>([KeyCode.SPACE, KeyCode.ENTER]);

/** Swipe distance (design px) that counts as a dive. */
const SWIPE_DOWN = 28;

/**
 * Turns keyboard and touch input into game actions. Key repeat is ignored (KEY_DOWN fires
 * once per press). Touch input comes from a full-screen node under the HUD and menus, so a
 * tap on a button never makes the otter jump.
 */
export class InputService {
    private touchStartY = 0;
    private swiped = false;

    constructor(private readonly emit: (action: Action) => void, private readonly touchArea: Node) {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
        touchArea.on(Node.EventType.TOUCH_START, this.onTouchStart, this);
        touchArea.on(Node.EventType.TOUCH_MOVE, this.onTouchMove, this);
        touchArea.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        touchArea.on(Node.EventType.TOUCH_CANCEL, this.onTouchEnd, this);
    }

    destroy(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);
        this.touchArea.targetOff(this);
    }

    private onKeyDown(e: EventKeyboard): void {
        const k = e.keyCode;
        // Jump before Confirm: SPACE that restarts a run must not also jump in the new run.
        if (JUMP_KEYS.has(k)) this.emit(Action.JumpPress);
        if (CONFIRM_KEYS.has(k)) this.emit(Action.Confirm);
        if (DOWN_KEYS.has(k)) this.emit(Action.Down);
        if (BACK_KEYS.has(k)) this.emit(Action.Back);
    }

    private onKeyUp(e: EventKeyboard): void {
        if (JUMP_KEYS.has(e.keyCode)) this.emit(Action.JumpRelease);
    }

    private onTouchStart(e: EventTouch): void {
        this.touchStartY = e.getUILocation().y;
        this.swiped = false;
        this.emit(Action.Tap);
    }

    private onTouchMove(e: EventTouch): void {
        if (this.swiped) return;
        if (this.touchStartY - e.getUILocation().y > SWIPE_DOWN) {
            this.swiped = true;
            this.emit(Action.JumpRelease);
            this.emit(Action.Down);
        }
    }

    private onTouchEnd(): void {
        if (!this.swiped) this.emit(Action.JumpRelease);
    }
}
