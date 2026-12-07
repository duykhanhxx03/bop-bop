import { AIR_OBSTACLES, COINS, EntityDef, GEMS, GROUND_OBSTACLES, powerDef, PowerId } from './Catalog';
import { Trick } from './Entity';
import { LIVES, OBSTACLE_BOTTOM_Y, POWERS, STAGE, STOMP, TRICKS } from './GameConfig';
import { Player, PLAYER_GROUND_TOP } from './Player';
import { Rng } from './Random';

/**
 * The stage director: it writes the run as a script instead of rolling random obstacles.
 *
 * A run is a series of levels. Each level is a list of short scenes (a lone obstacle, a
 * coin arc to follow, a staircase, bees, a trick...), then a finale (a bee swarm or a
 * double-score rush) and a bonus stretch of coins to breathe. Scenes are made of beats,
 * timed in seconds of travel so they keep their rhythm at any speed.
 *
 * No two runs start alike, because this is a game where a run can last ten seconds:
 * - level 1 opens with one of the OPENERS, a different one every run (the caller draws
 *   it from a bag, see RunSetup), then a few scenes from a light pool;
 * - the levels after it are THEMES (bees, tricks, a mirrored world, the moon...) in an
 *   order that also changes every run;
 * - once the themes are used up, levels are drawn from everything, sometimes with a
 *   world modifier on top.
 */

/** One thing to spawn: `dx` px after the beat's origin, top edge at `y`. */
export interface SpawnItem {
    def: EntityDef;
    dx: number;
    y: number;
    trick?: Trick;
}

/** A world modifier: the picture mirrored or upside down, moon gravity, fog ahead. */
export type Mod = 'mirror' | 'flip' | 'moon' | 'fog';

export type StageEffect =
    | { type: 'level'; level: number; title: string }
    | { type: 'banner'; text: string }
    | { type: 'rush'; on: boolean }
    | { type: 'bonus'; on: boolean }
    | { type: 'mod'; mod: Mod; on: boolean; quiet?: boolean };

export interface Beat {
    /** Seconds of travel between the previous beat and this one. */
    wait: number;
    items: SpawnItem[];
    effects: StageEffect[];
}

/** What the director knows when it resolves a beat. */
export interface StageContext {
    /** Speed the world is heading to, px/s. */
    speed: number;
    /** Jump tempo at that speed. */
    tempo: number;
    /** Moon gravity will be on when the otter gets there. */
    moon: boolean;
    /** Lives the otter has left (a heart is only offered to one that misses some). */
    lives?: number;
}

/** What makes this run different from the player's previous ones. */
export interface RunSetup {
    /** How many runs the player has started, this one included. The first is a gentle one. */
    run: number;
    /** Which opener starts the run: any integer, wrapped into OPENER_NAMES. */
    opener: number;
    /** Order of the themed levels: any integers, wrapped into THEME_TITLES. */
    themes: readonly number[];
}

type BeatMaker = (c: StageContext) => Beat;
type Scene = () => BeatMaker[];

const SMALL = GROUND_OBSTACLES.filter((d) => d.frameH <= 60);
const MEDIUM = GROUND_OBSTACLES.filter((d) => d.frameH > 60 && d.frameH <= 75);
const BIG = GROUND_OBSTACLES.filter((d) => d.frameH > 75);
const SHROOMS = GROUND_OBSTACLES.filter((d) => d.id.startsWith('shroom'));
const PLANTS = GROUND_OBSTACLES.filter((d) => d.id.startsWith('plant'));
/** The mushrooms with a trick up their sleeve are the small and medium ones. */
const TRICKSTERS = SHROOMS.filter((d) => d.frameH <= 75);

/** Vertical offset from the otter's frame top to where a coin should sit to be grabbed. */
const COIN_IN_FRAME_Y = 104;
const COIN_SIZE = 48;

export interface JumpProfile {
    airTime: number;
    apexTime: number;
    apexRise: number;
    /** Height above the ground, px, t seconds after take-off. */
    rise(t: number): number;
}

const PROFILE_DT = 1 / 240;
const profiles = new Map<number, JumpProfile>();

