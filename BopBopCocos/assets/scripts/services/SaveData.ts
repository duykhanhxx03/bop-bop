import { sys } from 'cc';
import { Bag, deal } from '../core/Bag';
import { Rng } from '../core/Random';

const KEY = 'bopbop.save.v1';

interface SaveShape {
    highScore: number;
    musicVolume: number;
    sfxVolume: number;
    muted: boolean;
    /** Runs started so far. */
    runs: number;
    /** Shuffle bags by name (see deal): what has not come up yet. */
    bags: Record<string, Bag>;
}

const defaults = (): SaveShape => ({
    highScore: 0,
    musicVolume: 0.8,
    sfxVolume: 1,
    muted: false,
    runs: 0,
    bags: {},
});

/**
 * Persistent settings, high score and what the player has already been shown, kept in
 * localStorage (replaces score/score.txt and sound/volumeinfo.txt, which stored slider
 * pixel positions). Written on every change, so nothing is lost when the tab or app is
 * closed.
 */
export class SaveData {
    private data: SaveShape = defaults();
    private readonly rng = new Rng();

    constructor() {
        try {
            const raw = sys.localStorage.getItem(KEY);
            if (raw) this.data = { ...defaults(), ...JSON.parse(raw) };
        } catch {
            this.data = defaults();
        }
        if (typeof this.data.bags !== 'object' || this.data.bags === null) this.data.bags = {};
        if (!Number.isFinite(this.data.runs)) this.data.runs = 0;
    }

    get highScore(): number { return this.data.highScore; }
    get musicVolume(): number { return this.data.musicVolume; }
    get sfxVolume(): number { return this.data.sfxVolume; }
    get muted(): boolean { return this.data.muted; }

    /** Records a score; returns true if it is a new high score. */
    submitScore(score: number): boolean {
        if (score <= this.data.highScore) return false;
        this.data.highScore = score;
        this.save();
        return true;
    }

    setAudio(musicVolume: number, sfxVolume: number, muted: boolean): void {
        this.data.musicVolume = musicVolume;
        this.data.sfxVolume = sfxVolume;
        this.data.muted = muted;
        this.save();
    }

    /** Counts a new run; returns its number (1 for the player's very first). */
    startRun(): number {
        this.data.runs++;
        this.save();
        return this.data.runs;
    }

    /**
     * Deals a number in 0..size-1 from the bag called `name`: none comes up again before
     * all the others have, even across sessions.
     */
    draw(name: string, size: number): number {
        const { value, bag } = deal(this.data.bags[name], size, this.rng);
        this.data.bags[name] = bag;
        this.save();
        return value;
    }

    private save(): void {
        try {
            sys.localStorage.setItem(KEY, JSON.stringify(this.data));
        } catch {
            // Storage can be unavailable (private mode); the game still runs.
        }
    }
}
