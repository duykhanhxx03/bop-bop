/**
 * Tests for the engine-free game logic (assets/scripts/core): physics, fairness, the first tricks.
 * Run: npx -y tsx --test tests/*.test.ts
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AIR_OBSTACLES, EntityDef, GROUND_OBSTACLES, PLAYER_AIR_HITBOXES } from '../assets/scripts/core/Catalog';
import { jumpProfile, OPENER_NAMES } from '../assets/scripts/core/Director';
import { advance, Entity, isSolid, makeEntity } from '../assets/scripts/core/Entity';
import { OBSTACLE_BOTTOM_Y, PLAYER, SCREEN_W, SPEED, STAGE, TRICKS } from '../assets/scripts/core/GameConfig';
import { hitboxesOverlap, rect } from '../assets/scripts/core/Geometry';
import { Player, PLAYER_GROUND_TOP, PlayerState } from '../assets/scripts/core/Player';
import { Rng } from '../assets/scripts/core/Random';
import { cruiseSpeed, Phase, tempoFor, World } from '../assets/scripts/core/World';
import { botRun, clearPresses, DT, meets, survives } from './bot';


/** Jumps holding the key for `hold` seconds; returns the peak height and air time. */
function jump(hold: number, tempo = 1, dt = DT): { height: number; airTime: number } {
    const p = new Player();
    p.run();
    p.pressJump();
    let minY = p.y;
    let t = 0;
    do {
        if (t >= hold) p.releaseJump();
        p.step(dt, tempo);
        minY = Math.min(minY, p.y);
        t += dt;
    } while (p.airborne && t < 10);
    return { height: PLAYER_GROUND_TOP - minY, airTime: t };
}

test('a held jump reaches about the original height (240 px)', () => {
    const { height, airTime } = jump(10);
    assert.ok(height > 235 && height < 260, `height ${height}`);
    assert.ok(airTime > 0.55 && airTime < 0.7, `air time ${airTime}`);
});

test('a tap is a real jump, a little lower and clearly shorter than a held one', () => {
    const tap = jump(0);
    const mid = jump(0.2);
    const full = jump(10);
    assert.ok(tap.height > 210 && tap.height < full.height, `tap ${tap.height}`);
    assert.ok(tap.airTime > 0.5 && tap.airTime < full.airTime - 0.08, `tap ${tap.airTime}s, held ${full.airTime}s`);
    assert.ok(tap.airTime < mid.airTime && mid.airTime <= full.airTime, `${tap.airTime} < ${mid.airTime} <= ${full.airTime}`);
    // However short the press, the hop is the same.
    assert.equal(jump(0.05).height, tap.height);
});

/**
 * How long the window is, in ms, in which pressing jump (held for `hold` seconds) clears
 * the obstacles: the time between the earliest and the latest press that work.
 */
function jumpWindow(items: { def: EntityDef; dx: number; y: number }[], speed: number, hold: number): number {
    const STEP = 6;
    const SIM_DT = 1 / 120;
    const tempo = tempoFor(speed);
    const span = Math.max(...items.map((i) => i.dx + i.def.frameW));
    let clear = 0;
    for (let ahead = 0; ahead < 900; ahead += STEP) {
        const p = new Player();
        p.run();
        p.pressJump();
        let hit = false;
        // Obstacles start `ahead` px in front of the otter's frame and pass it completely.
        for (let t = 0, x = p.x + PLAYER.frameW + ahead; !hit && x + span > p.x - 50; t += SIM_DT, x -= speed * SIM_DT) {
            if (t >= hold) p.releaseJump();
            p.step(SIM_DT, tempo);
            hit = items.some((i) => hitboxesOverlap(p.hitboxes, p.x, p.y, i.def.hitboxes, x + i.dx, i.y));
        }
        if (!hit) clear += STEP;
    }
    return (clear / speed) * 1000;
}

const onGround = (def: EntityDef, dx = 0) => ({ def, dx, y: OBSTACLE_BOTTOM_Y - def.frameH });
const TEST_SPEEDS = [SPEED.start, 700, 900, SPEED.max, SPEED.max * STAGE.rushSpeedScale];

