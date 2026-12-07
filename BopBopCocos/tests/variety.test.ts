/**
 * Tests for what keeps a run from feeling like the previous one: openers and themes that
 * change every run, the second set of tricks, stomping, close calls and the moon.
 * Run: npx -y tsx --test tests/*.test.ts
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bag, deal } from '../assets/scripts/core/Bag';
import { AIR_OBSTACLES, COINS, EntityDef, GROUND_OBSTACLES, powerDef, PowerId } from '../assets/scripts/core/Catalog';
import {
    FIRST_OPENER, JOKE_OPENERS, OPENER_NAMES, PITY_OPENER, RunSetup, THEME_TITLES,
} from '../assets/scripts/core/Director';
import { advance, Entity, Gag, isSolid, makeEntity, Trick } from '../assets/scripts/core/Entity';
import { LIVES, MODS, OBSTACLE_BOTTOM_Y, PLAYER, POWERS, SCORE, SCREEN_W, SPEED, STAGE, STOMP, TRICKS } from '../assets/scripts/core/GameConfig';
import { hitboxesOverlap } from '../assets/scripts/core/Geometry';
import { Player, PLAYER_GROUND_TOP, PlayerState } from '../assets/scripts/core/Player';
import { Rng } from '../assets/scripts/core/Random';
import { tempoFor, World, WorldEvent } from '../assets/scripts/core/World';
import { botRun, DT, HOLDS, LIVES_IN_THE_GAME } from './bot';

const SPEEDS = [SPEED.start, 700, 900, SPEED.max, SPEED.max * STAGE.rushSpeedScale];
const SHROOMS = GROUND_OBSTACLES.filter((d) => d.id.startsWith('shroom') && d.frameH <= 75);
const PLANTS = GROUND_OBSTACLES.filter((d) => d.id.startsWith('plant'));
const BEE = AIR_OBSTACLES[0];
const onGround = (def: EntityDef, trick?: Trick): Entity => makeEntity(1, def, 0, OBSTACLE_BOTTOM_Y - def.frameH, trick);
const themesFrom = (first: number): number[] => [first, ...THEME_TITLES.map((_, i) => i).filter((i) => i !== first)];

// ---- No two runs start alike ---------------------------------------------------------

/** What a player sees in the first seconds of a run: tricks, words, modifiers. */
function opening(setup: RunSetup, seed = 3): string {
    const world = new World(new Rng(seed));
    world.start(setup);
    const seen: string[] = [];
    const known = new Set<number>();
    for (let t = 0; t < 7; t += DT) {
        for (const e of world.step(DT)) {
            if (e.type === 'banner') seen.push(e.text);
            if (e.type === 'mod' && e.on) seen.push(e.mod);
        }
        for (const o of [...world.obstacles, ...world.pickups]) {
            if (known.has(o.id) || known.size >= 5) continue;
            known.add(o.id);
            seen.push(o.trick ?? (o.def.kind === 'air' ? `bee${o.y}` : o.def.kind));
        }
        // The otter is not playing: it is only here to look.
        world.obstacles.forEach((o) => { o.squashed = true; });
    }
    return seen.join(' ');
}

test('a shuffle bag deals everything once before anything twice, and never the same twice in a row', () => {
    const rng = new Rng(11);
    const size = JOKE_OPENERS.length;
    let bag: Bag | undefined;
    const dealt: number[] = [];
    for (let i = 0; i < size * 40; i++) {
        // Saved and loaded between runs, as the game does.
        const r = deal(bag && JSON.parse(JSON.stringify(bag)), size, rng);
        bag = r.bag;
        dealt.push(r.value);
    }
    for (let i = 0; i < dealt.length; i += size) assert.equal(new Set(dealt.slice(i, i + size)).size, size);
    for (let i = 1; i < dealt.length; i++) assert.notEqual(dealt[i], dealt[i - 1]);
    // The order changes from one bag to the next.
    assert.notDeepEqual(dealt.slice(0, size), dealt.slice(size, 2 * size));
    // A save from another version (other size, rubbish) is dealt from all the same.
    for (const broken of [{ left: [99, -1, 2.5], last: 3 }, { left: [1, 1, 2], last: 0 }, { left: 'x', last: null }, null, 7]) {
        const r = deal(broken as unknown as Bag, 4, rng);
        assert.ok(Number.isInteger(r.value) && r.value >= 0 && r.value < 4);
        assert.equal(r.bag.left.length, 3);
    }
});

