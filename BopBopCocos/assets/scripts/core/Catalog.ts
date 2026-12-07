import { Rect, rect } from './Geometry';

/**
 * Data for every obstacle and pickup, ported from ObstacleAndItemProperties.cpp.
 * Hitboxes are offsets from the sprite's top-left corner, in pixels.
 */
export type EntityKind = 'ground' | 'air' | 'coin' | 'gem' | 'power';

/** The power-ups (see POWERS): a power-up's def has one of these as its id. */
export type PowerId = 'star' | 'magnet' | 'double' | 'heart';
export const POWER_IDS: readonly PowerId[] = ['star', 'magnet', 'double', 'heart'];

export interface EntityDef {
    id: string;
    kind: EntityKind;
    /** Texture path under assets/resources. */
    texture: string;
    frameW: number;
    frameH: number;
    frames: number;
    /** Horizontal distance between frames in the sheet (frameW unless the sheet has gaps). */
    frameStride: number;
    fps: number;
    hitboxes: readonly Rect[];
    /** Spawn weight among its group. */
    weight: number;
}

const OBSTACLE_FPS = 60 / 7;

function def(
    id: string, kind: EntityKind, texture: string, w: number, h: number,
    hitboxes: Rect[], frames = 1, stride = w, weight = 1,
): EntityDef {
    return { id, kind, texture, frameW: w, frameH: h, frames, frameStride: stride, fps: OBSTACLE_FPS, hitboxes, weight };
}

const r = rect;

export const OBSTACLES: readonly EntityDef[] = [
    def('shroom_big', 'ground', 'textures/obstacles/shroom_big', 79, 90, [
        r(19, 0, 40, 4), r(11, 4, 57, 5), r(7, 9, 65, 5), r(2, 14, 75, 7),
        r(0, 20, 79, 16), r(2, 36, 75, 7), r(6, 43, 67, 5), r(13, 48, 53, 42),
    ]),
    def('shroom_medium', 'ground', 'textures/obstacles/shroom_medium', 66, 75, [
        r(16, 0, 33, 4), r(9, 4, 48, 4), r(6, 8, 54, 4), r(1, 12, 63, 5),
        r(0, 17, 66, 13), r(1, 30, 64, 6), r(5, 36, 56, 4), r(11, 40, 44, 35),
    ]),
    def('shroom_small', 'ground', 'textures/obstacles/shroom_small', 53, 60, [
        r(13, 0, 27, 3), r(7, 3, 39, 3), r(4, 6, 45, 3), r(1, 9, 51, 3), r(1, 12, 51, 2),
        r(0, 14, 53, 10), r(1, 24, 51, 3), r(3, 27, 47, 3), r(6, 30, 41, 3), r(9, 33, 35, 26),
    ]),
    def('plantred_big', 'ground', 'textures/obstacles/plantred_big', 80, 90, [
        r(27, 0, 17, 3), r(25, 3, 23, 3), r(25, 6, 25, 3), r(24, 9, 29, 3), r(9, 12, 60, 3),
        r(7, 15, 64, 3), r(7, 18, 67, 8), r(3, 27, 72, 6), r(1, 33, 73, 4), r(0, 37, 77, 5),
        r(0, 42, 80, 6), r(1, 47, 79, 6), r(3, 53, 74, 7), r(4, 60, 55, 8), r(20, 70, 53, 20),
    ]),
    def('plantred_medium', 'ground', 'textures/obstacles/plantred_medium', 66, 75, [
        r(22, 0, 16, 3), r(21, 3, 19, 3), r(20, 6, 23, 4), r(6, 10, 53, 4), r(6, 14, 55, 8),
        r(4, 22, 58, 3), r(2, 25, 60, 3), r(1, 28, 60, 3), r(0, 31, 64, 3), r(0, 34, 66, 6),
        r(1, 40, 65, 5), r(2, 45, 61, 5), r(3, 50, 46, 6), r(17, 58, 43, 17),
    ]),
    def('plantred_small', 'ground', 'textures/obstacles/plantred_small', 53, 60, [
        r(18, 0, 11, 2), r(17, 2, 15, 2), r(17, 4, 17, 2), r(16, 6, 19, 2), r(6, 8, 40, 2),
        r(5, 10, 42, 2), r(5, 12, 44, 6), r(3, 18, 47, 2), r(2, 20, 48, 2), r(1, 22, 48, 2),
        r(0, 25, 52, 3), r(0, 28, 53, 6), r(2, 34, 50, 6), r(3, 40, 36, 2), r(5, 42, 34, 3),
        r(13, 46, 35, 14),
    ]),
    def('plantviolet_big', 'ground', 'textures/obstacles/plantviolet_big', 79, 90, [
        r(6, 70, 67, 20), r(12, 56, 55, 15), r(0, 50, 79, 6), r(2, 42, 75, 8),
        r(1, 21, 77, 21), r(2, 12, 75, 9), r(0, 0, 79, 12),
    ]),
    def('plantviolet_medium', 'ground', 'textures/obstacles/plantviolet_medium', 66, 75, [
        r(5, 58, 56, 17), r(10, 47, 47, 11), r(0, 42, 66, 5), r(2, 36, 62, 6),
        r(1, 18, 64, 19), r(1, 10, 64, 8), r(0, 0, 66, 10),
    ]),
    def('plantviolet_small', 'ground', 'textures/obstacles/plantviolet_small', 53, 60, [
        r(0, 0, 53, 38), r(8, 37, 37, 9), r(6, 46, 40, 6), r(4, 52, 45, 8),
    ]),
    // The cool guy: cap, aviators, moustache, gold chain, tattooed arms. Two frames: a glint
    // on the glasses and the pendant swinging. Drawn by tools/dude.py.
    def('dude', 'ground', 'textures/obstacles/dude', 60, 90, [
        r(18, 2, 24, 4), r(12, 6, 34, 10), r(4, 14, 42, 6), r(14, 20, 32, 22),
        r(8, 46, 44, 28), r(16, 74, 28, 14),
    ], 2, 60),
    def('bee_male', 'air', 'textures/obstacles/malebee', 61, 40, [r(3, 2, 55, 36)], 2, 62),
    def('bee_female', 'air', 'textures/obstacles/femalebee', 61, 40, [r(3, 2, 55, 36)], 2, 62),
];

