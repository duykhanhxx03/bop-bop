/**
 * A bot that plays the game by simulating the real Player ahead of time, and helpers to run
 * the otter past a single entity. Shared by the test files.
 */
import { RunSetup } from '../assets/scripts/core/Director';
import { advance, Entity, isSolid } from '../assets/scripts/core/Entity';
import { LIVES, PLAYER, SCREEN_W, SPEED } from '../assets/scripts/core/GameConfig';
import { hitboxesOverlap } from '../assets/scripts/core/Geometry';
import { Player, PlayerState } from '../assets/scripts/core/Player';
import { Rng } from '../assets/scripts/core/Random';
import { tempoFor, World, WorldEvent } from '../assets/scripts/core/World';

export const DT = 1 / 60;

/**
 * The tests play with a single life unless they say otherwise: a run that a bot finishes
 * without ever being hit is the stronger proof, and one hit still means one crash.
 */
export const LIVES_IN_THE_GAME = LIVES.start;
LIVES.start = 1;

export const HOLDS = [10, 0.14, 0];
export const MARGIN = 12;
export const MARGIN_Y = 8;

/**
 * Simulates the otter against the obstacles on screen (tricks included), at constant
 * speed. With `hold` it jumps now; it is safe if nothing is hit until `tail` seconds
 * after landing.
 */
export function survives(world: World, hold: number | null, seconds: number, tail = 0.05): boolean {
    const p = new Player();
    p.run();
    p.x = world.player.x;
    p.y = world.player.y;
    p.animTime = world.player.animTime;
    p.moon = world.mods.moon;
    if (hold !== null) p.pressJump();
    const speed = world.speed;
    const tempo = world.tempo;
    const obstacles = world.obstacles.filter(isSolid).map((o) => ({ ...o }));
    let landedAt = -1;
    for (let t = 0; t < seconds; t += DT) {
        if (hold !== null && t >= hold) p.releaseJump();
        if (p.step(DT, tempo, speed / SPEED.start).landed) landedAt = t;
        for (const o of obstacles) {
            advance(o, speed * DT, DT, p.x, speed);
            // A margin on both sides and below, so the plan does not depend on a single
            // frame or on a pixel of height.
            for (const dx of [-MARGIN, MARGIN]) {
                for (const dy of [0, MARGIN_Y]) {
                    if (hitboxesOverlap(p.hitboxes, p.x, p.y + dy, o.def.hitboxes, o.x + dx, o.y)) return false;
                }
            }
        }
        if (landedAt >= 0 && t > landedAt + tail) return true;
    }
    return true;
}

export interface RunResult {
    survived: boolean;
    score: number;
    level: number;
    time: number;
    pickups: number;
    events: Set<string>;
    /** Level titles, banners and modifiers, in order. */
    log: string[];
    maxSpeed: number;
}

export function botRun(seed: number, seconds: number, viewWidth = SCREEN_W, holds = HOLDS, setup?: RunSetup): RunResult {
    const world = new World(new Rng(seed));
    world.setViewWidth(viewWidth);
    world.start(setup);
    const events = new Set<string>();
    const log: string[] = [];
    let pickups = 0;
    let maxSpeed = 0;
    let releaseAt = Infinity;
    let t = 0;
    for (; t < seconds && world.running; t += DT) {
        if (t >= releaseAt) { world.player.releaseJump(); releaseAt = Infinity; }
        if (world.player.state === PlayerState.Run && !survives(world, null, 0.4)) {
            const hold = holds.find((h) => survives(world, h, 1.2));
            if (hold !== undefined) {
                world.player.pressJump();
                releaseAt = t + hold;
            }
        }
        for (const e of world.step(DT) as WorldEvent[]) {
            events.add(e.type);
            if (e.type === 'pickup') pickups++;
            if (e.type === 'levelUp') log.push(e.title);
            if (e.type === 'banner') log.push(e.text);
            if (e.type === 'mod') log.push(`${e.on ? '+' : '-'}${e.mod}`);
            if (e.type === 'gag') log.push(e.kind);
        }
        maxSpeed = Math.max(maxSpeed, world.speed);
    }
    return { survived: world.running, score: world.score, level: world.level, time: t, pickups, events, log, maxSpeed };
}

/**
 * Runs the otter past one entity. `pressAhead`: it taps jump when the entity is that many
 * px in front of its frame (null: it keeps running). Returns whether they touched.
 */
export function meets(e: Entity, speed: number, pressAhead: number | null): boolean {
    const SIM_DT = 1 / 120;
    const p = new Player();
    p.run();
    const tempo = tempoFor(speed);
    e.x = p.x + PLAYER.frameW + 1400;
    let pressed = false;
    while (e.x + e.def.frameW > p.x - 50) {
        if (!pressed && pressAhead !== null && e.x - (p.x + PLAYER.frameW) <= pressAhead) {
            p.pressJump();
            p.releaseJump();
            pressed = true;
        }
        p.step(SIM_DT, tempo, speed / SPEED.start);
        advance(e, speed * SIM_DT, SIM_DT, p.x, speed);
        if (isSolid(e) && hitboxesOverlap(p.hitboxes, p.x, p.y, e.def.hitboxes, e.x, e.y)) return true;
    }
    return false;
}

/** Press distances (px ahead) at which a tap clears the entity. */
export function clearPresses(make: () => Entity, speed: number): number[] {
    const presses: number[] = [];
    for (let ahead = 0; ahead < 900; ahead += 6) if (!meets(make(), speed, ahead)) presses.push(ahead);
    return presses;
}