test('every opener starts the run in its own way', () => {
    const openings = OPENER_NAMES.map((_, i) => opening({ run: 2, opener: i, themes: [] }));
    assert.equal(new Set(openings).size, OPENER_NAMES.length, openings.join('\n'));
    // A very first run starts with no joke at all, whatever was drawn.
    for (const i of JOKE_OPENERS) assert.equal(opening({ run: 1, opener: i, themes: [] }), openings[FIRST_OPENER]);
    assert.ok(JOKE_OPENERS.length >= 15);
    assert.ok(!JOKE_OPENERS.includes(PITY_OPENER) && !JOKE_OPENERS.includes(FIRST_OPENER));
});

test('every opener can be passed by tapping, and by holding', () => {
    const failures: string[] = [];
    for (let i = 0; i < OPENER_NAMES.length; i++) {
        for (let seed = 1; seed <= 4; seed++) {
            for (const holds of [HOLDS, [0]]) {
                const r = botRun(seed, 30, seed % 2 ? SCREEN_W : 2600, holds, { run: 2, opener: i, themes: themesFrom(seed) });
                if (!r.survived) failures.push(`${OPENER_NAMES[i]}, seed ${seed}, ${holds.length > 1 ? 'hold' : 'tap'}: crashed at ${r.time.toFixed(1)} s`);
            }
        }
    }
    assert.deepEqual(failures, []);
});

test('level 2 is whichever theme the run was dealt, and every theme can be passed', () => {
    const failures: string[] = [];
    for (let theme = 0; theme < THEME_TITLES.length; theme++) {
        for (let seed = 1; seed <= 3; seed++) {
            for (const holds of [HOLDS, [0]]) {
                const r = botRun(seed, 75, SCREEN_W, holds, { run: 3, opener: JOKE_OPENERS[seed], themes: themesFrom(theme) });
                if (!r.survived) failures.push(`${THEME_TITLES[theme]}, seed ${seed}: crashed at ${r.time.toFixed(1)} s`);
                const titles = r.log.filter((l) => l.startsWith('LEVEL'));
                assert.equal(titles[0], `LEVEL 2: ${THEME_TITLES[theme]}`);
                assert.ok(titles.length >= 2, `${THEME_TITLES[theme]}: still on level 2 after 75 s`);
            }
        }
    }
    assert.deepEqual(failures, []);
});

test('the themed levels switch their modifier on, and off again before the next', () => {
    const mods: Record<string, string> = { 'MIRROR WORLD': 'mirror', 'MOON WALK': 'moon', 'LIGHTS OUT': 'fog', 'UPSIDE DOWN': 'flip' };
    for (const [title, mod] of Object.entries(mods)) {
        const r = botRun(2, 80, SCREEN_W, HOLDS, { run: 3, opener: JOKE_OPENERS[0], themes: themesFrom(THEME_TITLES.indexOf(title)) });
        const from = r.log.indexOf(`LEVEL 2: ${title}`);
        const next = r.log.findIndex((l) => l.startsWith('LEVEL 3'));
        assert.ok(from >= 0 && next > from, `${title}: ${r.log.join(' | ')}`);
        const during = r.log.slice(from, next);
        assert.ok(during.includes(`+${mod}`) && during.includes(`-${mod}`), `${title}: ${during.join(' | ')}`);
    }
});

// ---- The second set of tricks ----------------------------------------------------------

const SIM_DT = 1 / 120;
const PRESS_STEP = 1 / 120;

interface Pass {
    hit: boolean;
    /** When each gag happened, seconds. */
    gags: Partial<Record<Gag, number>>;
}

/** Runs the otter past one entity for a while; it taps at `pressAt` seconds (null: never). */
function pass(e: Entity, speed: number, pressAt: number | null, seconds = 6.5): Pass {
    const p = new Player();
    p.run();
    const tempo = tempoFor(speed);
    e.x = p.x + PLAYER.frameW + 1400;
    const gags: Partial<Record<Gag, number>> = {};
    let pressed = false;
    for (let t = 0; t < seconds; t += SIM_DT) {
        if (!pressed && pressAt !== null && t >= pressAt) {
            p.pressJump();
            p.releaseJump();
            pressed = true;
        }
        p.step(SIM_DT, tempo, speed / SPEED.start);
        const gag = advance(e, speed * SIM_DT, SIM_DT, p.x, speed);
        if (gag) gags[gag] = t;
        if (isSolid(e) && hitboxesOverlap(p.hitboxes, p.x, p.y, e.def.hitboxes, e.x, e.y)) return { hit: true, gags };
    }
    return { hit: false, gags };
}

