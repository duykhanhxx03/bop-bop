import { Beat, Director, Mod, RunSetup, StageContext, StageEffect } from './Director';
import { advance, Entity, Gag, isLeaving, isSolid, isStompable, makeEntity } from './Entity';
import { PowerId } from './Catalog';
import { LIVES, MODS, PHYSICS, PLAYER, POWERS, SCORE, SCREEN_W, SPEED, STAGE, STOMP, TRICKS } from './GameConfig';
import { hitboxesOverlap, moveTowards } from './Geometry';
import { Player, PlayerState } from './Player';
import { Rng } from './Random';

export type { Entity } from './Entity';
export { entityFrame } from './Entity';

export type WorldEvent =
    | { type: 'jump'; air: boolean }
    | { type: 'land'; dive: boolean }
    | { type: 'pickup'; entity: Entity; points: number }
    | { type: 'levelUp'; level: number; title: string }
    | { type: 'banner'; text: string }
    | { type: 'rush'; on: boolean }
    | { type: 'bonus'; on: boolean }
    /** An entity played its trick (`fake`: the otter jumped over a mirage). */
    | { type: 'gag'; kind: Gag; entity: Entity }
    /** The otter dived onto `entity` and bounced; `combo` counts stomps since it last touched the ground. */
    | { type: 'stomp'; entity: Entity; combo: number; points: number }
    /** An obstacle went by within a whisker. */
    | { type: 'close'; entity: Entity; points: number }
    /** A world modifier went on or off (`quiet`: the level title already says so). */
    | { type: 'mod'; mod: Mod; on: boolean; quiet: boolean }
    /** The picture is about to turn (mirror, upside down) or turn back: `mod` goes `on` in `time` s. */
    | { type: 'modSoon'; mod: Mod; on: boolean; quiet: boolean; time: number }
    /** The otter hit `by` and lost a life; it has `lives` left and cannot be hurt for a moment. */
    | { type: 'hurt'; by: Entity; lives: number }
    /** A power-up was picked up (`spare`: a heart with no life missing, paid in points). */
    | { type: 'power'; power: PowerId; entity: Entity; spare: boolean }
    /** A timed power-up ran out. */
    | { type: 'powerEnd'; power: PowerId }
    /** Under a star the otter ran `entity` over. */
    | { type: 'smash'; entity: Entity; points: number }
    /** The otter hit `by` with its last life; the world brakes while it tumbles away. */
    | { type: 'crash'; by: Entity }
    /** The crash has played out. */
    | { type: 'gameOver' };

export enum Phase {
    Idle,
    Running,
    Crashing,
    Over,
}

/** Jump tempo for a world speed (see PHYSICS). */
export function tempoFor(speed: number): number {
    return Math.pow(Math.max(1, speed / SPEED.start), PHYSICS.tempoExponent);
}

/** Cruise speed after running `distance` px: climbs fast at first, then levels off. */
export function cruiseSpeed(distance: number): number {
    return SPEED.max - (SPEED.max - SPEED.start) * Math.exp(-distance / SPEED.distanceScale);
}

/** How long the crash plays before the game-over panel, at least. */
const CRASH_TIME = 0.9;
/** A dive counts as a stomp when the otter's feet were no lower than this below the top of the thing. */
const STOMP_REACH = 12;
/** Close calls: how much bigger the otter would have to be to get hit, and how near to look. */
const CLOSE_MARGIN = 14;
const CLOSE_RANGE = 320;
const CLOSE_PAID = 2;
/** Where the otter's body starts in its frame, and its middle. */
const OTTER_BACK = 60;
const OTTER_CENTRE = { x: 118, y: 126 };

/** The power-ups that last a while. */
export type TimedPower = Exclude<PowerId, 'heart'>;
const TIMED: readonly TimedPower[] = ['star', 'magnet', 'double'];

/**
 * The whole run: player, obstacles, pickups, speed and score. No engine code here, so it
 * can be unit-tested and replayed with a seeded Rng; the view layer only reads it.
 * What appears and when is decided by the Director.
 */
