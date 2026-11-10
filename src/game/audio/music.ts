import { sfx } from "./sfx";
import { onVolumeChange, volumes } from "./volume";

// Background music: Nine Chronicles tracks streamed with <audio> elements (decoded on the fly, never
// held whole in memory), one element per track, cross-faded by volume. Starts on the first tap.

const BASE = "https://jujeongmin.github.io/nine-chronicles-assets/sounds/music/";
const BASE_VOLUME = 0.35;

function target(): number {
  const v = volumes();
  return BASE_VOLUME * v.master * v.music;
}
const FADE_MS = 700;

export type Track =
  | "bgm_title"
  | "bgm_shop"
  | "bgm_stage_green"
  | "bgm_jotunheim_01"
  | "bgm_muspelheim_01"
  | "bgm_pvp_win"
  | "bgm_pvp_lose";

const ONCE: Track[] = ["bgm_pvp_win", "bgm_pvp_lose"];

class Music {
  constructor() {
    // A moved slider applies at once to the track that is playing.
    onVolumeChange(() => {
      const el = this.current ? this.players.get(this.current) : null;
      if (el && !this.fades.has(el)) el.volume = target();
    });
  }

  private readonly players = new Map<Track, HTMLAudioElement>();
  private current: Track | null = null;
  private wanted: Track | null = null;
  private unlocked = false;
  private fades = new Map<HTMLAudioElement, number>();

  private element(track: Track): HTMLAudioElement {
    let el = this.players.get(track);
    if (!el) {
      el = new Audio();
      el.crossOrigin = "anonymous";
      el.preload = "none";
      el.loop = !ONCE.includes(track);
      el.src = `${BASE}${track}.ogg`;
      el.volume = 0;
      this.players.set(track, el);
    }
    return el;
  }

  private fade(el: HTMLAudioElement, to: number, then?: () => void): void {
    const running = this.fades.get(el);
    if (running) window.clearInterval(running);
    const from = el.volume;
    const start = performance.now();
    const timer = window.setInterval(() => {
      const k = Math.min(1, (performance.now() - start) / FADE_MS);
      el.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k >= 1) {
        window.clearInterval(timer);
        this.fades.delete(el);
        then?.();
      }
    }, 40);
    this.fades.set(el, timer);
  }

  // Called from a user gesture: browsers refuse to start audio before one.
  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    if (this.wanted) this.play(this.wanted);
  }

  play(track: Track): void {
    this.wanted = track;
    if (!this.unlocked || sfx.muted) return;
    if (this.current === track) return;
    const old = this.current ? this.players.get(this.current) : null;
    if (old) this.fade(old, 0, () => old.pause());
    const el = this.element(track);
    this.current = track;
    if (ONCE.includes(track)) el.currentTime = 0;
    el.play().then(
      () => this.fade(el, target()),
      () => {
        // Refused (no gesture yet, or the file could not load): try again on the next play().
        if (this.current === track) this.current = null;
      },
    );
  }

  // Follows the sound toggle.
  setMuted(muted: boolean): void {
    if (muted) {
      for (const el of this.players.values()) el.pause();
      this.current = null;
    } else if (this.wanted) {
      this.play(this.wanted);
    }
  }
}

export const music = new Music();