/** The moments at which a tap gets the otter past the entity. */
function clearTimes(make: () => Entity, speed: number): number[] {
    const times: number[] = [];
    for (let t = 0; t < 6; t += PRESS_STEP) if (!pass(make(), speed, t).hit) times.push(t);
    return times;
}

const windowMs = (times: number[]): number => times.length * PRESS_STEP * 1000;

test('a charging mushroom: the usual jump is too late, an early one clears it', () => {
    let fooled = 1;
    let tightest = Infinity;
    let react = Infinity;
    for (const def of SHROOMS) {
        for (const speed of SPEEDS) {
            const habit = clearTimes(() => onGround(def), speed);
            const hits = habit.filter((t) => pass(onGround(def, 'dasher'), speed, t).hit).length;
            fooled = Math.min(fooled, hits / habit.length);
            const clear = clearTimes(() => onGround(def, 'dasher'), speed);
            tightest = Math.min(tightest, windowMs(clear));
            // From the moment it starts charging to the last tap that still works.
            react = Math.min(react, clear[clear.length - 1] - pass(onGround(def, 'dasher'), speed, null).gags.dash!);
        }
    }
    console.log(`    usual jumps it catches: ${Math.round(fooled * 100)}%, tap window ${Math.round(tightest)} ms, ${react.toFixed(2)} s to react`);
    assert.ok(fooled >= 0.9);
    assert.ok(tightest >= 90);
    assert.ok(react >= 0.3);
});

test('a stalling mushroom: the usual jump comes down in front of it, a patient one clears it', () => {
    let fooled = 1;
    let tightest = Infinity;
    for (const def of SHROOMS) {
        for (const speed of SPEEDS) {
            const habit = clearTimes(() => onGround(def), speed);
            const hits = habit.filter((t) => pass(onGround(def, 'staller'), speed, t).hit).length;
            fooled = Math.min(fooled, hits / habit.length);
            tightest = Math.min(tightest, windowMs(clearTimes(() => onGround(def, 'staller'), speed)));
            const gags = pass(onGround(def, 'staller'), speed, null).gags;
            assert.ok(Math.abs(gags.go! - gags.stall! - TRICKS.stallTime) < 0.02);
        }
    }
    console.log(`    usual jumps it catches: ${Math.round(fooled * 100)}%, tap window ${Math.round(tightest)} ms`);
    assert.ok(fooled >= 0.9);
    assert.ok(tightest >= 90);
});

test('a sprout is a plant all along, and shows itself in time to jump it', () => {
    let react = Infinity;
    for (const def of PLANTS) {
        for (const speed of SPEEDS) {
            const honest = clearTimes(() => onGround(def), speed);
            const sprout = clearTimes(() => onGround(def, 'sprout'), speed);
            assert.deepEqual(sprout, honest);
            const popped = pass(onGround(def, 'sprout'), speed, null);
            assert.ok(popped.hit, 'running into the tuft hurts');
            react = Math.min(react, sprout[sprout.length - 1] - popped.gags.pop!);
        }
    }
    console.log(`    from the pop to the last tap that works: ${react.toFixed(2)} s`);
    assert.ok(react >= 0.3);
});

test('a cursed coin bites the otter that runs into it, and a tap clears it', () => {
    let tightest = Infinity;
    for (const def of COINS) {
        for (const speed of SPEEDS) {
            const make = (): Entity => makeEntity(1, def, 0, STAGE.groundCoinY, 'cursed');
            assert.ok(pass(make(), speed, null).hit);
            tightest = Math.min(tightest, windowMs(clearTimes(make, speed)));
        }
    }
    console.log(`    tap window: ${Math.round(tightest)} ms`);
    assert.ok(tightest >= 90);
});

