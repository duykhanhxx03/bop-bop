/**
 * Every gameplay tuning value in one place. Units: pixels (game space), seconds.
 *
 * Game space is the SDL original's: y grows downwards and the ground sits near y = 720.
 * The visible area is at least 1280x720 and grows with the screen: wider screens show more
 * to the right, taller screens show more sky (y < 0). See game/Viewport.ts.
 */
export const SCREEN_W = 1280;
export const SCREEN_H = 720;

/** y of the ground line: the otter's feet rest here (SDL: SCREEN_HEIGHT - 70). */
export const GROUND_Y = SCREEN_H - 70;
/** Bottom edge of ground obstacles (SDL: SCREEN_HEIGHT - 80 + 5). */
export const OBSTACLE_BOTTOM_Y = SCREEN_H - 75;

export const PLAYER = {
    /** Left edge of the otter's frame on a 1280-wide screen... */
    x: 150,
    /** ...plus this share of any extra width, so it stays in the left part of wide screens. */
    xWideShare: 0.2,
    frameW: 200,
    frameH: 160,
    idleFrameW: 250,
    idleFrames: 16,
    idleFps: 6,
    runFrames: 3,
    /** Run animation speed at base world speed; it scales with the world speed. */
    runFps: 60 / 7,
};

/**
 * Jump physics at tempo 1. Height is controlled by gravity, not by cutting the velocity:
 * gravity is light while the key is held and the otter rises, lighter still around the
 * apex (a short hang), heavy once the key is released and heavier on the way down.
 *
 * As the world speeds up, "tempo" grows: velocities scale by tempo and gravity by tempo²,
 * so the jump keeps its height but takes less time. Jump length then grows more slowly
 * than the speed and the game feels tighter instead of floatier.
 */
export const PHYSICS = {
    /** Take-off speed, px/s. With `gravity` a held jump peaks ≈ 245 px (SDL: JUMP_MAX). */
    jumpVelocity: 1500,
    /** Gravity while rising with the key held, px/s². */
    gravity: 4700,
    /**
     * Gravity scale while rising after the key was released. Kept low: a tap has to stay
     * above an obstacle for as long as the obstacle takes to pass, so it cannot be much
     * shorter than a held jump. Holding adds the hang, not the height.
     */
    releaseGravityScale: 1.2,
    /** Gravity scale near the apex while the key is held... */
    hangGravityScale: 0.55,
    /** ...when the vertical speed is below this. */
    hangSpeed: 220,
    /** Gravity scale while falling. */
    fallGravityScale: 1.6,
    /** A release earlier than this still rises for this long, so every tap is the same hop (≈ 230 px, 0.54 s). */
    minHoldTime: 0.14,
    /** Fastest fall, px/s. */
    terminalVelocity: 2400,
    /** DOWN in the air: at least this downward speed at once... */
    diveVelocity: 1700,
    /** ...this gravity scale... */
    diveGravityScale: 3,
    /** ...and this terminal velocity. */
    diveTerminalVelocity: 3200,
    /** Take-off speed of the second jump, in the air, as a share of the first. */
    airJump: 0.78,
    /** A jump pressed this long before landing still happens on landing. */
    jumpBufferTime: 0.12,
    /** tempo = (speed / SPEED.start) ^ tempoExponent. */
    tempoExponent: 0.45,
    /** Crash: the otter is thrown up at this speed, tumbles, bounces and comes to rest. */
    crashVelocity: 950,
    crashGravity: 3800,
    /** Share of the impact speed kept by each bounce on the ground. */
    crashBounce: 0.4,
    /** A bounce slower than this ends the tumble. */
    crashRestSpeed: 160,
};

/**
 * World speed. The cruise speed approaches `max` asymptotically with the distance run:
 *   cruise(d) = max - (max - start) * e^(-d / distanceScale)
 * so it climbs quickly at first and ever more slowly later. Scripted sections (rush,
 * bonus) scale it, and the actual speed follows with limited acceleration (inertia).
 */
export const SPEED = {
    start: 560,
    max: 1250,
    distanceScale: 70000,
    /** A run starts at this fraction of the cruise speed and accelerates. */
    launchScale: 0.55,
    accel: 420,
    decel: 650,
    /** Braking after a crash, px/s². */
    crashDecel: 1700,
    /** Far background layers move at these fractions of the world speed. */
    parallax: [0.06, 0.13, 0.28],
};

export const SCORE = {
    /** Distance travelled per point. */
    pxPerPoint: 150,
    coin: 10,
    gem: 20,
    /** An obstacle that passed within a whisker. */
    close: 5,
    /** Star thresholds on the game-over panel. */
    stars: [200, 500, 1000],
};

/** A run is over after this many hits. */
export const LIVES = {
    start: 3,
    max: 3,
    /** After a hit the otter cannot be hurt for this long: time to find its feet. */
    hurtTime: 1.6,
    /** ...and the world loses this share of its speed, then picks it up again. */
    hurtSlow: 0.6,
};

