import { EntityDef } from './Catalog';
import { STAGE, TRICKS } from './GameConfig';

/**
 * What an entity does besides scrolling with the ground. Every trick has a tell the
 * player can learn (the view draws it), so it fools you once and is a skill afterwards.
 *
 * - ghost: a mirage. It looks like an obstacle, flickers, and hurts nobody.
 * - hopper: a mushroom that leaps over the otter. Run under it; a jump meets it in the air.
 * - diver: a bee that flies high like the harmless ones, then drops to head height.
 * - runner: a gem that bolts when the otter gets close, and gives up after a while.
 * - dasher: a mushroom that charges: it arrives sooner than the eye expects.
 * - staller: a mushroom that stops and waits: it arrives later than the eye expects.
 * - sprout: a plant that is only a tuft in the grass until the otter is close.
 * - cursed: a coin that is an obstacle.
 * - boomerang: a bee that flies over harmlessly, turns round and comes back from behind.
 */
export type Trick = 'ghost' | 'hopper' | 'diver' | 'runner' | 'dasher' | 'staller' | 'sprout' | 'cursed' | 'boomerang';

/** Something funny an entity just did, for a sound and a word on screen. */
export type Gag = 'hop' | 'dive' | 'flee' | 'tired' | 'fake' | 'dash' | 'stall' | 'go' | 'pop' | 'uturn' | 'back';

export interface Entity {
    readonly id: number;
    readonly def: EntityDef;
    x: number;
    y: number;
    animTime: number;
    readonly trick?: Trick;
    /** y it was placed at; tricks move it from there. */
    readonly baseY: number;
    /** Trick stage: 0 waiting, 1 at it, 2 done. */
    stage: number;
    /** How far into the trick: 0..1 for the diver, seconds for the others. Once squashed: seconds since. */
    progress: number;
    /** Stomped flat: it stays where it is and hurts nobody. */
    squashed: boolean;
    /** Near-miss bonus: 0 no, 1 it came within a whisker of the otter, 2 paid. */
    grazed: number;
}

export function makeEntity(id: number, def: EntityDef, x: number, y: number, trick?: Trick): Entity {
    return { id, def, x, y, animTime: 0, trick, baseY: y, stage: 0, progress: 0, squashed: false, grazed: 0 };
}

export function entityFrame(e: Entity): number {
    return Math.floor(e.animTime * e.def.fps) % e.def.frames;
}

/** A mirage can be run through, and so can something stomped flat. */
export function isSolid(e: Entity): boolean {
    return e.trick !== 'ghost' && !e.squashed;
}

/** Every obstacle can be stomped: one rule, no exceptions to learn. A cursed coin is no obstacle. */
export function isStompable(e: Entity): boolean {
    return e.trick !== 'cursed' && (e.def.kind === 'air' || e.def.kind === 'ground');
}

/** Gone for good on the right: a boomerang bee on its way out. */
export function isLeaving(e: Entity): boolean {
    return e.trick === 'boomerang' && e.stage === 2;
}

const smooth = (k: number): number => k * k * (3 - 2 * k);

/** The otter's body in its 200 px frame: where it starts, its middle and its nose. */
const OTTER_BACK = 60;
const OTTER_MIDDLE = 110;
const OTTER_NOSE = 183;

/** How high a hopper is when its centre is `d` px from the otter's: an arc over its head. */
export function hopLift(d: number): number {
    const k = d / TRICKS.hopReach;
    return Math.max(0, TRICKS.hopHeight * (1 - k * k));
}

/**
 * Scrolls an entity by `dx` and plays its trick. Tricks depend only on where the entity is
 * and on how fast the world goes, never on what the player does, so they can be read,
 * learnt and (in the tests) predicted.
 *
 * @param playerX left edge of the otter's frame
 * @param speed world speed, px/s
 * @returns the gag that started on this step, if any ('fake' when a mirage has passed)
 */
export function advance(e: Entity, dx: number, dt: number, playerX: number, speed: number): Gag | null {
    e.animTime += dt;
    if (e.squashed) {
        e.x -= dx;
        e.progress += dt;
        return null;
    }
    // Seconds until it reaches the otter's nose at this speed.
    const away = (e.x - (playerX + OTTER_NOSE)) / Math.max(speed, 1);
    switch (e.trick) {
        case 'hopper': {
            e.x -= dx;
            const lift = hopLift(e.x + e.def.frameW / 2 - (playerX + OTTER_MIDDLE));
            e.y = e.baseY - lift;
            if (e.stage === 0 && lift > 0) {
                e.stage = 1;
                return 'hop';
            }
            if (e.stage === 1 && lift === 0) e.stage = 2;
            return null;
        }
        case 'diver': {
            e.x -= dx;
            // It never climbs back.
            const k = Math.min(1, Math.max(0, (TRICKS.diveStart - away) / (TRICKS.diveStart - TRICKS.diveEnd)));
            if (k <= e.progress) return null;
            e.progress = k;
            e.y = e.baseY + (STAGE.beeLowY - e.baseY) * smooth(k);
            if (e.stage === 0) {
                e.stage = 1;
                return 'dive';
            }
            return null;
        }
        case 'runner': {
            if (e.stage === 1) {
                // Keeps its distance: it runs as fast as the world scrolls.
                e.progress += dt;
                if (e.progress < TRICKS.runnerTime) return null;
                e.stage = 2;
                return 'tired';
            }
            e.x -= dx;
            if (e.stage === 0 && e.x - (playerX + OTTER_NOSE) < TRICKS.runnerLead) {
                e.stage = 1;
                return 'flee';
            }
            return null;
        }
        case 'dasher': {
            e.x -= dx;
            if (e.stage === 0 && away < TRICKS.dashStart) {
                e.stage = 1;
                return 'dash';
            }
            if (e.stage === 1) e.x -= dx * TRICKS.dashBoost;
            return null;
        }
        case 'staller': {
            if (e.stage === 1) {
                // Backs away as fast as the world scrolls.
                e.progress += dt;
                if (e.progress < TRICKS.stallTime) return null;
                e.stage = 2;
                return 'go';
            }
            e.x -= dx;
            if (e.stage === 0 && away < TRICKS.stallAt) {
                e.stage = 1;
                return 'stall';
            }
            return null;
        }
        case 'sprout': {
            e.x -= dx;
            if (e.stage === 1) e.progress += dt;
            if (e.stage === 0 && away < TRICKS.sproutPop) {
                e.stage = 1;
                return 'pop';
            }
            return null;
        }
        case 'boomerang': {
            if (e.stage === 0) {
                e.x -= dx;
                if (e.x + e.def.frameW < playerX + OTTER_BACK - TRICKS.boomerangPast) {
                    e.stage = 1;
                    return 'uturn';
                }
            } else if (e.stage === 1) {
                // Waits behind the otter and sinks to head height: the time to get ready.
                e.progress += dt;
                const k = Math.min(1, e.progress / TRICKS.boomerangWait);
                e.y = e.baseY + (STAGE.beeLowY - e.baseY) * smooth(k);
                if (k >= 1) {
                    e.stage = 2;
                    return 'back';
                }
            } else {
                // Back across the screen, left to right.
                e.x += speed * TRICKS.boomerangSpeed * dt;
            }
            return null;
        }
        case 'ghost': {
            e.x -= dx;
            if (e.stage === 0 && e.x + e.def.frameW < playerX + OTTER_BACK) {
                e.stage = 2;
                return 'fake';
            }
            return null;
        }
        default:
            e.x -= dx;
            return null;
    }
}