test('a boomerang bee flies over, comes back from behind, and a tap after its U-turn clears it', () => {
    let tightest = Infinity;
    for (const speed of SPEEDS) {
        const make = (): Entity => makeEntity(1, BEE, 0, TRICKS.boomerangY, 'boomerang');
        const idle = pass(make(), speed, null);
        assert.ok(idle.hit, `at ${speed}: it misses an otter that keeps running`);
        // On its way in it is as harmless as any high bee: it is the way back that hurts.
        assert.ok(idle.gags.back !== undefined && idle.gags.uturn !== undefined);
        const clear = clearTimes(make, speed);
        tightest = Math.min(tightest, windowMs(clear));
        // The taps that work all come after the U-turn: there is something to react to.
        assert.ok(clear[0] > idle.gags.uturn!, `at ${speed}: jump at ${clear[0].toFixed(2)}, U-turn at ${idle.gags.uturn!.toFixed(2)}`);
        const e = make();
        assert.ok(!pass(e, speed, clear[Math.floor(clear.length / 2)], 12).hit && e.x > SCREEN_W, 'it leaves on the right');
    }
    console.log(`    tap window: ${Math.round(tightest)} ms`);
    assert.ok(tightest >= 90);
});

// ---- Stomping, close calls ----------------------------------------------------------------

interface Try {
    events: WorldEvent[];
    world: World;
}

/** A world up to speed, with nothing of the script in the way. */
function emptyWorld(): World {
    const world = new World(new Rng(1));
    world.start({ run: 1, opener: 0, themes: [] });
    for (let t = 0; t < 1.2; t += DT) world.step(DT);
    assert.ok(world.speed >= SPEED.start);
    assert.equal(world.obstacles.length, 0);
    return world;
}

/**
 * One otter, one thing in its way `ahead` px in front of it. It jumps at once (held for
 * `hold` seconds), and dives after `diveAt` seconds (null: never).
 */
function attempt(make: (id: number) => Entity, ahead: number, diveAt: number | null, hold = 10, seconds = 1.6): Try {
    const world = emptyWorld();
    const e = make(1000);
    e.x = world.player.x + PLAYER.frameW + ahead;
    world.obstacles.push(e);
    world.player.pressJump();
    const events: WorldEvent[] = [];
    let dived = false;
    for (let t = 0; t < seconds && world.running; t += DT) {
        if (t >= hold) world.player.releaseJump();
        if (!dived && diveAt !== null && t >= diveAt) {
            world.player.pressDown();
            dived = true;
        }
        events.push(...world.step(DT));
    }
    return { events, world };
}

const types = (t: Try): string[] => t.events.map((e) => e.type);

test('diving onto any obstacle squashes it and bounces the otter', () => {
    const big = GROUND_OBSTACLES.find((d) => d.id === 'shroom_big')!;
    let stomps = 0;
    let tries = 0;
    for (let ahead = 60; ahead <= 420; ahead += 20) {
        for (let diveAt = 0.1; diveAt <= 0.5; diveAt += 0.04) {
            tries++;
            const r = attempt((id) => makeEntity(id, big, 0, OBSTACLE_BOTTOM_Y - big.frameH), ahead, diveAt);
            const stomp = r.events.find((e) => e.type === 'stomp');
            if (!stomp || stomp.type !== 'stomp') continue;
            stomps++;
            assert.ok(r.world.running, 'a stomp is never a crash');
            assert.ok(stomp.entity.squashed && !isSolid(stomp.entity));
            assert.equal(stomp.points, STOMP.points);
            assert.equal(stomp.combo, 1);
        }
    }
    console.log(`    dives that land on the mushroom: ${stomps} of ${tries}`);
    assert.ok(stomps >= tries * 0.12, `only ${stomps} of ${tries}`);

    // Every plant can be stomped just the same: the rule has no exceptions.
    for (const plant of PLANTS) {
        let flat = 0;
        for (let ahead = 60; ahead <= 420; ahead += 20) {
            for (let diveAt = 0.1; diveAt <= 0.5; diveAt += 0.04) {
                const r = attempt((id) => makeEntity(id, plant, 0, OBSTACLE_BOTTOM_Y - plant.frameH), ahead, diveAt);
                if (!types(r).includes('stomp')) continue;
                flat++;
                assert.ok(r.world.running, 'a stomp is never a crash');
            }
        }
        assert.ok(flat >= tries * 0.08, `${plant.id}: only ${flat} of ${tries} dives land on it`);
    }
    // A bee can be stomped too; a cursed coin cannot.
    let bees = 0;
    for (let ahead = 60; ahead <= 420; ahead += 20) {
        for (let diveAt = 0.1; diveAt <= 0.5; diveAt += 0.04) {
            if (types(attempt((id) => makeEntity(id, BEE, 0, STAGE.beeLowY), ahead, diveAt)).includes('stomp')) bees++;
        }
    }
    assert.ok(bees > 0, 'no dive lands on a bee');
    for (let ahead = 60; ahead <= 420; ahead += 20) {
        const r = attempt((id) => makeEntity(id, COINS[0], 0, STAGE.groundCoinY, 'cursed'), ahead, 0.3);
        assert.ok(!types(r).includes('stomp'));
    }
});

