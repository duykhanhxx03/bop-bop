import { Rng } from './Random';

/**
 * A shuffle bag: the numbers 0..size-1 in random order, dealt one by one and reshuffled
 * when empty. Every number comes up once before any comes up again, and never twice in a
 * row, which plain dice cannot promise. It is plain data, so it can be saved between
 * sessions.
 */
export interface Bag {
    /** Still to come; the next one is the last of the array. */
    left: number[];
    /** The one dealt last (-1: none yet). */
    last: number;
}

export function emptyBag(): Bag {
    return { left: [], last: -1 };
}

/** Deals the next number of `bag` (a new or damaged bag is fine: it is refilled). */
export function deal(bag: Bag | undefined, size: number, rng: Rng): { value: number; bag: Bag } {
    const last = bag && Number.isInteger(bag.last) ? bag.last : -1;
    let left = Array.isArray(bag?.left) ? bag!.left.filter((v) => Number.isInteger(v) && v >= 0 && v < size) : [];
    // A saved bag from a version with fewer or more entries starts over.
    if (new Set(left).size !== left.length) left = [];
    if (!left.length) {
        left = Array.from({ length: size }, (_, i) => i);
        for (let i = left.length - 1; i > 0; i--) {
            const j = rng.int(0, i);
            [left[i], left[j]] = [left[j], left[i]];
        }
        // The first of a new bag is not the last of the old one.
        const next = left.length - 1;
        if (size > 1 && left[next] === last) [left[next], left[0]] = [left[0], left[next]];
    }
    const value = left.pop()!;
    return { value, bag: { left, last: value } };
}