export class World {
    readonly player = new Player();
    readonly obstacles: Entity[] = [];
    readonly pickups: Entity[] = [];

    phase = Phase.Idle;
    /** World speed, px/s. */
    speed = 0;
    distance = 0;
    level = 1;
    /** Scripted speed scale (rush, bonus). */
    speedScale = 1;
    /** Scripted score scale (rush). */
    scoreScale = 1;
    /** World modifiers in force (see MODS and the view). */
    readonly mods: Record<Mod, boolean> = { mirror: false, flip: false, moon: false, fog: false };
    /** Announced turns of the picture, in order: each happens when its time is up. */
    private readonly turning: { mod: Mod; on: boolean; quiet: boolean; left: number }[] = [];
    /** Hits the otter can still take. */
    lives = LIVES.start;
    /** Seconds left during which a hit does not count (after a hit). */
    hurtTime = 0;
    /** Seconds left of each timed power-up. */
    readonly powers: Record<TimedPower, number> = { star: 0, magnet: 0, double: 0 };
    /** Width of the visible area, px: things spawn just beyond it. */
    viewWidth = SCREEN_W;

    private points = 0;
    private nextId = 1;
    private readonly director: Director;
    private pending: Beat | null = null;
    private untilNext = 0;
    /**
     * Scripted effects lie on the road where their beat was written and happen when the
     * otter gets there. Whatever the screen width, the world then changes pace between
     * two scenes, never while an obstacle of the previous one is still ahead.
     */
    private readonly marks: { x: number; effects: StageEffect[] }[] = [];
    /** Speed scale at the end of the written road: what the director writes for. */
    private scriptScale = 1;
    /** The same for the moon walk. */
    private scriptMoon = false;
    /** Stomps since the otter last touched the ground. */
    private combo = 0;
    /** Top of the otter's frame one step ago, to tell a stomp from a side hit. */
    private lastY = 0;

    constructor(rng: Rng = new Rng()) {
        this.director = new Director(rng);
    }

    get running(): boolean {
        return this.phase === Phase.Running;
    }

    get score(): number {
        return Math.floor(this.points);
    }

    /** What every point is multiplied by: the script's scale and the x2 power-up. */
    get scale(): number {
        return this.scoreScale * (this.powers.double > 0 ? POWERS.doubleScale : 1);
    }

    get targetSpeed(): number {
        return cruiseSpeed(this.distance) * this.speedScale;
    }

    get tempo(): number {
        return tempoFor(this.speed);
    }

    setViewWidth(width: number): void {
        this.viewWidth = width;
        this.player.x = PLAYER.x + Math.max(0, width - SCREEN_W) * PLAYER.xWideShare;
    }

    /** Clears the run and puts the otter in its idle pose (home screen). */
    clear(): void {
        this.obstacles.length = 0;
        this.pickups.length = 0;
        this.phase = Phase.Idle;
        this.speed = 0;
        this.distance = 0;
        this.points = 0;
        this.level = 1;
        this.speedScale = 1;
        this.scoreScale = 1;
        this.scriptScale = 1;
        this.scriptMoon = false;
        this.combo = 0;
        this.lives = LIVES.start;
        this.hurtTime = 0;
        this.powers.star = this.powers.magnet = this.powers.double = 0;
        this.mods.mirror = this.mods.flip = this.mods.moon = this.mods.fog = false;
        this.turning.length = 0;
        this.marks.length = 0;
        this.pending = null;
        this.player.idle();
        this.player.moon = false;
    }

    /** @param setup what makes this run different from the last one (see RunSetup) */
    start(setup?: RunSetup): void {
        this.clear();
        this.phase = Phase.Running;
        this.speed = SPEED.start * SPEED.launchScale;
        this.director.reset(setup);
        this.pending = this.director.next(this.context());
        this.untilNext = this.pending.wait * SPEED.start;
        this.player.run();
    }