test('running or falling into the side of a mushroom is still a crash, diving or not', () => {
    const big = GROUND_OBSTACLES.find((d) => d.id === 'shroom_big')!;
    const make = (id: number): Entity => makeEntity(id, big, 0, OBSTACLE_BOTTOM_Y - big.frameH);
    // A dive that comes down just in front of it.
    const short = attempt(make, 520, 0.12);
    assert.ok(types(short).includes('crash') && !types(short).includes('stomp'), types(short).join(','));
    // Falling onto it without diving.
    let crashes = 0;
    for (let ahead = 200; ahead <= 700; ahead += 20) {
        const r = attempt(make, ahead, null, 0);
        assert.ok(!types(r).includes('stomp'));
        if (types(r).includes('crash')) crashes++;
    }
    assert.ok(crashes > 0);
});

test('a second press in the air is a second jump, once per flight; just above the ground it is the next jump', () => {
    /** Presses at each of `times`, and reports the jumps and the highest point until the otter runs again. */
    const flight = (times: number[]): { jumps: number; airJumps: number; rise: number } => {
        const world = emptyWorld();
        let jumps = 0;
        let airJumps = 0;
        let top = world.player.y;
        for (let t = 0; t < 2.2; t += DT) {
            if (times.some((at) => t >= at && t < at + DT)) {
                world.player.tap();
                world.player.releaseJump();
            }
            for (const e of world.step(DT)) {
                if (e.type !== 'jump') continue;
                jumps++;
                if (e.air) airJumps++;
            }
            top = Math.min(top, world.player.y);
        }
        return { jumps, airJumps, rise: Math.round(PLAYER_GROUND_TOP - top) };
    };
    const single = flight([0]);
    const double = flight([0, 0.2]);
    assert.deepEqual([single.jumps, single.airJumps], [1, 0]);
    assert.deepEqual([double.jumps, double.airJumps], [2, 1]);
    assert.ok(double.rise > single.rise + 40, `one jump rises ${single.rise}, two rise ${double.rise}`);
    // A third press in the same flight is not a third jump in the air.
    assert.equal(flight([0, 0.2, 0.35]).airJumps, 1);
    // Some later moment is close enough to the ground for the press to be the next jump from the ground.
    let fromGround = 0;
    for (let gap = 0.25; gap < 0.9; gap += DT) {
        const r = flight([0, gap]);
        if (r.jumps === 2 && r.airJumps === 0) fromGround++;
    }
    assert.ok(fromGround >= 1, 'no press just above the ground became the next jump');
});