test('a tap clears any single obstacle at any speed, with time to spare', () => {
    const singles = [...GROUND_OBSTACLES.map((d) => [onGround(d)]), ...AIR_OBSTACLES.map((d) => [{ def: d, dx: 0, y: STAGE.beeLowY }])];
    let worst = Infinity;
    for (const items of singles) {
        for (const speed of TEST_SPEEDS) {
            const tap = jumpWindow(items, speed, 0);
            worst = Math.min(worst, tap);
            assert.ok(tap >= 90, `${items[0].def.id} at ${speed} px/s: a tap has only ${Math.round(tap)} ms`);
            assert.ok(jumpWindow(items, speed, 10) > tap, `${items[0].def.id} at ${speed}: holding should be more forgiving`);
        }
    }
    console.log(`    tightest tap window: ${Math.round(worst)} ms`);
});

test('a tap clears the clusters at the speeds they appear', () => {
    const pairable = GROUND_OBSTACLES.filter((d) => d.frameH <= 75);
    const small = GROUND_OBSTACLES.filter((d) => d.frameH <= 60);
    let worst = Infinity;
    for (const a of pairable) {
        for (const b of pairable) {
            worst = Math.min(worst, jumpWindow([onGround(a), onGround(b, a.frameW - 4)], STAGE.pairMinSpeed, 0));
        }
    }
    for (const a of small) {
        const w = a.frameW - 4;
        worst = Math.min(worst, jumpWindow([onGround(a), onGround(a, w), onGround(a, 2 * w)], STAGE.tripleMinSpeed, 0));
    }
    assert.ok(worst >= 70, `tightest cluster leaves a tap ${Math.round(worst)} ms`);
    console.log(`    tightest tap window on a cluster: ${Math.round(worst)} ms`);
});

test('the arc does not depend on the frame rate', () => {
    const a = jump(10, 1, 1 / 30);
    const b = jump(10, 1, 1 / 144);
    assert.ok(Math.abs(a.height - b.height) < 1, `${a.height} vs ${b.height}`);
    // Exactly the same position at the same moment, held or tapped, at 30, 60 or 240 FPS.
    for (const hold of [10, 0]) {
        const at = [30, 60, 240].map((fps) => {
            const p = new Player();
            p.run();
            p.pressJump();
            for (let i = 0; i < fps * 0.4; i++) {
                if (i / fps >= hold) p.releaseJump();
                p.step(1 / fps, 1.3);
            }
            return p.y;
        });
        assert.ok(Math.abs(at[0] - at[1]) < 0.01 && Math.abs(at[1] - at[2]) < 0.01, `y after 0.4 s: ${at}`);
    }
});

test('tempo shortens the jump in time but keeps its height', () => {
    const slow = jump(10, 1);
    const fast = jump(10, tempoFor(SPEED.max));
    assert.ok(Math.abs(slow.height - fast.height) < 8, `${slow.height} vs ${fast.height}`);
    assert.ok(fast.airTime < slow.airTime * 0.8, `${fast.airTime} vs ${slow.airTime}`);
    // The jump gets longer with speed, but less than the speed does.
    const lengthRatio = (fast.airTime * SPEED.max) / (slow.airTime * SPEED.start);
    assert.ok(lengthRatio > 1.2 && lengthRatio < SPEED.max / SPEED.start, `length ratio ${lengthRatio}`);
});

test('DOWN in the air dives back to the ground sooner', () => {
    const p = new Player();
    p.run();
    p.pressJump();
    for (let i = 0; i < 10; i++) p.step(DT);
    p.pressDown();
    let frames = 0;
    let dived = false;
    while (p.airborne && frames < 600) { dived = p.step(DT).dived || dived; frames++; }
    assert.ok(frames * DT < 0.2, `dive took ${frames * DT}s`);
    assert.ok(dived);
});

test('a jump pressed just before landing is buffered', () => {
    const p = new Player();
    p.run();
    p.pressJump();
    p.releaseJump();
    while (!(p.state === PlayerState.Fall && PLAYER_GROUND_TOP - p.y < 20)) p.step(DT);
    p.pressJump();
    let jumpedAgain = false;
    for (let i = 0; i < 12; i++) jumpedAgain = p.step(DT).jumped || jumpedAgain;
    assert.ok(jumpedAgain);
});

test('hitboxes overlap only when boxes intersect (edges do not count)', () => {
    const a = [rect(0, 0, 10, 10)];
    assert.ok(hitboxesOverlap(a, 0, 0, a, 5, 5));
    assert.ok(!hitboxesOverlap(a, 0, 0, a, 10, 0));
    assert.ok(!hitboxesOverlap(PLAYER_AIR_HITBOXES, 0, 0, a, 300, 300));
});