    step(dt: number): WorldEvent[] {
        const events: WorldEvent[] = [];
        switch (this.phase) {
            case Phase.Running: this.stepRun(dt, events); break;
            case Phase.Crashing: this.stepCrash(dt, events); break;
            default: this.player.step(dt); break;
        }
        return events;
    }

    private stepRun(dt: number, events: WorldEvent[]): void {
        const target = this.targetSpeed;
        this.speed = moveTowards(this.speed, target, (target > this.speed ? SPEED.accel : SPEED.decel) * dt);
        const dx = this.speed * dt;
        this.distance += dx;
        this.points += (dx / SCORE.pxPerPoint) * this.scale;
        this.hurtTime = Math.max(0, this.hurtTime - dt);
        for (const turn of this.turning) turn.left -= dt;
        while (this.turning.length && this.turning[0].left <= 0) {
            const turn = this.turning.shift()!;
            this.mods[turn.mod] = turn.on;
            events.push({ type: 'mod', mod: turn.mod, on: turn.on, quiet: turn.quiet });
        }
        for (const power of TIMED) {
            if (this.powers[power] <= 0) continue;
            this.powers[power] = Math.max(0, this.powers[power] - dt);
            if (this.powers[power] === 0) events.push({ type: 'powerEnd', power });
        }

        const p = this.player;
        this.lastY = p.y;
        // Gravity changes on the ground, never in the middle of a jump.
        if (!p.airborne) p.moon = this.mods.moon;
        const move = p.step(dt, this.tempo, this.speed / SPEED.start);
        if (move.jumped) events.push({ type: 'jump', air: move.airJump });
        if (move.landed) {
            this.combo = 0;
            events.push({ type: 'land', dive: move.dived });
        }

        this.scroll(this.obstacles, dx, dt, events);
        this.scroll(this.pickups, dx, dt, events);

        for (const mark of this.marks) mark.x -= dx;
        while (this.marks.length && this.marks[0].x <= this.player.x) this.apply(this.marks.shift()!.effects, events);

        this.untilNext -= dx;
        while (this.untilNext <= 0 && this.pending) {
            const width = this.play(this.pending);
            const c = this.context();
            this.pending = this.director.next(c);
            // Paced by the fastest of the current, target and scripted speeds, so a gap
            // never gets shorter in time while the world accelerates.
            this.untilNext += width + this.pending.wait * Math.max(this.speed, this.targetSpeed, c.speed);
        }

        if (this.powers.magnet > 0) this.pull(dt);
        this.collectPickups(events);

        const hit = this.hitObstacle();
        if (hit && this.stomps(hit)) {
            hit.squashed = true;
            hit.progress = 0;
            this.combo++;
            const points = STOMP.points * this.combo * this.scale;
            this.points += points;
            p.bounce(this.tempo, STOMP.bounce);
            events.push({ type: 'stomp', entity: hit, combo: this.combo, points });
        } else if (hit && this.powers.star > 0) {
            // Under a star the otter is the obstacle.
            hit.squashed = true;
            hit.progress = 0;
            const points = POWERS.smash * this.scale;
            this.points += points;
            events.push({ type: 'smash', entity: hit, points });
        } else if (hit && this.hurtTime > 0) {
            // Still seeing stars from the last one: this one does not count.
        } else if (hit && this.lives > 1) {
            this.lives--;
            this.hurtTime = LIVES.hurtTime;
            this.speed *= LIVES.hurtSlow;
            events.push({ type: 'hurt', by: hit, lives: this.lives });
        } else if (hit) {
            this.lives = 0;
            this.phase = Phase.Crashing;
            p.crash();
            events.push({ type: 'crash', by: hit });
        } else {
            this.rewardCloseCalls(events);
        }
    }

    /** A dive that comes down on an obstacle from above squashes it. */
    private stomps(o: Entity): boolean {
        const feetBefore = this.lastY + PLAYER.frameH;
        return this.player.state === PlayerState.Dive && isStompable(o) && feetBefore <= o.y + STOMP_REACH;
    }