/** The arc of a fully held jump at a tempo, measured by running the real Player physics. */
export function jumpProfile(tempo: number, moon = false): JumpProfile {
    const step = Math.round(tempo * 50);
    const key = moon ? -step : step;
    let profile = profiles.get(key);
    if (profile) return profile;

    const p = new Player();
    p.run();
    p.moon = moon;
    p.pressJump();
    const samples: number[] = [0];
    let apexRise = 0;
    let apexTime = 0;
    for (let i = 1; i < 4000; i++) {
        p.step(PROFILE_DT, step / 50);
        const rise = PLAYER_GROUND_TOP - p.y;
        samples.push(rise);
        if (rise > apexRise) { apexRise = rise; apexTime = i * PROFILE_DT; }
        if (i > 1 && !p.airborne) break;
    }
    profile = {
        airTime: (samples.length - 1) * PROFILE_DT,
        apexTime,
        apexRise,
        rise: (t) => samples[Math.min(samples.length - 1, Math.max(0, Math.round(t / PROFILE_DT)))],
    };
    profiles.set(key, profile);
    return profile;
}

// ---- the repertoire --------------------------------------------------------------------

type SceneName =
    | 'single' | 'arc' | 'pair' | 'triple' | 'quad' | 'stairs' | 'rhythm' | 'coinLine'
    | 'beeLow' | 'beeHigh' | 'gemBetween' | 'gemApex' | 'stomp'
    | 'runner' | 'mirage' | 'mirageTrap' | 'hopper' | 'diver' | 'liar' | 'offbeat'
    | 'dasher' | 'staller' | 'sprout' | 'cursedLine' | 'boomerang';

type Pool = Partial<Record<SceneName, number>>;

interface Theme {
    title: string;
    pool: Pool;
    finale: 'swarm' | 'rush';
    mod?: Mod;
    /** Said once at the start, for a level that needs a word of explanation. */
    tip?: string;
}

/** Level 1, after the opener: mostly honest, a trick now and then. */
const WARM_UP: Pool = {
    single: 3, arc: 3, coinLine: 1.5, stairs: 1.5, stomp: 1,
    runner: 0.7, mirage: 0.7, hopper: 0.8, sprout: 0.8, cursedLine: 0.7, staller: 0.6, dasher: 0.6, liar: 0.6, beeHigh: 0.6,
};

const THEMES: readonly Theme[] = [
    {
        title: 'BEE COUNTRY', finale: 'swarm',
        pool: { single: 2, arc: 2, beeLow: 3, beeHigh: 3, diver: 2.5, boomerang: 2, gemApex: 1, runner: 0.6, cursedLine: 1 },
    },
    {
        title: 'THE THICKET', finale: 'rush',
        pool: { pair: 3, arc: 2, stairs: 2, rhythm: 2, gemBetween: 1.5, mirage: 1.2, mirageTrap: 1.5, sprout: 2.5, hopper: 1.5, single: 1 },
    },
    {
        title: 'TRUST NO ONE', finale: 'rush',
        pool: { liar: 3, hopper: 2.5, mirageTrap: 2, offbeat: 2, staller: 2.5, dasher: 2.5, cursedLine: 1.5, diver: 1.5, runner: 0.8, single: 1.5 },
    },
    {
        title: 'MIRROR WORLD', finale: 'swarm', mod: 'mirror',
        pool: { single: 2, arc: 2, pair: 2, beeLow: 2, beeHigh: 1.5, hopper: 1.5, stairs: 1.5, coinLine: 1, sprout: 1, diver: 1 },
    },
    {
        title: 'MOON WALK', finale: 'rush', mod: 'moon',
        pool: { single: 2, arc: 3, pair: 2, quad: 3, stairs: 2, beeLow: 2, gemApex: 1.5, hopper: 1.5, coinLine: 1 },
    },
    {
        title: 'LIGHTS OUT', finale: 'swarm', mod: 'fog',
        pool: { single: 3, arc: 2, pair: 2, beeLow: 2, beeHigh: 2, stairs: 1.5, hopper: 1.5, sprout: 1.5, mirage: 1, cursedLine: 1 },
    },
    {
        title: 'UPSIDE DOWN', finale: 'rush', mod: 'flip',
        pool: { single: 2, arc: 2, pair: 2, beeLow: 2, rhythm: 1.5, hopper: 1.5, staller: 1, coinLine: 1, stomp: 1.5 },
    },
    {
        title: 'BOUNCY CASTLE', finale: 'rush', tip: 'DIVE ON ANYTHING!',
        pool: { stomp: 4, single: 1.5, stairs: 2, rhythm: 2, hopper: 2, offbeat: 1.5, arc: 1.5, runner: 0.8 },
    },
];