test('a bounce reaches the gems no jump can reach, and a second stomp in the air doubles the points', () => {
    // No jump, on the earth or on the moon, gets to the height of the sky gems.
    for (const moon of [false, true]) {
        const p = new Player();
        p.run();
        p.moon = moon;
        p.pressJump();
        let top = p.y;
        for (let t = 0; t < 3 && (t === 0 || p.airborne); t += DT) {
            p.step(DT, 1);
            top = Math.min(top, p.y);
        }
        const highestBox = Math.min(...p.hitboxes.map((b) => b.y));
        assert.ok(top + highestBox > STOMP.skyGemY + 48 + 20, `${moon ? 'moon' : 'earth'}: a jump reaches y ${Math.round(top + highestBox)}`);
    }

    // The stomp opener: a tip, then mushrooms with gems above them.
    let best = 0;
    let stomped = 0;
    let paid = 0;
    for (let lead = 0.2; lead <= 0.5; lead += 0.02) {
        for (let diveAfter = 0.12; diveAfter <= 0.4; diveAfter += 0.04) {
            const world = new World(new Rng(5));
            world.start({ run: 2, opener: OPENER_NAMES.indexOf('stomp'), themes: [] });
            let gems = 0;
            let jumpedAt = -1;
            let done = false;
            for (let t = 0; t < 9 && world.running && !done; t += DT) {
                const shroom = world.obstacles.find((o) => !o.squashed && o.def.id.startsWith('shroom'));
                const away = shroom ? (shroom.x - (world.player.x + 183)) / world.speed : Infinity;
                if (jumpedAt < 0 && away < lead) {
                    world.player.pressJump();
                    jumpedAt = t;
                }
                if (jumpedAt >= 0 && t >= jumpedAt + diveAfter && world.player.state !== PlayerState.Dive && gems === 0 && stomped >= 0) {
                    if (!world.obstacles.some((o) => o.squashed)) world.player.pressDown();
                }
                for (const e of world.step(DT)) {
                    if (e.type === 'stomp') { stomped++; paid = e.points; }
                    if (e.type === 'pickup' && e.entity.def.kind === 'gem') gems++;
                    if (e.type === 'land' && world.obstacles.some((o) => o.squashed)) done = true;
                }
            }
            best = Math.max(best, gems);
        }
    }
    console.log(`    timings that stomp: ${stomped}, most sky gems from one bounce: ${best}`);
    assert.ok(stomped >= 10);
    assert.equal(paid, STOMP.points);
    assert.ok(best >= 2, `a bounce collects ${best} sky gems at best`);

    // Two mushrooms a bounce apart: the second stomp of the same flight pays double.
    const big = GROUND_OBSTACLES.find((d) => d.id === 'shroom_big')!;
    let doubles = 0;
    for (let ahead = 100; ahead <= 300 && !doubles; ahead += 20) {
        for (let apart = 200; apart <= 700 && !doubles; apart += 20) {
            const world = emptyWorld();
            for (const [i, dx] of [ahead, ahead + apart].entries()) {
                const e = makeEntity(1000 + i, big, world.player.x + PLAYER.frameW + dx, OBSTACLE_BOTTOM_Y - big.frameH);
                world.obstacles.push(e);
            }
            world.player.pressJump();
            const combos: number[] = [];
            const points: number[] = [];
            for (let t = 0; t < 2 && world.running; t += DT) {
                // Dive whenever a mushroom is right below.
                const below = world.obstacles.some((o) => !o.squashed && o.x < world.player.x + 150 && o.x + o.def.frameW > world.player.x + 80);
                if (below && world.player.airborne) world.player.pressDown();
                for (const e of world.step(DT)) {
                    if (e.type === 'stomp') { combos.push(e.combo); points.push(e.points); }
                }
            }
            if (combos.length === 2) {
                assert.deepEqual(combos, [1, 2]);
                assert.deepEqual(points, [STOMP.points, STOMP.points * 2]);
                doubles++;
            }
        }
    }
    assert.ok(doubles > 0, 'no double stomp found');
});

test('a jump that clears an obstacle by a whisker pays a close call, once, and a crash pays nothing', () => {
    const def = GROUND_OBSTACLES.find((d) => d.id === 'plantred_big')!;
    const make = (id: number): Entity => makeEntity(id, def, 0, OBSTACLE_BOTTOM_Y - def.frameH);
    let close = 0;
    let clean = 0;
    let crashes = 0;
    for (let ahead = 0; ahead <= 500; ahead += 4) {
        const r = attempt(make, ahead, null, 0);
        const kinds = types(r);
        const paid = r.events.filter((e) => e.type === 'close');
        if (kinds.includes('crash')) {
            crashes++;
            assert.equal(paid.length, 0, 'a crash paid a close call');
        } else if (paid.length) {
            close++;
            assert.equal(paid.length, 1);
            assert.ok(paid[0].type === 'close' && paid[0].points === SCORE.close);
        } else {
            clean++;
        }
    }
    console.log(`    of the taps that clear it: ${close} close calls, ${clean} clean`);
    assert.ok(crashes > 0 && close > 0 && clean > 0, `${crashes} crashes, ${close} close, ${clean} clean`);
    // Running under a high bee is no feat.
    const world = emptyWorld();
    world.obstacles.push(makeEntity(1000, BEE, world.player.x + 400, STAGE.beeHighY[0]));
    const events: WorldEvent[] = [];
    for (let t = 0; t < 1.5; t += DT) events.push(...world.step(DT));
    assert.ok(world.running && !events.some((e) => e.type === 'close'));
});

// ---- The moon -----------------------------------------------------------------------------