    /**
     * Pays a few points for an obstacle the otter jumped very close to: it would have hit
     * an otter a little bigger. Paid once the obstacle is behind, so a crash never pays.
     */
    private rewardCloseCalls(events: WorldEvent[]): void {
        const p = this.player;
        const boxes = p.hitboxes;
        for (const o of this.obstacles) {
            if (o.grazed === CLOSE_PAID || !isSolid(o)) continue;
            const dx = o.x - p.x;
            if (dx > CLOSE_RANGE || dx < -CLOSE_RANGE) continue;
            if (o.grazed === 0) {
                // Running under a bee is not a feat.
                if (!p.airborne) continue;
                const close = hitboxesOverlap(boxes, p.x, p.y, o.def.hitboxes, o.x - CLOSE_MARGIN, o.y)
                    || hitboxesOverlap(boxes, p.x, p.y, o.def.hitboxes, o.x + CLOSE_MARGIN, o.y)
                    || hitboxesOverlap(boxes, p.x, p.y + CLOSE_MARGIN, o.def.hitboxes, o.x, o.y);
                if (close) o.grazed = 1;
            } else if (o.x + o.def.frameW < p.x + OTTER_BACK) {
                o.grazed = CLOSE_PAID;
                const points = SCORE.close * this.scale;
                this.points += points;
                events.push({ type: 'close', entity: o, points });
            }
        }
    }

    private stepCrash(dt: number, events: WorldEvent[]): void {
        this.speed = moveTowards(this.speed, 0, SPEED.crashDecel * dt);
        const dx = this.speed * dt;
        this.scroll(this.obstacles, dx, dt, events);
        this.scroll(this.pickups, dx, dt, events);
        this.player.step(dt);
        if (this.speed === 0 && this.player.resting && this.player.crashTime >= CRASH_TIME) {
            this.phase = Phase.Over;
            events.push({ type: 'gameOver' });
        }
    }

    private context(): StageContext {
        const speed = Math.max(SPEED.start, cruiseSpeed(this.distance) * this.scriptScale);
        return { speed, tempo: tempoFor(speed), moon: this.scriptMoon, lives: this.lives };
    }

    /** Spawns a beat's items and lays its effects on the road; returns the beat's width in px. */
    private play(beat: Beat): number {
        if (beat.effects.length) {
            for (const e of beat.effects) {
                if (e.type === 'rush') this.scriptScale = e.on ? STAGE.rushSpeedScale : 1;
                if (e.type === 'bonus') this.scriptScale = e.on ? STAGE.bonusSpeedScale : 1;
                if (e.type === 'mod' && e.mod === 'moon') this.scriptMoon = e.on;
            }
            this.marks.push({ x: this.viewWidth + STAGE.spawnMargin, effects: beat.effects });
        }
        if (!beat.items.length) return 0;

        let minX = Infinity;
        let maxX = -Infinity;
        for (const it of beat.items) {
            minX = Math.min(minX, it.dx);
            maxX = Math.max(maxX, it.dx + it.def.frameW);
        }
        const origin = this.viewWidth + STAGE.spawnMargin - minX;
        for (const it of beat.items) {
            const pickup = (it.def.kind === 'coin' || it.def.kind === 'gem' || it.def.kind === 'power') && it.trick !== 'cursed';
            const list = pickup ? this.pickups : this.obstacles;
            list.push(makeEntity(this.nextId++, it.def, origin + it.dx, it.y, it.trick));
        }
        return maxX - minX;
    }