/** Power-ups: how long each lasts, seconds, and what they do. */
export const POWERS = {
    /** Star: nothing hurts, and whatever the otter runs into is flattened. */
    star: 5,
    /** Magnet: coins and gems within `magnetRange` px fly to the otter at `magnetPull` px/s. */
    magnet: 9,
    magnetRange: 380,
    magnetPull: 1150,
    /** x2: every point counts double. */
    double: 10,
    doubleScale: 2,
    /** Points for an obstacle flattened under a star. */
    smash: 5,
    /** Points for a heart picked up with no life missing. */
    spareHeart: 30,
    /** A timed power-up warns that it is about to end over this many seconds. */
    warning: 1.5,
    /**
     * How often each turns up when one is due (one a level, see Director): shares of the
     * draw. The star is the strong one, so it is the rare one. A heart is only in the draw
     * for an otter that misses a life, and counts for more when it is down to its last.
     * The same one never comes twice in a row.
     */
    weights: { magnet: 4, double: 3, star: 1.5, heart: 1.5, lastHeart: 4 },
};

/** Spawning and pacing; the scripts themselves are in Director.ts. */
export const STAGE = {
    /** Entities appear this far beyond the right edge of the screen. */
    spawnMargin: 20,
    /** Seconds of travel before the first obstacle of a run. */
    firstWait: 1.6,
    /**
     * Base seconds of travel between obstacles: gapStart on level 1, easing towards gapMin:
     *   gap(level) = gapMin + (gapStart - gapMin) * e^(-(level - 1) / gapLevelScale)
     */
    gapStart: 1.25,
    gapMin: 0.78,
    gapLevelScale: 3,
    /** A gap is never shorter than a full jump plus this reaction time. */
    reactionTime: 0.26,
    /** Random extra on each gap, as a fraction. */
    gapJitter: 0.35,
    /** Heights of the bees' top edge (SDL values). 580 must be jumped; 500 and 550 fly at
     *  hop height: stay on the ground or jump high over them. */
    beeLowY: 580,
    beeHighY: [500, 550],
    /** y of a coin the running otter picks up. */
    groundCoinY: 560,
    coinSpacing: 80,
    /** Clusters only come once the world is fast enough for a plain tap to clear them. */
    pairMinSpeed: 780,
    tripleMinSpeed: 900,
    /** Rush: speed and score scale. */
    rushSpeedScale: 1.28,
    rushScoreScale: 2,
    /** Bonus time: speed scale while coins rain. */
    bonusSpeedScale: 0.9,
};

/** Tricks (see Entity.ts). */
export const TRICKS = {
    /** Hopper: top of its leap, px, and how far from the otter (centre to centre) it leaves the ground. */
    hopHeight: 215,
    hopReach: 270,
    /** Diver: starts high at this y, begins to drop this many seconds before reaching the otter... */
    diveHighY: 500,
    diveStart: 0.72,
    /** ...and is down at head height by then, which leaves time to see it and jump. */
    diveEnd: 0.45,
    /** Runner gem: bolts when this close to the otter's nose, px, and keeps that lead for this long, s. */
    runnerLead: 240,
    runnerTime: 1.3,
    /** It is worth the chase. */
    runnerPoints: 50,
    /** Dasher: charges when this many seconds away, adding this share of the world speed. */
    dashStart: 0.95,
    dashBoost: 0.7,
    /** Staller: stops this many seconds away and keeps that distance for a while. */
    stallAt: 0.62,
    stallTime: 0.42,
    /** Sprout: a tuft in the grass until it is this many seconds away. */
    sproutPop: 0.6,
    /** Boomerang bee: flies over at this y, stops this far behind the otter, sinks for this long, then comes back. */
    boomerangY: 500,
    boomerangPast: 40,
    boomerangWait: 0.8,
    /** Its speed on the way back, as a share of the world speed. */
    boomerangSpeed: 0.9,
};

/** Diving (DOWN) onto any obstacle squashes it and bounces the otter. */
export const STOMP = {
    /** Bounce speed as a share of the jump's take-off speed: higher than a jump. */
    bounce: 1.15,
    /** Points for the first stomp of a flight; the n-th in a row pays n times this. */
    points: 15,
    /** y of the gems that only a bounce reaches. */
    skyGemY: 235,
};

/** World modifiers a script can switch on for a while. */
export const MODS = {
    /** Moon walk: weaker gravity and a softer take-off: about the same height, a third longer. */
    moonGravity: 0.6,
    moonJump: 0.8,
    /** Lights out: the otter sees this many seconds ahead, and never less than this many px. */
    /** Mirror and upside down are announced this long before the picture turns (and turns back). */
    turnWarning: 1.3,
    fogSeconds: 1.0,
    fogMinPx: 700,
};

export const COUNTDOWN = {
    steps: ['3', '2', '1', 'GO!'],
    stepTime: 0.4,
};
