import { Asset, AudioClip, EffectAsset, Rect, Size, SpriteFrame, TTFFont, Texture2D, Vec2, resources } from 'cc';
import { AudioClips, Sfx } from '../services/AudioService';

/** Texture paths under assets/resources that are not in the entity catalog. */
export const TEX = {
    bg: [1, 2, 3].map((i) => `textures/background/background_layer_${i}`),
    bgNear: 'textures/background/background_layer_4',
    ground: 'textures/background/ground',
    player: {
        idle: 'textures/player/idle',
        run: 'textures/player/run',
        jump: 'textures/player/jump',
        land: 'textures/player/land',
    },
    ui: {
        startBox: 'textures/ui/start/startmenubox',
        startButtons: 'textures/ui/start/start_menu_button_sheet',
        infoButton: 'textures/ui/start/info_button_sheet',
        pauseBox: 'textures/ui/pause/pausemenubox',
        pauseButtons: 'textures/ui/pause/pause_menu_button_sheet',
        optionsBox: 'textures/ui/options/optionsmenubox',
        optionsBack: 'textures/ui/options/back_button_sheet',
        bgmHandle: 'textures/ui/options/button_bgm',
        sfxHandle: 'textures/ui/options/button_sfx',
        loseBox: 'textures/ui/lose/gameoverbox',
        restart: 'textures/ui/lose/restart',
        stars: [1, 2, 3].map((i) => ({ off: `textures/ui/lose/${i}_off`, on: `textures/ui/lose/${i}_on` })),
        exitBox: 'textures/ui/exit/exitmenubox',
        exitButtons: 'textures/ui/exit/exit_menu_button_sheet',
        introduceBox: 'textures/ui/introduce/introducemenubox',
        introduceBack: 'textures/ui/introduce/back_button_sheet',
        hudPause: 'textures/ui/hud/pause_onclick',
        hudHome: 'textures/ui/hud/home_onclick',
        hudSound: 'textures/ui/hud/sound_onclick',
    },
};

const FONT_PATH = 'fonts/Planes_ValMore';
const LENS_PATH = 'effects/lens';
const BGM_PATH = 'audio/bgm';
const SFX_PATHS: Record<Sfx, string> = {
    jump: 'audio/jumpsound',
    lose: 'audio/losesound',
    coin0: 'audio/coin0',
    coin1: 'audio/coin1',
    coin2: 'audio/coin2',
    coin3: 'audio/coin3',
    coin4: 'audio/coin4',
    coin5: 'audio/coin5',
    coin6: 'audio/coin6',
    coin7: 'audio/coin7',
    gem: 'audio/gem',
    pass: 'audio/passsound',
    // The trick sounds are synthesised (a spring, a slide whistle, two blips, a wah-wah,
    // an engine, a cork, a splat, reality folding over, a near miss).
    boing: 'audio/boing',
    dive: 'audio/dive',
    nope: 'audio/nope',
    fake: 'audio/fake',
    zoom: 'audio/zoom',
    pop: 'audio/pop',
    squish: 'audio/squish',
    warp: 'audio/warp',
    tick: 'audio/tick',
};

function allTexturePaths(extra: readonly string[]): string[] {
    const ui = TEX.ui;
    const paths = [
        ...TEX.bg, TEX.bgNear, TEX.ground,
        ...Object.values(TEX.player),
        ...Object.values(ui).filter((v): v is string => typeof v === 'string'),
        ...ui.stars.flatMap((s) => [s.off, s.on]),
        ...extra,
    ];
    return [...new Set(paths)];
}

function load<T extends Asset>(paths: string[], type: new () => T, onProgress: (done: number) => void): Promise<T[]> {
    return new Promise((resolve, reject) => {
        resources.load(paths, type, (finished) => onProgress(finished), (err, assets) => {
            if (err) reject(err);
            else resolve(assets as T[]);
        });
    });
}

/**
 * Loads every texture, sound effect and the font up front (the music follows later), then hands out SpriteFrames cut from
 * the sheets with explicit rects. Textures are loaded as raw Texture2D (not the imported
 * sprite frames), so the importer's transparent-pixel trimming never shifts a sheet cell.
 */
export class Assets {
    font!: TTFFont;
    audio!: AudioClips;
    /** The camera lens shader; null if it could not be loaded (the game then runs without it). */
    lensEffect: EffectAsset | null = null;
    private readonly textures = new Map<string, Texture2D>();
    private readonly frames = new Map<string, SpriteFrame>();

    async loadAll(extraTextures: readonly string[], onProgress: (ratio: number) => void): Promise<void> {
        const texPaths = allTexturePaths(extraTextures);
        const sfxNames = Object.keys(SFX_PATHS) as Sfx[];
        const audioPaths = sfxNames.map((n) => SFX_PATHS[n]);
        const total = texPaths.length + audioPaths.length + 1;
        // Everything is fetched at once; each group reports how many of its files are in.
        const done = [0, 0, 0];
        const progress = (group: number) => (finished: number): void => {
            done[group] = finished;
            onProgress(Math.min(1, (done[0] + done[1] + done[2]) / total));
        };
        const lens = load([LENS_PATH], EffectAsset, () => undefined).catch((err) => {
            console.warn('Lens effect not available', err);
            return [null];
        });
        const [textures, [font], clips, [lensEffect]] = await Promise.all([
            load(texPaths.map((p) => `${p}/texture`), Texture2D, progress(0)),
            load([FONT_PATH], TTFFont, progress(1)),
            load(audioPaths, AudioClip, progress(2)),
            lens,
        ]);
        textures.forEach((t, i) => this.textures.set(texPaths[i], t));
        this.font = font;
        const sfx = {} as Record<Sfx, AudioClip>;
        sfxNames.forEach((name, i) => { sfx[name] = clips[i]; });
        this.audio = { bgm: null, sfx };
        this.lensEffect = lensEffect;
        onProgress(1);
    }

    /** The music is by far the biggest file: it is fetched once the game is on screen. */
    loadMusic(): Promise<AudioClip> {
        return load([BGM_PATH], AudioClip, () => undefined).then(([clip]) => clip);
    }

    texture(path: string): Texture2D {
        const t = this.textures.get(path);
        if (!t) throw new Error(`Texture not loaded: ${path}`);
        return t;
    }

    /** A cell of a sheet; rect in pixels from the image's top-left corner. Cached. */
    frame(path: string, x = 0, y = 0, w?: number, h?: number): SpriteFrame {
        const tex = this.texture(path);
        const fw = w ?? tex.width - x;
        const fh = h ?? tex.height - y;
        const key = `${path}#${x},${y},${fw},${fh}`;
        let sf = this.frames.get(key);
        if (!sf) {
            sf = new SpriteFrame();
            sf.reset({ texture: tex, rect: new Rect(x, y, fw, fh), originalSize: new Size(fw, fh), offset: new Vec2(0, 0), isRotate: false });
            this.frames.set(key, sf);
        }
        return sf;
    }

    /** Frames laid out in a row (stride = distance between cells). */
    row(path: string, count: number, w: number, h: number, stride = w, y = 0): SpriteFrame[] {
        return Array.from({ length: count }, (_, i) => this.frame(path, i * stride, y, w, h));
    }

    /** Frames laid out in a column. */
    column(path: string, count: number, w: number, h: number, stride = h, x = 0): SpriteFrame[] {
        return Array.from({ length: count }, (_, i) => this.frame(path, x, i * stride, w, h));
    }
}