    /** The otter reached a mark: its effects happen now. */
    private apply(effects: StageEffect[], events: WorldEvent[]): void {
        for (const e of effects) {
            switch (e.type) {
                case 'level':
                    this.level = e.level;
                    events.push({ type: 'levelUp', level: e.level, title: e.title });
                    break;
                case 'banner':
                    events.push({ type: 'banner', text: e.text });
                    break;
                case 'rush':
                    this.speedScale = e.on ? STAGE.rushSpeedScale : 1;
                    this.scoreScale = e.on ? STAGE.rushScoreScale : 1;
                    events.push({ type: 'rush', on: e.on });
                    break;
                case 'bonus':
                    this.speedScale = e.on ? STAGE.bonusSpeedScale : 1;
                    events.push({ type: 'bonus', on: e.on });
                    break;
                case 'mod':
                    if (e.mod === 'mirror' || e.mod === 'flip') {
                        // The picture does not turn under the player's eyes without a word.
                        this.turning.push({ mod: e.mod, on: e.on, quiet: !!e.quiet, left: MODS.turnWarning });
                        events.push({ type: 'modSoon', mod: e.mod, on: e.on, quiet: !!e.quiet, time: MODS.turnWarning });
                        break;
                    }
                    this.mods[e.mod] = e.on;
                    events.push({ type: 'mod', mod: e.mod, on: e.on, quiet: !!e.quiet });
                    break;
            }
        }
    }

    private scroll(list: Entity[], dx: number, dt: number, events: WorldEvent[]): void {
        for (let i = list.length - 1; i >= 0; i--) {
            const e = list[i];
            const gag = advance(e, dx, dt, this.player.x, this.speed);
            // A mirage that went by is only a joke if the otter jumped for it.
            if (gag && this.running && (gag !== 'fake' || this.player.airborne)) events.push({ type: 'gag', kind: gag, entity: e });
            if (e.x + e.def.frameW < 0 || (isLeaving(e) && e.x > this.viewWidth + STAGE.spawnMargin)) list.splice(i, 1);
        }
    }

    private collectPickups(events: WorldEvent[]): void {
        const p = this.player;
        const boxes = p.hitboxes;
        for (let i = this.pickups.length - 1; i >= 0; i--) {
            const e = this.pickups[i];
            if (!hitboxesOverlap(boxes, p.x, p.y, e.def.hitboxes, e.x, e.y)) continue;
            if (e.def.kind === 'power') {
                this.pickups.splice(i, 1);
                this.take(e, events);
                continue;
            }
            {
                const worth = e.trick === 'runner' ? TRICKS.runnerPoints : e.def.kind === 'gem' ? SCORE.gem : SCORE.coin;
                const points = worth * this.scale;
                this.points += points;
                this.pickups.splice(i, 1);
                events.push({ type: 'pickup', entity: e, points });
            }
        }
    }

    private take(e: Entity, events: WorldEvent[]): void {
        const power = e.def.id as PowerId;
        let spare = false;
        if (power === 'heart') {
            spare = this.lives >= LIVES.max;
            if (spare) this.points += POWERS.spareHeart * this.scale;
            else this.lives++;
        } else {
            this.powers[power] = POWERS[power];
        }
        events.push({ type: 'power', power, entity: e, spare });
    }

    /** The magnet: coins and gems near the otter fly to it. */
    private pull(dt: number): void {
        const cx = this.player.x + OTTER_CENTRE.x;
        const cy = this.player.y + OTTER_CENTRE.y;
        for (const e of this.pickups) {
            // Not the power-ups, and not a gem that runs away: that one has to be caught.
            if (e.def.kind === 'power' || e.trick) continue;
            const dx = cx - (e.x + e.def.frameW / 2);
            const dy = cy - (e.y + e.def.frameH / 2);
            const d = Math.hypot(dx, dy);
            if (d > POWERS.magnetRange || d < 1) continue;
            const step = Math.min(d, POWERS.magnetPull * dt);
            e.x += (dx / d) * step;
            e.y += (dy / d) * step;
        }
    }

    private hitObstacle(): Entity | undefined {
        const p = this.player;
        const boxes = p.hitboxes;
        return this.obstacles.find((o) => isSolid(o) && hitboxesOverlap(boxes, p.x, p.y, o.def.hitboxes, o.x, o.y));
    }
}