test('on the moon a jump is longer and about as high, and the change waits for the otter to land', () => {
    const fly = (moon: boolean): { height: number; airTime: number } => {
        const p = new Player();
        p.run();
        p.moon = moon;
        p.pressJump();
        p.releaseJump();
        let top = p.y;
        let t = 0;
        do {
            p.step(DT, 1);
            top = Math.min(top, p.y);
            t += DT;
        } while (p.airborne);
        return { height: PLAYER_GROUND_TOP - top, airTime: t };
    };
    const earth = fly(false);
    const moon = fly(true);
    console.log(`    tap on the moon: ${Math.round(moon.height)} px in ${moon.airTime.toFixed(2)} s (earth: ${Math.round(earth.height)} px in ${earth.airTime.toFixed(2)} s)`);
    assert.ok(moon.airTime > earth.airTime * 1.25);
    assert.ok(Math.abs(moon.height - earth.height) < earth.height * 0.25);
    assert.ok(MODS.moonGravity < 1 && MODS.moonJump < 1);

    // Gravity never changes under an otter in the air.
    const world = emptyWorld();
    world.player.pressJump();
    world.step(DT);
    world.mods.moon = true;
    world.step(DT);
    assert.equal(world.player.moon, false);
    while (world.player.airborne) world.step(DT);
    world.step(DT);
    assert.equal(world.player.moon, true);
});

// ---- Lives and power-ups -------------------------------------------------------------------

const PLANT = GROUND_OBSTACLES.find((d) => d.id === 'plantred_small')!;

/** A world with nothing on the road, and the lives of the real game. */
function livesWorld(lives = LIVES_IN_THE_GAME): World {
    const world = emptyWorld();
    world.lives = lives;
    return world;
}

/** Puts a plant just ahead of the otter and runs until something other than running happens (or `seconds` pass). */
function runInto(world: World, seconds = 1.5): WorldEvent[] {
    world.obstacles.push(makeEntity(9000 + world.obstacles.length, PLANT, world.player.x + 320, OBSTACLE_BOTTOM_Y - PLANT.frameH));
    const seen: WorldEvent[] = [];
    for (let t = 0; t < seconds; t += DT) {
        const events = world.step(DT).filter((e) => ['hurt', 'crash', 'smash', 'power', 'powerEnd'].includes(e.type));
        seen.push(...events);
        if (events.length) break;
    }
    return seen;
}

/** Hands the otter a power-up, as if it had run through it. */
function give(world: World, id: PowerId): WorldEvent[] {
    const def = powerDef(id);
    world.pickups.push(makeEntity(9500 + world.pickups.length, def, world.player.x + 100, STAGE.groundCoinY));
    return world.step(DT);
}

const idle = (world: World, seconds: number): WorldEvent[] => {
    const seen: WorldEvent[] = [];
    for (let t = 0; t < seconds; t += DT) seen.push(...world.step(DT));
    return seen;
};

test('a run has three lives: two hits hurt, the third ends it, and a hit buys a moment of safety', () => {
    assert.equal(LIVES_IN_THE_GAME, 3);
    const world = livesWorld();
    const first = runInto(world);
    assert.deepEqual(first.map((e) => e.type), ['hurt']);
    assert.equal(world.lives, 2);
    assert.ok(world.running, 'the run goes on');
    assert.ok(world.hurtTime > LIVES.hurtTime - 0.1);

    // Another plant right away: the otter is still seeing stars, it does not count.
    assert.deepEqual(runInto(world, 0.9), []);
    assert.equal(world.lives, 2);

    idle(world, LIVES.hurtTime);
    world.obstacles.length = 0;
    assert.deepEqual(runInto(world).map((e) => e.type), ['hurt']);
    assert.equal(world.lives, 1);
    idle(world, LIVES.hurtTime + 0.2);
    world.obstacles.length = 0;
    assert.deepEqual(runInto(world).map((e) => e.type), ['crash']);
    assert.equal(world.lives, 0);
    assert.ok(!world.running);
});

test('a star makes the otter flatten what it runs into, for a while', () => {
    const world = livesWorld();
    const taken = give(world, 'star');
    assert.ok(taken.some((e) => e.type === 'power' && e.power === 'star'));
    assert.equal(world.pickups.length, 0);
    const before = world.score;
    const hit = runInto(world);
    assert.deepEqual(hit.map((e) => e.type), ['smash']);
    assert.equal(world.lives, LIVES_IN_THE_GAME);
    assert.ok(world.score >= before + POWERS.smash);
    // It runs out, and says so; after that a plant hurts again.
    const rest = idle(world, POWERS.star);
    assert.ok(rest.some((e) => e.type === 'powerEnd' && e.power === 'star'));
    world.obstacles.length = 0;
    assert.deepEqual(runInto(world).map((e) => e.type), ['hurt']);
});

