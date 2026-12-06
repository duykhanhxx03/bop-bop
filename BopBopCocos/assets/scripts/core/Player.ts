import { PLAYER_AIR_HITBOXES, PLAYER_RUN_HITBOXES } from './Catalog';
import { GROUND_Y, MODS, PHYSICS, PLAYER } from './GameConfig';
import { Rect } from './Geometry';

export enum PlayerState {
    Idle,
    Run,
    Jump,
    Fall,
    Dive,
    /** Hit: thrown up, tumbling off the screen. */
    Crashed,
}

/** Falling within this many px of the ground, a press means the next jump, not a jump in the air. */
const TAP_LANDING_HEIGHT = 48;

export interface PlayerStepResult {
    jumped: boolean;
    /** That jump was the one in the air. */
    airJump: boolean;
    landed: boolean;
    /** The landing ended a dive (harder impact). */
    dived: boolean;
}

/** Smaller than any speed or time that matters: tells "at an edge" from "before it". */
const EPSILON = 1e-6;

/** y of the frame's top edge when the otter stands on the ground. */
export const PLAYER_GROUND_TOP = GROUND_Y - PLAYER.frameH;

/**
 * The otter: a small state machine with delta-time physics. Position is the top-left
 * corner of its 200x160 frame, in game space (y down).
 *
 * The arc is shaped by gravity (see PHYSICS): held = high and slightly floaty at the apex,
 * released = short hop, falling = heavier, DOWN = dive. `tempo` compresses the whole arc
 * in time without changing its height.
 */
export class Player {
    x = PLAYER.x;
    y = PLAYER_GROUND_TOP;
    vy = 0;
    state = PlayerState.Idle;
    /** Seconds of animation; drives the idle and run frames. */
    animTime = 0;
    /** Seconds since the crash, for the tumble. */
    crashTime = 0;
    /** After a crash: lying still on the ground. */
    resting = false;
    /** Moon walk (see MODS): floatier jumps. */
    moon = false;

    private jumpBuffer = 0;
    private jumpHeld = false;
    private airJumpUsed = false;
    private airJumpPending = false;
    /** Seconds since take-off (tempo-scaled), for the minimum hop. */
    private jumpTime = 0;

    get airborne(): boolean {
        return this.state === PlayerState.Jump || this.state === PlayerState.Fall || this.state === PlayerState.Dive;
    }

    get runFrame(): number {
        return Math.floor(this.animTime * PLAYER.runFps) % PLAYER.runFrames;
    }

    get idleFrame(): number {
        return Math.floor(this.animTime * PLAYER.idleFps) % PLAYER.idleFrames;
    }

    get hitboxes(): readonly Rect[] {
        if (this.state === PlayerState.Run || this.state === PlayerState.Idle) {
            return PLAYER_RUN_HITBOXES[this.runFrame];
        }
        return PLAYER_AIR_HITBOXES;
    }

    /** Back to the home screen pose. */
    idle(): void {
        this.y = PLAYER_GROUND_TOP;
        this.vy = 0;
        this.state = PlayerState.Idle;
        this.animTime = 0;
        this.crashTime = 0;
        this.resting = false;
        this.jumpBuffer = 0;
        this.jumpHeld = false;
        this.airJumpUsed = false;
        this.airJumpPending = false;
    }

    /** Start of a run. */
    run(): void {
        this.idle();
        this.state = PlayerState.Run;
    }

    crash(): void {
        this.state = PlayerState.Crashed;
        this.vy = -PHYSICS.crashVelocity;
        this.crashTime = 0;
        this.resting = false;
    }

    pressJump(): void {
        this.jumpHeld = true;
        this.jumpBuffer = PHYSICS.jumpBufferTime;
    }

    /**
     * The jump button or a tap: a jump from the ground, and one more jump in the air (once
     * per flight; a stomp gives it back). A press made while coming down just above the
     * ground, during a dive, or with the air jump already spent, is the next jump instead.
     */
    tap(): void {
        const landing = this.state === PlayerState.Dive || (this.state === PlayerState.Fall && PLAYER_GROUND_TOP - this.y < TAP_LANDING_HEIGHT);
        if (this.airborne && !landing && !this.airJumpUsed) {
            this.airJumpUsed = true;
            this.airJumpPending = true;
            this.jumpHeld = true;
        } else {
            this.pressJump();
        }
    }

    releaseJump(): void {
        this.jumpHeld = false;
    }

    pressDown(): void {
        if (!this.airborne) return;
        this.state = PlayerState.Dive;
        this.jumpBuffer = 0;
        this.airJumpPending = false;
    }

    /**
     * Thrown back up, off something it dived onto. It can dive again from there.
     * @param power take-off speed as a share of a jump's
     */
    bounce(tempo: number, power: number): void {
        this.state = PlayerState.Jump;
        this.vy = -PHYSICS.jumpVelocity * tempo * power;
        this.airJumpUsed = false;
        // Holding jump through the bounce makes it float like a held jump.
        this.jumpTime = PHYSICS.minHoldTime;
    }

