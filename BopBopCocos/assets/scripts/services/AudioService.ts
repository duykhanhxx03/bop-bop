import { AudioClip, AudioSource, Node } from 'cc';
import { SaveData } from './SaveData';

export type Sfx =
    | 'jump' | 'lose' | 'pass'
    // A row of coins climbs these eight notes; `gem` is for gems and power-ups.
    | 'coin0' | 'coin1' | 'coin2' | 'coin3' | 'coin4' | 'coin5' | 'coin6' | 'coin7' | 'gem'
    | 'boing' | 'dive' | 'nope' | 'fake' | 'zoom' | 'pop' | 'squish' | 'warp' | 'tick';

export interface AudioClips {
    /** null until it has been fetched (see setMusic). */
    bgm: AudioClip | null;
    sfx: Record<Sfx, AudioClip>;
}

/**
 * Background music and sound effects with separate volumes and a mute switch
 * (replaces LSound and the SDL_mixer volume plumbing).
 */
export class AudioService {
    private readonly music: AudioSource;
    private readonly effects: AudioSource;
    private musicVol: number;
    private sfxVol: number;
    private isMuted: boolean;
    private wantsMusic = false;

    constructor(host: Node, private readonly clips: AudioClips, private readonly save: SaveData) {
        this.music = host.addComponent(AudioSource);
        this.music.clip = clips.bgm;
        this.music.loop = true;
        this.music.playOnAwake = false;
        this.effects = host.addComponent(AudioSource);
        this.effects.playOnAwake = false;

        this.musicVol = save.musicVolume;
        this.sfxVol = save.sfxVolume;
        this.isMuted = save.muted;
        this.apply();
    }

    get musicVolume(): number { return this.musicVol; }
    get sfxVolume(): number { return this.sfxVol; }
    get muted(): boolean { return this.isMuted; }

    /** Starts the music if it is not playing (browsers only allow it after a user gesture). */
    ensureMusic(): void {
        this.wantsMusic = true;
        if (this.music.clip && !this.music.playing) this.music.play();
    }

    /** The music has arrived: it starts at once if it was already asked for. */
    setMusic(clip: AudioClip): void {
        this.music.clip = clip;
        if (this.wantsMusic) this.music.play();
    }

    /** @param volume share of the effects volume, for sounds that come often */
    play(name: Sfx, volume = 1): void {
        if (this.isMuted || this.sfxVol <= 0) return;
        this.effects.playOneShot(this.clips.sfx[name], volume);
    }

    setMusicVolume(v: number): void {
        this.musicVol = clamp01(v);
        this.isMuted = false;
        this.apply();
    }

    setSfxVolume(v: number): void {
        this.sfxVol = clamp01(v);
        this.isMuted = false;
        this.apply();
    }

    setMuted(muted: boolean): void {
        this.isMuted = muted;
        this.apply();
    }

    private apply(): void {
        this.music.volume = this.isMuted ? 0 : this.musicVol;
        this.effects.volume = this.isMuted ? 0 : this.sfxVol;
        this.save.setAudio(this.musicVol, this.sfxVol, this.isMuted);
    }
}

function clamp01(v: number): number {
    return Math.min(1, Math.max(0, v));
}