/** Everything, for the levels after the themes. */
const EVERYTHING: Pool = {
    single: 2, arc: 3, pair: 3, triple: 2, stairs: 2, rhythm: 2, coinLine: 0.8, beeLow: 2, beeHigh: 2,
    gemBetween: 1.2, gemApex: 1.2, stomp: 1.2, runner: 0.7, mirage: 0.8, mirageTrap: 1.4, hopper: 2, diver: 1.6,
    liar: 1.4, offbeat: 1.4, dasher: 1.6, staller: 1.6, sprout: 1.6, cursedLine: 1.2, boomerang: 1.4,
};

/** Titles of the levels after the themes: the game runs out of things to teach and starts commenting. */
const LATE_TITLES = ['NO REFUNDS', 'STILL HERE?', 'OK, SHOW-OFF', 'GO TOUCH GRASS', 'THE OTTER IS TIRED', 'SERIOUSLY?', 'IT NEVER ENDS'];
const LATE_MODS: readonly Mod[] = ['mirror', 'flip', 'moon', 'fog'];

/**
 * How a run begins. Each opener is a few entries: a scene name, "+mod" / "-mod" to switch
 * a modifier, or "!text" for a banner. `honest` is the only one without a joke and starts
 * a player's very first run; `pity` is a present for one who died three times in a row
 * before getting anywhere.
 */
const OPENERS: readonly { name: string; scenes: readonly string[] }[] = [
    { name: 'honest', scenes: ['single', 'single', 'arc'] },
    { name: 'runner', scenes: ['runner', 'single'] },
    { name: 'mirage', scenes: ['mirage', 'single'] },
    { name: 'hopper', scenes: ['hopper', 'single'] },
    { name: 'sprout', scenes: ['sprout', 'single'] },
    { name: 'liar', scenes: ['liar', 'arc'] },
    { name: 'cursed', scenes: ['cursedLine', 'single'] },
    { name: 'staller', scenes: ['staller', 'single'] },
    { name: 'dasher', scenes: ['dasher', 'single'] },
    { name: 'diver', scenes: ['beeHigh', 'diver'] },
    { name: 'boomerang', scenes: ['boomerang', 'single'] },
    { name: 'offbeat', scenes: ['offbeat'] },
    { name: 'trap', scenes: ['mirageTrap', 'arc'] },
    { name: 'stomp', scenes: ['!TIP: DIVE ON ANYTHING', 'stomp', 'stomp'] },
    { name: 'mirror', scenes: ['+mirror', 'single', 'arc', 'single', '-mirror'] },
    { name: 'flip', scenes: ['+flip', 'single', 'arc', 'single', '-flip'] },
    { name: 'moon', scenes: ['+moon', 'arc', 'stairs', '-moon'] },
    { name: 'pity', scenes: ['!FINE. FREE COINS.', 'coinLine', 'coinLine', 'arc'] },
];

export const OPENER_NAMES: readonly string[] = OPENERS.map((o) => o.name);
/** The opener of a first run, and the one for a player who keeps dying at once. */
export const FIRST_OPENER = 0;
export const PITY_OPENER = OPENERS.length - 1;
/** The others: the ones to deal out, a different one every run. */
export const JOKE_OPENERS: readonly number[] = OPENERS.map((_, i) => i).filter((i) => i !== FIRST_OPENER && i !== PITY_OPENER);
export const THEME_TITLES: readonly string[] = THEMES.map((t) => t.title);

const wrap = (i: number, n: number): number => ((Math.trunc(i) % n) + n) % n;

export class Director {
    level = 1;
    private queue: BeatMaker[] = [];
    private lastScene = '';
    private lastPower: PowerId | null = null;
    private setup: RunSetup = { run: 1, opener: 0, themes: [] };

    constructor(private readonly rng: Rng) {}

    /** @param setup omitted (tests, replays): a run in the middle of a career, drawn from the Rng */
    reset(setup?: RunSetup): void {
        this.setup = setup ?? {
            run: 5,
            opener: this.rng.pick(JOKE_OPENERS),
            themes: this.shuffled(THEMES.map((_, i) => i)),
        };
        this.level = 1;
        this.queue = [];
        this.lastScene = '';
        this.lastPower = null;
        this.writeLevel();
    }

