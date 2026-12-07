/**
 * Not a test: measures how long runs last for a player who makes mistakes, and how often
 * each power-up turns up. Run: npx -y tsx tests/balance.ts [mistake share] [runs]
 */
import { DT, HOLDS, LIVES_IN_THE_GAME, survives } from './bot';
import { LIVES } from '../assets/scripts/core/GameConfig';
import { PlayerState } from '../assets/scripts/core/Player';
import { Rng } from '../assets/scripts/core/Random';
import { World, WorldEvent } from '../assets/scripts/core/World';

interface Run { time: number; score: number; level: number; powers: Record<string, number>; hurts: number; offered: number }

/** A bot that misses its jump on a share of the obstacles. */
function play(seed: number, mistakes: number, lives: number, limit = 600): Run {
    LIVES.start = lives;
    const world = new World(new Rng(seed));
    world.start();
    const luck = new Rng(seed * 7919 + 13);
    const powers: Record<string, number> = {};
    let hurts = 0;
    let offered = 0;
    let releaseAt = Infinity;
    let asleepUntil = -1;
    let wasSafe = true;
    let t = 0;
    const seen = new Set<unknown>();
    for (; t < limit && world.running; t += DT) {
        if (t >= releaseAt) { world.player.releaseJump(); releaseAt = Infinity; }
        if (world.player.state === PlayerState.Run) {
            const safe = survives(world, null, 0.4);
            if (!safe && wasSafe && luck.chance(mistakes)) asleepUntil = t + 0.7;
            wasSafe = safe;
            if (!safe && t >= asleepUntil) {
                const hold = HOLDS.find((h) => survives(world, h, 1.2));
                if (hold !== undefined) { world.player.pressJump(); releaseAt = t + hold; }
            }
        }
        for (const e of world.step(DT) as WorldEvent[]) {
            if (e.type === 'power') powers[e.power] = (powers[e.power] ?? 0) + 1;
            if (e.type === 'hurt') hurts++;
        }
        for (const o of world.pickups) {
            if (o.def.kind === 'power' && !seen.has(o)) { seen.add(o); offered++; }
        }
    }
    return { time: t, score: world.score, level: world.level, powers, hurts, offered };
}

const mistakes = Number(process.argv[2] ?? 0.06);
const runs = Number(process.argv[3] ?? 200);
const median = (a: number[]): number => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];

for (const lives of [1, LIVES_IN_THE_GAME]) {
    const all: Run[] = [];
    for (let s = 1; s <= runs; s++) all.push(play(s, mistakes, lives));
    const total: Record<string, number> = {};
    let minutes = 0;
    let offered = 0;
    for (const r of all) {
        minutes += r.time / 60;
        offered += r.offered;
        for (const k of Object.keys(r.powers)) total[k] = (total[k] ?? 0) + r.powers[k];
    }
    const perMin = Object.keys(total).sort().map((k) => `${k} ${(total[k] / minutes).toFixed(2)}`).join(', ');
    console.log(`lives ${lives}, mistakes ${mistakes}: time median ${median(all.map((r) => r.time)).toFixed(0)}s`
        + `, score median ${median(all.map((r) => r.score))}, level median ${median(all.map((r) => r.level))}`
        + ` | offered ${(offered / minutes).toFixed(2)}/min, taken per min: ${perMin}`);
}
