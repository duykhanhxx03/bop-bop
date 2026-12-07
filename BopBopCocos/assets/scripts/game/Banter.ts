import { PowerId } from '../core/Catalog';
import { Mod } from '../core/Director';
import { Entity, Gag } from '../core/Entity';
import { Sfx } from '../services/AudioService';

/**
 * What the game says: a word when a trick is played, a line at the start of a run, and a
 * parting line under the game-over panel. The lines about tricks name their tell, so
 * losing to one teaches it. (The font has no apostrophe.)
 */
const lastPick = new WeakMap<object, number>();

/** A random one of `items`, never the one this list gave last time. */
function pick<T>(items: readonly T[]): T {
    const last = lastPick.get(items);
    let i = Math.floor(Math.random() * items.length);
    if (i === last && items.length > 1) i = (i + 1 + Math.floor(Math.random() * (items.length - 1))) % items.length;
    lastPick.set(items, i);
    return items[i];
}

const GAGS: Record<Gag, { sfx: Sfx | null; words: readonly string[] }> = {
    hop: { sfx: 'boing', words: ['BOING!', 'YEET!', 'WHEEE!', 'HOP!'] },
    dive: { sfx: 'dive', words: ['BANZAI!', 'SURPRISE!', 'INCOMING!'] },
    flee: { sfx: 'nope', words: ['NOPE!', 'CATCH ME!', 'BYE!'] },
    tired: { sfx: 'nope', words: ['...OK FINE', 'I GIVE UP', 'TOO FAR...'] },
    fake: { sfx: 'fake', words: ['FAKE! LOL', 'JUST AIR', 'MADE YOU JUMP'] },
    dash: { sfx: 'zoom', words: ['CHARGE!', 'YOLO!', 'NO BRAKES!', 'COMING THROUGH!'] },
    stall: { sfx: 'nope', words: ['WAIT...', 'HOLD ON', 'ONE SEC', 'ZZZ...'] },
    go: { sfx: null, words: ['OK GO', 'WHERE WAS I', 'RIGHT.'] },
    pop: { sfx: 'pop', words: ['PEEKABOO!', 'TA-DA!', 'BOO!', 'GOOD MORNING!'] },
    uturn: { sfx: 'nope', words: ['BEHIND YOU!', 'FORGOT MY KEYS', 'WRONG WAY...', 'BRB'] },
    back: { sfx: 'dive', words: ['BZZZ!', 'MISSED ME?', 'I AM BACK!'] },
};

export function gagLine(kind: Gag): { sfx: Sfx | null; word: string } {
    const gag = GAGS[kind];
    return { sfx: gag.sfx, word: pick(gag.words) };
}

/** Said when the otter squashes something: the more in one flight, the louder. */
const STOMPS = ['STOMP!', 'SQUISH!', 'BOP!', 'FLAT!'];
const CLOSE_CALLS = ['CLOSE!', 'PHEW!', 'BY A WHISKER!', 'YIKES!'];
const MOD_OFF = ['BACK TO NORMAL', 'OK, ENOUGH OF THAT', 'AS YOU WERE'];
const AFTER_A_QUICK_ONE = ['THAT DID NOT COUNT', 'OK, FOR REAL NOW', 'WARM-UP IS OVER', 'LET US NEVER SPEAK OF IT', 'AGAIN!'];
const RUN_LINES: readonly ((run: number) => string)[] = [
    (n) => `TAKE ${n}!`, (n) => `RUN ${n}. AGAIN.`, (n) => `ATTEMPT ${n}`, (n) => `OTTER NO. ${n}`, (n) => `ROUND ${n}. GO!`,
];

const OUCH = ['OUCH!', 'OOF!', 'THAT HURT!', 'WATCH IT!'];
const SMASH = ['SMASH!', 'POW!', 'OUT OF MY WAY!', 'BONK!'];
const POWER_LINES: Record<PowerId, readonly string[]> = {
    star: ['INVINCIBLE!', 'UNSTOPPABLE!', 'STAR POWER!'],
    magnet: ['MAGNET!', 'COME TO OTTER!', 'ATTRACTIVE!'],
    double: ['DOUBLE POINTS!', 'TWICE THE LOOT!'],
    heart: ['+1 LIFE', 'GOOD AS NEW', 'ONE MORE TRY'],
};

/** Said when a hit costs a life: how many are left. */
export function hurtLine(lives: number): string {
    return `${pick(OUCH)} ${lives} LEFT`;
}

export function smashLine(points: number): string {
    return `${pick(SMASH)} +${points}`;
}

/** @param spare points paid for a heart that was not needed (0: it was) */
export function powerLine(power: PowerId, spare = 0): string {
    return spare > 0 ? `FULL HEALTH! +${spare}` : pick(POWER_LINES[power]);
}

export function stompLine(combo: number, points: number): string {
    if (combo > 1) return `COMBO x${combo}! +${points}`;
    return `${pick(STOMPS)} +${points}`;
}

export function closeLine(points: number): string {
    return `${pick(CLOSE_CALLS)} +${points}`;
}