test('cruise speed climbs quickly at first and levels off below the maximum', () => {
    assert.equal(cruiseSpeed(0), SPEED.start);
    const early = cruiseSpeed(20000) - cruiseSpeed(0);
    const late = cruiseSpeed(220000) - cruiseSpeed(200000);
    assert.ok(early > late * 5, `early ${early}, late ${late}`);
    assert.ok(cruiseSpeed(1e9) <= SPEED.max);
});

test('a crash brakes the world, then the run is over', () => {
    const w = new World(new Rng(3));
    w.start();
    const seen: string[] = [];
    for (let i = 0; i < 60 * 30 && w.phase !== Phase.Over; i++) {
        for (const e of w.step(DT)) if (e.type === 'crash' || e.type === 'gameOver') seen.push(e.type);
    }
    assert.deepEqual(seen, ['crash', 'gameOver']);
    assert.equal(w.speed, 0);
    // The otter tumbled, bounced and now lies on the ground, on the screen.
    assert.ok(w.player.resting);
    assert.equal(w.player.y, PLAYER_GROUND_TOP);
});

test('things spawn beyond the right edge of a wide screen', () => {
    const w = new World(new Rng(5));
    w.setViewWidth(2400);
    w.start();
    assert.ok(w.player.x > 300);
    let firstX = 0;
    for (let i = 0; i < 600 && !firstX; i++) {
        w.step(DT);
        firstX = w.obstacles[0]?.x ?? w.pickups[0]?.x ?? 0;
    }
    assert.ok(firstX >= 2400 - SPEED.max * DT, `first entity at ${firstX}`);
});

// ---- Fairness: a bot must be able to survive everything the director writes ------------

test('every scene can be cleared: the bot survives 4 minutes on 30 seeds', () => {
    const failures: string[] = [];
    const levels: number[] = [];
    const scores: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
        const r = botRun(seed, 240);
        levels.push(r.level);
        scores.push(r.score);
        if (!r.survived) failures.push(`seed ${seed}: crashed at ${r.time.toFixed(1)}s, score ${r.score}, level ${r.level}`);
    }
    assert.deepEqual(failures, []);
    console.log(`    levels after 4 min: ${Math.min(...levels)}..${Math.max(...levels)}, scores: ${Math.min(...scores)}..${Math.max(...scores)}`);
});

test('tapping is enough: a bot that never holds the key survives too', () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 30; seed++) {
        const r = botRun(seed, 240, SCREEN_W, [0]);
        if (!r.survived) failures.push(`seed ${seed}: crashed at ${r.time.toFixed(1)}s, score ${r.score}, level ${r.level}`);
    }
    assert.deepEqual(failures, []);
});

test('the same holds on a very wide screen', () => {
    for (let seed = 1; seed <= 8; seed++) {
        const r = botRun(seed, 180, 2600);
        assert.ok(r.survived, `seed ${seed}: crashed at ${r.time.toFixed(1)}s, level ${r.level}`);
    }
});

test('a run goes through the script: levels, a swarm, a rush, bonus time, pickups', () => {
    const r = botRun(7, 120);
    assert.ok(r.survived);
    for (const type of ['levelUp', 'banner', 'rush', 'bonus', 'pickup']) assert.ok(r.events.has(type), `no ${type} event`);
    assert.ok(r.level >= 4, `level ${r.level}`);
    assert.ok(r.pickups >= 30, `pickups ${r.pickups}`);
    assert.ok(r.maxSpeed > SPEED.start * STAGE.rushSpeedScale, `max speed ${r.maxSpeed}`);
    console.log(`    after 2 min: level ${r.level}, score ${r.score}, ${r.pickups} pickups, top speed ${Math.round(r.maxSpeed)}`);
});

// ---- Tricks: each must fool a habit, and be fair to whoever knows it ---------------------

const SHROOMS = GROUND_OBSTACLES.filter((d) => d.id.startsWith('shroom') && d.frameH <= 75);