    /**
     * Advances the player by dt seconds.
     * @param tempo time compression of the jump arc (1 at the starting speed)
     * @param animScale run animation speed factor
     */
    step(dt: number, tempo = 1, animScale = 1): PlayerStepResult {
        const result: PlayerStepResult = { jumped: false, airJump: false, landed: false, dived: false };
        if (this.state === PlayerState.Idle) {
            this.animTime += dt;
            return result;
        }
        if (this.state === PlayerState.Crashed) {
            this.crashTime += dt;
            if (this.resting) return result;
            this.y += this.vy * dt + 0.5 * PHYSICS.crashGravity * dt * dt;
            this.vy += PHYSICS.crashGravity * dt;
            if (this.y >= PLAYER_GROUND_TOP && this.vy > 0) {
                // Each bounce is lower than the last, until it is not worth another.
                this.y = PLAYER_GROUND_TOP;
                this.vy *= -PHYSICS.crashBounce;
                if (-this.vy < PHYSICS.crashRestSpeed) {
                    this.vy = 0;
                    this.resting = true;
                }
            }
            return result;
        }

        this.animTime += dt * (this.state === PlayerState.Run ? animScale : 1);
        this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);

        if (this.state === PlayerState.Run && this.jumpBuffer > 0) {
            this.jumpBuffer = 0;
            this.state = PlayerState.Jump;
            this.vy = -PHYSICS.jumpVelocity * tempo * (this.moon ? MODS.moonJump : 1);
            this.jumpTime = 0;
            result.jumped = true;
        }

        if (this.airJumpPending && this.airborne && this.state !== PlayerState.Dive) {
            this.state = PlayerState.Jump;
            this.vy = -PHYSICS.jumpVelocity * PHYSICS.airJump * tempo * (this.moon ? MODS.moonJump : 1);
            this.jumpTime = 0;
            result.jumped = true;
            result.airJump = true;
        }
        this.airJumpPending = false;

        if (this.airborne) {
            const diving = this.state === PlayerState.Dive;
            if (diving) this.vy = Math.max(this.vy, PHYSICS.diveVelocity * tempo);
            this.fly(dt, tempo);

            if (this.state === PlayerState.Jump && this.vy >= 0) this.state = PlayerState.Fall;

            if (this.y >= PLAYER_GROUND_TOP) {
                this.y = PLAYER_GROUND_TOP;
                this.vy = 0;
                this.state = PlayerState.Run;
                this.airJumpUsed = false;
                result.landed = true;
                result.dived = diving;
            }
        }
        return result;
    }

    /**
     * Moves through the air for dt seconds. Gravity is constant between two changes of
     * regime (into the hang, over the apex, out of the hang, the end of the minimum hold,
     * terminal velocity); the step is cut at each of them and every piece is integrated
     * exactly, so the arc is the same at any frame rate.
     */
    private fly(dt: number, tempo: number): void {
        const diving = this.state === PlayerState.Dive;
        const terminal = (diving ? PHYSICS.diveTerminalVelocity : PHYSICS.terminalVelocity) * tempo;
        const hang = PHYSICS.hangSpeed * tempo;
        let left = dt;
        while (left > 0) {
            let span = left;
            let g = 0;
            // The speed at the end of the piece, exactly, when the piece ends on an edge.
            let reached: number | null = null;
            if (this.vy < terminal) {
                g = PHYSICS.gravity * tempo * tempo * this.gravityScale(tempo) * (this.moon && !diving ? MODS.moonGravity : 1);
                for (const edge of [-hang, 0, hang, terminal]) {
                    if (edge <= this.vy + EPSILON) continue;
                    const t = (edge - this.vy) / g;
                    if (t < span) { span = t; reached = edge; }
                }
            }
            const holdLeft = (PHYSICS.minHoldTime - this.jumpTime) / tempo;
            if (holdLeft > EPSILON && holdLeft < span) { span = holdLeft; reached = null; }

            this.y += this.vy * span + 0.5 * g * span * span;
            this.vy = reached ?? Math.min(terminal, this.vy + g * span);
            this.jumpTime += span * tempo;
            left -= span;
        }
    }

    /** Gravity scale for the regime the otter is entering (speeds only grow in the air). */
    private gravityScale(tempo: number): number {
        if (this.state === PlayerState.Dive) return PHYSICS.diveGravityScale;
        const vy = this.vy + EPSILON;
        const held = this.jumpHeld || this.jumpTime + EPSILON < PHYSICS.minHoldTime;
        // A short float around the apex while the key is held, on both sides of it.
        if (held && Math.abs(vy) < PHYSICS.hangSpeed * tempo) return PHYSICS.hangGravityScale;
        if (vy > 0) return PHYSICS.fallGravityScale;
        return held ? 1 : PHYSICS.releaseGravityScale;
    }
}