export const GROUND_OBSTACLES = OBSTACLES.filter((d) => d.kind === 'ground');
export const AIR_OBSTACLES = OBSTACLES.filter((d) => d.kind === 'air');

const COIN_HITBOX = [r(3, 3, 30, 45)];
const GEM_HITBOX = [r(3, 0, 42, 48)];

export const COINS: readonly EntityDef[] = ['coinama', 'coinazu', 'coinroj', 'coingri', 'coinstrip']
    .map((n) => def(n, 'coin', `textures/pickups/${n}`, 48, 48, COIN_HITBOX, 4));

export const GEMS: readonly EntityDef[] = ['monedad', 'monedap', 'monedar']
    .map((n) => def(n, 'gem', `textures/pickups/${n}`, 48, 48, GEM_HITBOX, 5));

/** Drawn by tools/items.py. */
export const POWERUPS: readonly EntityDef[] = POWER_IDS
    .map((id) => def(id, 'power', `textures/pickups/power_${id}`, 48, 48, [r(2, 2, 44, 44)]));

export function powerDef(id: PowerId): EntityDef {
    return POWERUPS[POWER_IDS.indexOf(id)];
}

export const ALL_ENTITY_DEFS: readonly EntityDef[] = [...OBSTACLES, ...COINS, ...GEMS, ...POWERUPS];

/** Player hitboxes, offsets from the 200x160 frame's top-left (gCharacter.cpp). */
export const PLAYER_RUN_HITBOXES: readonly (readonly Rect[])[] = [
    [r(60, 112, 123, 24), r(127, 135, 23, 9), r(118, 144, 22, 6), r(112, 150, 16, 4), r(60, 134, 47, 26)],
    [
        r(81, 152, 21, 8), r(66, 148, 104, 4), r(66, 142, 104, 8), r(66, 138, 104, 4), r(66, 134, 98, 4),
        r(68, 130, 90, 4), r(70, 126, 82, 4), r(72, 122, 74, 4), r(76, 118, 68, 4), r(78, 114, 60, 4),
        r(82, 110, 50, 4), r(88, 106, 38, 4), r(94, 102, 18, 4),
    ],
    [
        r(72, 148, 70, 12), r(148, 150, 30, 4), r(72, 140, 110, 10), r(72, 136, 106, 4), r(72, 132, 100, 4),
        r(72, 128, 90, 4), r(72, 124, 84, 4), r(72, 120, 76, 4), r(72, 116, 66, 4), r(72, 112, 56, 4),
        r(72, 108, 48, 4), r(72, 104, 38, 4), r(72, 100, 30, 4),
    ],
];

export const PLAYER_AIR_HITBOXES: readonly Rect[] = [
    r(112, 96, 32, 4), r(100, 100, 50, 4), r(92, 104, 62, 6), r(84, 110, 74, 4), r(80, 114, 80, 4),
    r(138, 118, 20, 4), r(76, 118, 56, 4), r(74, 122, 58, 8), r(72, 130, 56, 4), r(66, 134, 50, 4),
    r(62, 138, 52, 4), r(66, 142, 44, 10), r(88, 152, 26, 8),
];
