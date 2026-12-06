/** Small seedable PRNG (mulberry32) so the simulation can be replayed in tests. */
export class Rng {
    private state: number;

    constructor(seed: number = (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0) {
        this.state = seed >>> 0;
    }

    /** Float in [0, 1). */
    next(): number {
        this.state = (this.state + 0x6d2b79f5) >>> 0;
        let t = this.state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    /** Float in [min, max). */
    range(min: number, max: number): number {
        return min + (max - min) * this.next();
    }

    /** Integer in [min, max]. */
    int(min: number, max: number): number {
        return min + Math.floor(this.next() * (max - min + 1));
    }

    chance(p: number): boolean {
        return this.next() < p;
    }

    pick<T>(items: readonly T[]): T {
        return items[Math.floor(this.next() * items.length)];
    }

    /** Picks an item using its `weight` field. */
    pickWeighted<T extends { weight: number }>(items: readonly T[]): T {
        let total = 0;
        for (const it of items) total += it.weight;
        let roll = this.next() * total;
        for (const it of items) {
            roll -= it.weight;
            if (roll < 0) return it;
        }
        return items[items.length - 1];
    }
}