    next(c: StageContext): Beat {
        if (!this.queue.length) {
            this.level++;
            this.writeLevel();
        }
        return this.queue.shift()!(c);
    }

    // ---- the script --------------------------------------------------------------------

    private writeLevel(): void {
        const L = this.level;
        const s = this.scenes;
        const scenes: Scene[] = [];
        const themed = Math.min(this.setup.themes.length, THEMES.length);

        if (L === 1) {
            scenes.push(() => [() => ({ wait: STAGE.firstWait, items: [], effects: [] })]);
            // A first run starts honestly; every later one starts with a different joke.
            const opener = OPENERS[this.setup.run <= 1 ? FIRST_OPENER : wrap(this.setup.opener, OPENERS.length)];
            for (const name of opener.scenes) scenes.push(this.named(name));
            this.lastScene = '';
            for (let i = 0; i < 4; i++) {
                if (i === 2) scenes.push(s.power);
                scenes.push(this.draw(WARM_UP));
            }
            scenes.push(s.bonus(2));
        } else if (L - 2 < themed) {
            const theme = THEMES[wrap(this.setup.themes[L - 2], THEMES.length)];
            const effects: StageEffect[] = [{ type: 'level', level: L, title: `LEVEL ${L}: ${theme.title}` }];
            if (theme.mod) effects.push({ type: 'mod', mod: theme.mod, on: true, quiet: true });
            scenes.push(s.effects(0.4, ...effects));
            if (theme.tip) scenes.push(s.effects(1.1, { type: 'banner', text: theme.tip }));
            const slot = this.powerSlot();
            for (let i = 0; i < this.sceneCount(); i++) {
                if (i === slot) scenes.push(s.power);
                scenes.push(this.draw(theme.pool));
            }
            scenes.push(this.finale(theme.finale));
            if (theme.mod) scenes.push(s.effects(0.5, { type: 'mod', mod: theme.mod, on: false }));
            scenes.push(s.bonus(3));
        } else {
            const title = LATE_TITLES[(L - 2 - themed) % LATE_TITLES.length];
            const mod = this.rng.chance(0.35) ? this.rng.pick(LATE_MODS) : undefined;
            scenes.push(s.effects(0.4, { type: 'level', level: L, title: `LEVEL ${L}: ${title}` }));
            if (mod) scenes.push(s.effects(1.1, { type: 'mod', mod, on: true }));
            const slot = this.powerSlot();
            for (let i = 0; i < this.sceneCount(); i++) {
                if (i === slot) scenes.push(s.power);
                scenes.push(this.draw(EVERYTHING));
            }
            scenes.push(this.finale(L % 2 === 0 ? 'rush' : 'swarm'));
            if (mod) scenes.push(s.effects(0.5, { type: 'mod', mod, on: false }));
            scenes.push(s.bonus(3));
        }

        for (const scene of scenes) this.queue.push(...scene());
    }

    /** A level has one power-up, before one of the scenes of its middle third: not on a beat. */
    private powerSlot(): number {
        const n = this.sceneCount();
        return this.rng.int(Math.floor(n / 3), Math.floor((2 * n) / 3));
    }

    private sceneCount(): number {
        return Math.min(10, 5 + Math.floor(this.level / 2));
    }

    private finale(kind: 'swarm' | 'rush'): Scene {
        const L = this.level;
        return kind === 'rush' ? this.scenes.rush(Math.min(12, 4 + L)) : this.scenes.swarm(Math.min(9, 3 + Math.floor(L / 2)));
    }

    /** An opener's entry: a scene name, "+mod" / "-mod", or "!a banner". */
    private named(name: string): Scene {
        const s = this.scenes;
        if (name.startsWith('!')) return s.effects(0.9, { type: 'banner', text: name.slice(1) });
        if (name.startsWith('+')) return s.effects(0.9, { type: 'mod', mod: name.slice(1) as Mod, on: true });
        if (name.startsWith('-')) return s.effects(0.9, { type: 'mod', mod: name.slice(1) as Mod, on: false });
        return s[name as SceneName];
    }

    /** Weighted pick from a pool, never the same scene twice in a row. */
    private draw(pool: Pool): Scene {
        const entries = (Object.keys(pool) as SceneName[])
            .map((name) => ({ name, weight: pool[name] ?? 0 }))
            .filter((p) => p.weight > 0 && p.name !== this.lastScene);
        const pick = this.rng.pickWeighted(entries);
        this.lastScene = pick.name;
        return this.scenes[pick.name];
    }