test('a magnet brings in coins the otter would have run under; x2 doubles them', () => {
    const collect = (power: PowerId | null): number => {
        const world = livesWorld();
        if (power) give(world, power);
        const before = world.score;
        // A coin high above the road: out of reach of an otter that just runs.
        world.pickups.push(makeEntity(9900, COINS[0], world.player.x + 500, STAGE.groundCoinY - 200));
        let points = 0;
        for (let t = 0; t < 1.5; t += DT) {
            for (const e of world.step(DT)) if (e.type === 'pickup') points += e.points;
        }
        assert.ok(world.score >= before + points);
        return points;
    };
    assert.equal(collect(null), 0);
    assert.equal(collect('magnet'), SCORE.coin);

    const world = livesWorld();
    give(world, 'double');
    assert.equal(world.scale, POWERS.doubleScale);
    world.pickups.push(makeEntity(9901, COINS[0], world.player.x + 300, STAGE.groundCoinY));
    const got = idle(world, 1).find((e) => e.type === 'pickup');
    assert.ok(got && got.type === 'pickup' && got.points === SCORE.coin * POWERS.doubleScale);
});

test('a heart gives a life back, or points when none is missing; one is only offered to a hurt otter', () => {
    const hurt = livesWorld(2);
    const got = give(hurt, 'heart').find((e) => e.type === 'power');
    assert.ok(got && got.type === 'power' && !got.spare);
    assert.equal(hurt.lives, 3);

    const whole = livesWorld(3);
    const before = whole.score;
    const spare = give(whole, 'heart').find((e) => e.type === 'power');
    assert.ok(spare && spare.type === 'power' && spare.spare);
    assert.equal(whole.lives, 3);
    assert.ok(whole.score >= before + POWERS.spareHeart);

    // What the road offers over a long run, to an otter in good health and to one that is not.
    const offered = (lives: number): Record<string, number> => {
        const count: Record<string, number> = {};
        const world = new World(new Rng(7));
        world.start({ run: 3, opener: 0, themes: [0, 1, 2, 3] });
        const seen = new Set<number>();
        for (let t = 0; t < 150; t += DT) {
            world.lives = lives;
            world.hurtTime = 1; // nothing ends this run
            world.step(DT);
            for (const e of world.pickups) {
                if (e.def.kind !== 'power' || seen.has(e.id)) continue;
                seen.add(e.id);
                count[e.def.id] = (count[e.def.id] ?? 0) + 1;
            }
        }
        return count;
    };
    const healthy = offered(LIVES.max);
    const wounded = offered(1);
    console.log(`    power-ups in 150 s: healthy ${JSON.stringify(healthy)}, wounded ${JSON.stringify(wounded)}`);
    assert.equal(healthy.heart ?? 0, 0);
    assert.ok((wounded.heart ?? 0) >= 1);
    const total = Object.values(healthy).reduce((a, b) => a + b, 0);
    assert.ok(total >= 3 && total <= 9, `${total} power-ups in 150 s`);
    // The star is the strong one: the rare one.
    assert.ok((healthy.star ?? 0) < (healthy.magnet ?? 0) + (healthy.double ?? 0));
});

test('the picture never turns without a warning: mirror and upside down are announced first', () => {
    for (const mod of ['flip', 'mirror'] as const) {
        const world = new World(new Rng(11));
        world.start({ run: 3, opener: OPENER_NAMES.indexOf(mod), themes: [] });
        const times: Record<string, number> = {};
        for (let t = 0; t < 30 && times[`mod:false`] === undefined; t += DT) {
            world.hurtTime = 1; // nothing ends this run
            for (const e of world.step(DT)) {
                if ((e.type !== 'modSoon' && e.type !== 'mod') || e.mod !== mod) continue;
                times[`${e.type}:${e.on}`] = t;
                // Announced, the picture is still as it was; it turns with the 'mod' event.
                assert.equal(world.mods[mod], e.type === 'mod' ? e.on : !e.on);
            }
        }
        for (const on of [true, false]) {
            const wait = times[`mod:${on}`] - times[`modSoon:${on}`];
            assert.ok(Math.abs(wait - MODS.turnWarning) < 2 * DT, `${mod} ${on}: announced ${wait} s ahead`);
        }
    }
});
