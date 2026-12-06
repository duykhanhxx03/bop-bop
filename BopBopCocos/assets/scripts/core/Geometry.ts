/**
 * Game-space geometry.
 *
 * All gameplay logic works in "screen space" exactly like the original SDL version:
 * origin at the top-left corner, x to the right, y downwards, 1280x720 units.
 * Only the view layer converts to Cocos coordinates (see game/Coords.ts), so every
 * hitbox and position from the original game can be reused unchanged.
 */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export function rect(x: number, y: number, w: number, h: number): Rect {
    return { x, y, w, h };
}

/**
 * True when any box of `a` (offset by ax, ay) overlaps any box of `b` (offset by bx, by).
 * Boxes are local offsets, so nothing is allocated per frame. Touching edges do not count.
 */
export function hitboxesOverlap(
    a: readonly Rect[], ax: number, ay: number,
    b: readonly Rect[], bx: number, by: number,
): boolean {
    for (const ra of a) {
        const aLeft = ax + ra.x;
        const aRight = aLeft + ra.w;
        const aTop = ay + ra.y;
        const aBottom = aTop + ra.h;
        for (const rb of b) {
            const bLeft = bx + rb.x;
            const bTop = by + rb.y;
            if (aBottom > bTop && aTop < bTop + rb.h && aRight > bLeft && aLeft < bLeft + rb.w) {
                return true;
            }
        }
    }
    return false;
}

export function moveTowards(current: number, target: number, maxDelta: number): number {
    if (Math.abs(target - current) <= maxDelta) return target;
    return current + Math.sign(target - current) * maxDelta;
}