    private shuffled<T>(items: T[]): T[] {
        for (let i = items.length - 1; i > 0; i--) {
            const j = this.rng.int(0, i);
            [items[i], items[j]] = [items[j], items[i]];
        }
        return items;
    }

    // ---- timing ------------------------------------------------------------------------

    /** Shortest gap that leaves time to land a full jump and react. */
    private safe(c: StageContext): number {
        return jumpProfile(c.tempo, c.moon).airTime + STAGE.reactionTime;
    }

    /** A normal gap: looser on early levels, with some randomness. */
    private gap(c: StageContext): number {
        const base = STAGE.gapMin + (STAGE.gapStart - STAGE.gapMin) * Math.exp(-(this.level - 1) / STAGE.gapLevelScale);
        return Math.max(base, this.safe(c)) * (1 + this.rng.range(0, STAGE.gapJitter));
    }

    /** A rhythmic gap: as short as is fair, no randomness. */
    private tight(c: StageContext): number {
        return this.safe(c);
    }

    // ---- pieces ------------------------------------------------------------------------

    /** Sizes come in with the levels: small first, big ones from level 2. */
    private groundDef(from: readonly EntityDef[] = GROUND_OBSTACLES): EntityDef {
        const roll = this.rng.next();
        const size = this.level === 1 ? (roll < 0.7 ? SMALL : MEDIUM)
            : this.level === 2 ? (roll < 0.4 ? SMALL : roll < 0.8 ? MEDIUM : BIG)
            : (roll < 0.33 ? SMALL : roll < 0.66 ? MEDIUM : BIG);
        return this.rng.pick(size.filter((d) => from.includes(d)));
    }

    private ground(def: EntityDef, dx = 0, trick?: Trick): SpawnItem {
        return { def, dx, y: OBSTACLE_BOTTOM_Y - def.frameH, trick };
    }

    /** A mushroom with a trick. */
    private trickster(trick: Trick, small = false): SpawnItem {
        return this.ground(this.rng.pick(small ? TRICKSTERS.filter((d) => d.frameH <= 60) : TRICKSTERS), 0, trick);
    }

    private bee(y: number, dx = 0, trick?: Trick): SpawnItem {
        return { def: this.rng.pick(AIR_OBSTACLES), dx, y, trick };
    }

    private coin(dx: number, y: number): SpawnItem {
        return { def: this.rng.pick(COINS), dx, y };
    }

    private gem(dx: number, y: number): SpawnItem {
        return { def: this.rng.pick(GEMS), dx, y };
    }

    /** Coins along the arc of a full jump whose apex is over `centerX`. */
    private arcCoins(c: StageContext, centerX: number, count = 3): SpawnItem[] {
        const jump = jumpProfile(c.tempo, c.moon);
        const items: SpawnItem[] = [];
        for (let i = 0; i < count; i++) {
            const f = count === 1 ? 0 : (i / (count - 1)) * 2 - 1; // -1..1 around the apex
            const t = f < 0 ? jump.apexTime * (1 + 0.6 * f) : jump.apexTime + (jump.airTime - jump.apexTime) * 0.6 * f;
            const dx = centerX + (t - jump.apexTime) * c.speed - COIN_SIZE / 2;
            items.push(this.coin(dx, PLAYER_GROUND_TOP - jump.rise(t) + COIN_IN_FRAME_Y));
        }
        return items;
    }

    private groundCoins(count: number, fromX = 0): SpawnItem[] {
        return Array.from({ length: count }, (_, i) => this.coin(fromX + i * STAGE.coinSpacing, STAGE.groundCoinY));
    }

    /** `count` small obstacles side by side, fewer when the world is too slow for a tap to clear them. */
    private cluster(c: StageContext, count: number): SpawnItem[] {
        const n = c.speed >= STAGE.tripleMinSpeed ? count : c.speed >= STAGE.pairMinSpeed ? Math.min(count, 2) : 1;
        const defs = Array.from({ length: n }, () => this.rng.pick(SMALL));
        const w = defs[0].frameW - 4;
        return defs.map((d, i) => this.ground(d, i * w));
    }

    // ---- scenes ------------------------------------------------------------------------