const MOD_ON: Record<Mod, string> = {
    mirror: 'MIRROR WORLD!',
    flip: 'UPSIDE DOWN!',
    moon: 'MOON WALK!',
    fog: 'LIGHTS OUT!',
};

/** Said a moment before the picture turns, so that it is no surprise. */
export function soonLine(mod: Mod, on: boolean): string {
    if (!on) return 'TURNING BACK...';
    return mod === 'mirror' ? 'MIRROR INCOMING...' : 'FLIP INCOMING...';
}

export function modLine(mod: Mod, on: boolean): string {
    return on ? MOD_ON[mod] : pick(MOD_OFF);
}

/**
 * The line a run starts with, from the second run on: the game keeps count.
 * @param quick the previous run was over almost before it began
 */
export function runLine(run: number, quick: boolean): string {
    if (run <= 1) return '';
    if (quick && Math.random() < 0.6) return pick(AFTER_A_QUICK_ONE);
    return pick(RUN_LINES)(run);
}

export interface Demise {
    /** What the otter ran into. */
    by: Entity;
    /** It had just jumped over a mirage. */
    fooled: boolean;
    /** How long the run lasted. */
    seconds: number;
    /** The world modifier in force, if any. */
    mod: Mod | null;
}

const MOD_LINES: Record<Mod, readonly string[]> = {
    mirror: ['LEFT IS THE NEW RIGHT', 'OBJECTS IN MIRROR ARE CLOSER'],
    flip: ['WHICH WAY IS UP?', 'THE SKY IS NOT THE FLOOR'],
    moon: ['ONE SMALL STEP...', 'HOUSTON, WE HAVE AN OTTER'],
    fog: ['WHO TURNED THE LIGHTS OFF?', 'IT CAME OUT OF NOWHERE'],
};

/** A run that ends before this many seconds was over at once. */
export const QUICK_RUN = 8;

const PARTING = {
    hopper: ['THE BLUE ONES JUMP', 'IT JUMPS. NOW YOU KNOW.', 'NEVER JUMP A JUMPER'],
    diver: ['RED-EYED BEES DIVE', 'DIVE BOMBED!', 'IT WAS NEVER A NICE BEE'],
    dasher: ['ORANGE ONES CHARGE', 'IT HAD NO BRAKES', 'ORANGE? JUMP EARLY.'],
    staller: ['GREEN ONES STOP AND WAIT', 'PATIENCE, OTTER', 'IT STOPPED. YOU DID NOT.'],
    sprout: ['THE TUFT WAS A PLANT', 'TUFTS GROW UP FAST', 'PEEKABOO WINS'],
    cursed: ['DARK COINS BITE', 'NOT ALL THAT GLITTERS...', 'CURSED COIN. OBVIOUSLY.'],
    boomerang: ['GREEN BEES COME BACK', 'CHECK YOUR MIRRORS', 'IT FORGOT ITS KEYS'],
    fooled: ['THAT ONE WAS REAL', 'FOOLED YOU', 'ONE FAKE, ONE NOT'],
    quick: ['THAT WAS QUICK', 'SPEEDRUN!', 'BLINK AND YOU MISS IT', 'A NEW RECORD. THE WRONG KIND.'],
    bee: ['BEE-TEN', 'UN-BEE-LIEVABLE', 'BUZZ OFF', 'THAT STINGS', 'DIVE ON IT NEXT TIME'],
    shroom: ['MUSHROOM 1 - OTTER 0', 'A TRAMPOLINE. FROM ABOVE ONLY.', 'A FUN GUY, THAT ONE', 'DIVE ON IT NEXT TIME'],
    dude: ['TOO COOL TO MOVE', 'HE DID NOT EVEN LOOK UP', 'NICE CHAIN THOUGH', 'RESPECT THE CAP', 'DIVE ON IT NEXT TIME'],
    plant: ['SALAD BITES BACK', 'PLANT 1 - OTTER 0', 'EAT YOUR VEGGIES', 'IT WAS JUST STANDING THERE', 'DIVE ON IT NEXT TIME'],
};

export function partingLine({ by, fooled, seconds, mod }: Demise): string {
    // Tricks first: the line names the tell, so the player knows it next time.
    switch (by.trick) {
        case 'hopper': return pick(PARTING.hopper);
        case 'diver': return pick(PARTING.diver);
        case 'dasher': return pick(PARTING.dasher);
        case 'staller': return pick(PARTING.staller);
        case 'sprout': return pick(PARTING.sprout);
        case 'cursed': return pick(PARTING.cursed);
        case 'boomerang': return pick(PARTING.boomerang);
        default: break;
    }
    if (fooled) return pick(PARTING.fooled);
    if (mod && Math.random() < 0.6) return pick(MOD_LINES[mod]);
    if (seconds < QUICK_RUN && Math.random() < 0.5) {
        return pick(PARTING.quick);
    }
    if (by.def.kind === 'air') return pick(PARTING.bee);
    if (by.def.id.startsWith('shroom')) {
        return pick(PARTING.shroom);
    }
    if (by.def.id === 'dude') return pick(PARTING.dude);
    return pick(PARTING.plant);
}