test('a hopping mushroom: run under it and live, jump as usual and meet it in the air', () => {
    let fooled = Infinity;
    for (const def of SHROOMS) {
        for (const speed of TEST_SPEEDS) {
            const y = OBSTACLE_BOTTOM_Y - def.frameH;
            assert.ok(!meets(makeEntity(1, def, 0, y, 'hopper'), speed, null), `${def.id} at ${speed}: running under it hits`);
            // Every press that would clear the honest mushroom...
            const habit = clearPresses(() => makeEntity(1, def, 0, y), speed);
            const hits = habit.filter((ahead) => meets(makeEntity(1, def, 0, y, 'hopper'), speed, ahead)).length;
            fooled = Math.min(fooled, hits / habit.length);
        }
    }
    assert.ok(fooled >= 0.9, `only ${Math.round(fooled * 100)}% of the usual jumps meet the hopper`);
    console.log(`    usual jumps that meet a hopper: at least ${Math.round(fooled * 100)}%`);
});

test('a diving bee: staying down is fatal, and there is time to see the dive and tap', () => {
    const def = AIR_OBSTACLES[0];
    let tightest = Infinity;
    for (const speed of TEST_SPEEDS) {
        const make = () => makeEntity(1, def, 0, TRICKS.diveHighY, 'diver');
        assert.ok(meets(make(), speed, null), `at ${speed}: the diver misses an otter that stays down`);
        // The honest high bee it imitates is harmless from the ground.
        assert.ok(!meets(makeEntity(1, def, 0, TRICKS.diveHighY), speed, null));
        const presses = clearPresses(make, speed);
        assert.ok(presses.length * 6 / speed * 1000 >= 90, `at ${speed}: a tap has ${presses.length * 6 / speed * 1000} ms`);
        // From the first sign of the dive to the last moment a tap still works.
        const lastPress = (presses[0] + PLAYER.frameW - 183) / speed;
        tightest = Math.min(tightest, TRICKS.diveStart - lastPress);
    }
    assert.ok(tightest >= 0.45, `only ${tightest.toFixed(2)} s to react to a dive`);
    console.log(`    time to react to a dive: at least ${tightest.toFixed(2)} s`);
});

test('a mirage hurts nobody; a runaway gem gets caught in the end and pays well', () => {
    for (const def of GROUND_OBSTACLES) {
        assert.ok(!meets(makeEntity(1, def, 0, OBSTACLE_BOTTOM_Y - def.frameH, 'ghost'), SPEED.start, null));
    }
    const w = new World(new Rng(4));
    w.start({ run: 2, opener: OPENER_NAMES.indexOf('runner'), themes: [] });
    const gags: string[] = [];
    let paid = 0;
    // This run opens with a runaway gem.
    for (let t = 0, releaseAt = Infinity; t < 30 && w.running; t += DT) {
        if (t >= releaseAt) { w.player.releaseJump(); releaseAt = Infinity; }
        if (w.player.state === PlayerState.Run && !survives(w, null, 0.4) && survives(w, 0, 1.2)) {
            w.player.pressJump();
            releaseAt = t;
        }
        for (const e of w.step(DT)) {
            if (e.type === 'gag') gags.push(e.kind);
            if (e.type === 'pickup' && e.entity.trick === 'runner') paid = e.points;
        }
    }
    assert.deepEqual(gags.filter((g) => g === 'flee' || g === 'tired').slice(0, 2), ['flee', 'tired']);
    assert.equal(paid, TRICKS.runnerPoints);
});

test('the tricks all turn up in a long run', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 4; seed++) {
        const world = new World(new Rng(seed));
        world.start();
        for (let t = 0, releaseAt = Infinity; t < 200 && world.running; t += DT) {
            if (t >= releaseAt) { world.player.releaseJump(); releaseAt = Infinity; }
            if (world.player.state === PlayerState.Run && !survives(world, null, 0.4) && survives(world, 0, 1.2)) {
                world.player.pressJump();
                releaseAt = t;
            }
            for (const e of world.step(DT)) if (e.type === 'gag') seen.add(e.kind);
            for (const o of world.obstacles) if (o.trick) seen.add(o.trick);
        }
    }
    const all = [
        'hop', 'dive', 'flee', 'tired', 'dash', 'stall', 'go', 'pop', 'uturn', 'back',
        'ghost', 'hopper', 'diver', 'dasher', 'staller', 'sprout', 'cursed', 'boomerang',
    ];
    assert.deepEqual(all.filter((what) => !seen.has(what)), []);
});

test('jump profile matches the player physics', () => {
    const profile = jumpProfile(1);
    const measured = jump(10, 1, 1 / 240);
    assert.ok(Math.abs(profile.apexRise - measured.height) < 2);
    assert.ok(Math.abs(profile.airTime - measured.airTime) < 0.02);
});