    private readonly scenes = {
        effects: (wait: number, ...effects: StageEffect[]): Scene => () => [() => ({ wait, items: [], effects })],

        /** One ground obstacle. */
        single: (): BeatMaker[] => [(c) => ({ wait: this.gap(c), items: [this.ground(this.groundDef())], effects: [] })],

        /** One ground obstacle under an arc of coins that shows the jump. */
        arc: (): BeatMaker[] => [(c) => {
            const def = this.groundDef();
            return { wait: this.gap(c), items: [this.ground(def), ...this.arcCoins(c, def.frameW / 2)], effects: [] };
        }],

        /** Two obstacles side by side: a jump with less room for error. */
        pair: (): BeatMaker[] => [(c) => {
            const a = this.rng.pick(SMALL.concat(MEDIUM));
            const b = this.rng.pick(SMALL.concat(MEDIUM));
            // Too slow for a tap to clear two at once: send one.
            if (c.speed < STAGE.pairMinSpeed) return { wait: this.gap(c), items: [this.ground(a)], effects: [] };
            return { wait: this.gap(c), items: [this.ground(a), this.ground(b, a.frameW - 4)], effects: [] };
        }],

        /** Three small ones in a row, once the world is fast enough. */
        triple: (): BeatMaker[] => [(c) => {
            const items = this.cluster(c, 3);
            return { wait: this.gap(c), items: [...items, ...this.arcCoins(c, (items.length * 49) / 2)], effects: [] };
        }],

        /** Four in a row: only the moon's long jump clears them. Elsewhere it is a triple. */
        quad: (): BeatMaker[] => [(c) => {
            const items = this.cluster(c, c.moon ? 4 : 3);
            return { wait: this.gap(c), items: [...items, ...this.arcCoins(c, (items.length * 49) / 2)], effects: [] };
        }],

        /** A bee skimming the ground: jump it. */
        beeLow: (): BeatMaker[] => [(c) => ({ wait: this.gap(c), items: [this.bee(STAGE.beeLowY), ...this.arcCoins(c, 30)], effects: [] })],

        /** A bee at hop height over a line of coins: stay down and collect. */
        beeHigh: (): BeatMaker[] => [(c) => ({
            wait: this.gap(c),
            items: [this.bee(this.rng.pick(STAGE.beeHighY), STAGE.coinSpacing), ...this.groundCoins(4)],
            effects: [],
        })],

        /** Small, medium, big at an even beat. */
        stairs: (): BeatMaker[] => [SMALL, MEDIUM, BIG].map((set, i): BeatMaker => (c) => ({
            wait: i === 0 ? this.gap(c) : this.tight(c),
            items: [this.ground(this.rng.pick(set))],
            effects: [],
        })),

        /** Four small hops on the beat. */
        rhythm: (): BeatMaker[] => [0, 1, 2, 3].map((i): BeatMaker => (c) => ({
            wait: i === 0 ? this.gap(c) : this.tight(c),
            items: [this.ground(this.rng.pick(SMALL))],
            effects: [],
        })),

        /** A gem on the ground between two obstacles: land early to take it. */
        gemBetween: (): BeatMaker[] => [
            (c) => ({ wait: this.gap(c), items: [this.ground(this.groundDef())], effects: [] }),
            (c) => ({ wait: (this.tight(c) + 0.2) / 2, items: [this.gem(0, STAGE.groundCoinY)], effects: [] }),
            (c) => ({ wait: (this.tight(c) + 0.2) / 2, items: [this.ground(this.groundDef())], effects: [] }),
        ],

        /** A gem at the very top of a full jump over a big obstacle. */
        gemApex: (): BeatMaker[] => [(c) => {
            const def = this.rng.pick(BIG);
            const jump = jumpProfile(c.tempo, c.moon);
            const gem = this.gem(def.frameW / 2 - COIN_SIZE / 2, PLAYER_GROUND_TOP - jump.apexRise + COIN_IN_FRAME_Y - 26);
            return { wait: this.gap(c), items: [this.ground(def), gem], effects: [] };
        }],

        /**
         * A mushroom with gems far above it: out of a jump's reach, in a bounce's. Dive on
         * the mushroom to get them; or just jump it.
         */
        stomp: (): BeatMaker[] => [(c) => {
            const def = this.rng.pick(SHROOMS);
            // The bounce peaks about as long after the stomp as a jump after take-off.
            const reach = jumpProfile(c.tempo, c.moon).apexTime * c.speed * 1.1;
            const gems = [-1, 0, 1].map((i) => this.gem(def.frameW / 2 + reach + i * 64 - COIN_SIZE / 2, STOMP.skyGemY));
            return { wait: this.gap(c), items: [this.ground(def), ...gems], effects: [] };
        }],

        // ---- tricks: each one looks like something honest from above ----------------------

        /** A gem that runs away. Harmless, and worth the wait: the road behind it waits as long as it runs. */
        runner: (): BeatMaker[] => [
            (c) => ({ wait: this.gap(c) * 0.8, items: [{ ...this.gem(0, STAGE.groundCoinY), trick: 'runner' }], effects: [] }),
            () => ({ wait: TRICKS.runnerTime, items: [], effects: [] }),
        ],

        /** Looks like a lone obstacle; it is air. */
        mirage: (): BeatMaker[] => [(c) => ({ wait: this.gap(c), items: [this.ground(this.groundDef(), 0, 'ghost')], effects: [] })],

        /**
         * A mirage and a real obstacle, one jump apart: whoever jumps the first one comes
         * down on the second. Half the time the real one is first and the landing only
         * looks deadly.
         */
        mirageTrap: (): BeatMaker[] => [(c) => {
            const apart = jumpProfile(c.tempo, c.moon).airTime * c.speed * 0.6;
            const real = this.rng.pick(SMALL.concat(MEDIUM));
            const fake = this.groundDef();
            const items = this.rng.chance(0.5)
                ? [this.ground(fake, 0, 'ghost'), this.ground(real, apart)]
                : [this.ground(real), this.ground(fake, apart, 'ghost')];
            return { wait: this.gap(c), items, effects: [] };
        }],

        /** A mushroom that leaps over the otter, and coins for whoever keeps running. */
        hopper: (): BeatMaker[] => [(c) => ({ wait: this.gap(c), items: [this.trickster('hopper'), ...this.groundCoins(3, 100)], effects: [] })],

        /** The "stay down and collect" bee of beeHigh, except that this one dives. */
        diver: (): BeatMaker[] => [(c) => ({
            wait: this.gap(c),
            items: [this.bee(TRICKS.diveHighY, STAGE.coinSpacing, 'diver'), ...this.groundCoins(4)],
            effects: [],
        })],

        /** An order on screen, then a mushroom. The order is a lie half the time. */
        liar: (): BeatMaker[] => {
            const hops = this.rng.chance(0.5);
            const honest = this.rng.chance(0.5);
            const text = hops === honest ? 'DO NOT JUMP!' : 'JUMP!';
            return [
                (c) => ({ wait: this.gap(c), items: [], effects: [{ type: 'banner', text }] }),
                () => ({ wait: 0.5, items: [hops ? this.trickster('hopper') : this.ground(this.rng.pick(TRICKSTERS))], effects: [] }),
            ];
        },

        /** Four small mushrooms on the beat, and one of them hops: skip that beat. */
        offbeat: (): BeatMaker[] => {
            const odd = this.rng.int(1, 3);
            return [0, 1, 2, 3].map((i): BeatMaker => (c) => ({
                wait: i === 0 ? this.gap(c) : this.tight(c),
                items: [i === odd ? this.trickster('hopper', true) : this.ground(this.rng.pick(SMALL))],
                effects: [],
            }));
        },

        /** A mushroom that charges: jump sooner than usual. */
        dasher: (): BeatMaker[] => [(c) => ({ wait: this.gap(c), items: [this.trickster('dasher')], effects: [] })],

        /** A mushroom that stops and waits. The world catches up with it, so the next beat waits too. */
        staller: (): BeatMaker[] => [
            (c) => ({ wait: this.gap(c), items: [this.trickster('staller')], effects: [] }),
            () => ({ wait: TRICKS.stallTime + 0.1, items: [], effects: [] }),
        ],

        /** A plant that is a tuft of grass until the last moment. */
        sprout: (): BeatMaker[] => [(c) => ({ wait: this.gap(c), items: [this.ground(this.groundDef(PLANTS), 0, 'sprout')], effects: [] })],

        /** A line of coins, and one of them is cursed: jump it, lose a coin, keep the fur. */
        cursedLine: (): BeatMaker[] => [(c) => {
            const cursed = this.rng.int(1, 3);
            const items = this.groundCoins(5).map((coin, i): SpawnItem => (i === cursed ? { ...coin, trick: 'cursed' } : coin));
            return { wait: this.gap(c), items, effects: [] };
        }],

        /** A bee that flies over, turns round behind the otter and comes back. The road stays clear meanwhile. */
        boomerang: (): BeatMaker[] => [
            (c) => ({ wait: this.gap(c), items: [this.bee(TRICKS.boomerangY, 0, 'boomerang')], effects: [] }),
            () => ({ wait: TRICKS.boomerangWait + 0.9, items: this.groundCoins(3), effects: [] }),
        ],

        /** A line of coins on the ground: a breather. */
        coinLine: (): BeatMaker[] => [(c) => ({ wait: this.gap(c) * 0.6, items: this.groundCoins(5), effects: [] })],

        /** Finale: bees, alternating between the ones to jump and the ones to duck under. */
        swarm: (count: number): Scene => () => {
            const beats: BeatMaker[] = [() => ({ wait: 0.5, items: [], effects: [{ type: 'banner', text: 'BEE SWARM!' }] })];
            let low = this.rng.chance(0.5);
            for (let i = 0; i < count; i++) {
                const isLow = low;
                beats.push((c) => ({
                    wait: i === 0 ? this.gap(c) : this.tight(c) * 1.05,
                    items: isLow
                        ? [this.bee(STAGE.beeLowY), ...this.arcCoins(c, 30, 1)]
                        : this.level >= 3 && this.rng.chance(0.3)
                            ? [this.bee(TRICKS.diveHighY, 0, 'diver'), this.coin(6, STAGE.groundCoinY)]
                            : [this.bee(this.rng.pick(STAGE.beeHighY)), this.coin(6, STAGE.groundCoinY)],
                    effects: [],
                }));
                low = this.rng.chance(0.3) ? low : !low;
            }
            return beats;
        },

        /** Finale: the world speeds up and every point counts double. */
        rush: (count: number): Scene => () => {
            const beats: BeatMaker[] = [() => ({ wait: 0.5, items: [], effects: [{ type: 'rush', on: true }] })];
            for (let i = 0; i < count; i++) {
                beats.push((c) => {
                    const def = this.rng.pick(SMALL.concat(MEDIUM));
                    return { wait: this.gap(c), items: [this.ground(def), ...this.arcCoins(c, def.frameW / 2)], effects: [] };
                });
            }
            beats.push((c) => ({ wait: this.gap(c) * 0.5, items: [], effects: [{ type: 'rush', on: false }] }));
            return beats;
        },

        /**
         * A power-up on the road, with nothing near it: run through it. Which one is decided
         * when it appears (POWERS.weights); a heart only comes to an otter that has lost a life.
         */
        power: (): BeatMaker[] => [(c) => {
            const lives = c.lives ?? LIVES.max;
            const w = POWERS.weights;
            const heart = lives >= LIVES.max ? 0 : lives <= 1 ? w.lastHeart : w.heart;
            const draw: { id: PowerId; weight: number }[] = [
                { id: 'magnet', weight: w.magnet }, { id: 'double', weight: w.double },
                { id: 'star', weight: w.star }, { id: 'heart', weight: heart },
            ];
            const id = this.rng.pickWeighted(draw.filter((d) => d.id !== this.lastPower && d.weight > 0)).id;
            this.lastPower = id;
            return { wait: this.gap(c) * 0.7, items: [{ def: powerDef(id), dx: 0, y: STAGE.groundCoinY }], effects: [] };
        }],

        /** After the finale: the pace drops and coins rain, nothing to dodge. */
        bonus: (waves: number): Scene => () => {
            const beats: BeatMaker[] = [() => ({ wait: 0.6, items: [], effects: [{ type: 'bonus', on: true }] })];
            for (let i = 0; i < waves; i++) {
                const hop = i % 2 === 1;
                beats.push((c) => ({
                    wait: hop ? this.tight(c) * 0.7 : 0.5,
                    items: hop ? this.arcCoins(c, 0, 5) : this.groundCoins(5),
                    effects: [],
                }));
            }
            beats.push(() => ({ wait: 0.5, items: [], effects: [{ type: 'bonus', on: false }] }));
            return beats;
        },
    };
}
