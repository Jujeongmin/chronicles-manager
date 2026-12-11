// Sound effects: short clips made with PixelLab (scripts/make-sfx.py turns them into small mono MP3s in
// src/assets/sfx). Each is decoded once, on the first tap, and played as a buffer through one gain.
import { onVolumeChange, volumes } from "./volume";
import hitA from "../../assets/sfx/hit_a_v1.mp3";
import hitB from "../../assets/sfx/hit_b_v1.mp3";
import crit from "../../assets/sfx/crit_v1.mp3";
import magic from "../../assets/sfx/magic_v1.mp3";
import cast from "../../assets/sfx/cast_v1.mp3";
import heal from "../../assets/sfx/heal_v1.mp3";
import die from "../../assets/sfx/die_v1.mp3";
import buy from "../../assets/sfx/buy_v1.mp3";
import click from "../../assets/sfx/click_v1.mp3";
import error from "../../assets/sfx/error_v1.mp3";
import turn from "../../assets/sfx/turn_v1.mp3";
import win from "../../assets/sfx/win_v1.mp3";
import lose from "../../assets/sfx/lose_v1.mp3";

const BASE_GAIN = 0.55;

export type SfxName = "hit" | "crit" | "magic" | "cast" | "die" | "buy" | "merge" | "click" | "error" | "heal" | "win" | "lose";

// Clips per sound (one is picked at random) and how loud it sits against the others: the files all peak
// at full scale, so these even out how loud they sound.
const CLIPS: Record<SfxName, { urls: string[]; gain: number }> = {
  hit: { urls: [hitA, hitB], gain: 0.55 },
  crit: { urls: [crit], gain: 0.85 },
  magic: { urls: [magic], gain: 0.35 },
  cast: { urls: [cast], gain: 0.4 },
  heal: { urls: [heal], gain: 0.4 },
  die: { urls: [die], gain: 0.55 },
  buy: { urls: [buy], gain: 0.7 },
  merge: { urls: [turn], gain: 0.3 },
  click: { urls: [click], gain: 0.9 },
  error: { urls: [error], gain: 0.45 },
  win: { urls: [win], gain: 0.6 },
  lose: { urls: [lose], gain: 0.3 },
};

// Battle hits come many at once: the same sound closer together than this is skipped.
const MIN_GAP_MS = 45;
const MUTE_KEY = "valhalla-draft-mute";

// The title's sound on/off switch is gone (the volume sliders in Settings replace it), so a mute saved
// by it is dropped: otherwise a player who once muted would have no way back to sound.
function readMuted(): boolean {
  try {
    localStorage.removeItem(MUTE_KEY);
  } catch {
    // Nothing saved, then.
  }
  return false;
}

class Sfx {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  // Decoded once per file and shared by every play.
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly last = new Map<SfxName, number>();
  muted = readMuted();

  // The shared audio context, once a tap has made one (music plays through it too).
  get audio(): AudioContext | null {
    return this.context;
  }

  // Browsers only allow sound after a tap. Called on every tap, key and click: a phone may not count
  // the first touch's pointerdown as one, and iOS leaves the context "interrupted" after a call.
  unlock(): void {
    if (!this.context) {
      const Ctor = window.AudioContext;
      if (!Ctor) return;
      // Safari 16.4+: play like media, so the ringer switch does not silence the game.
      try {
        const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
        if (session) session.type = "playback";
      } catch {
        // Older browsers: nothing to set.
      }
      this.context = new Ctor();
      this.master = this.context.createGain();
      this.master.gain.value = this.level();
      onVolumeChange(() => {
        if (this.master) this.master.gain.value = this.level();
      });
      this.master.connect(this.context.destination);
      void this.load(this.context);
    }
    if (this.context.state !== "running" && !document.hidden) void this.context.resume().catch(() => {});
  }

  private async load(context: AudioContext): Promise<void> {
    const urls = new Set(Object.values(CLIPS).flatMap((c) => c.urls));
    await Promise.all(
      [...urls].map(async (url) => {
        try {
          const data = await (await fetch(url)).arrayBuffer();
          this.buffers.set(url, await context.decodeAudioData(data));
        } catch {
          // That one stays silent.
        }
      }),
    );
  }

  // Tab hidden: stop the clock (battery, no sound in the background). Shown again: back on.
  setHidden(hidden: boolean): void {
    if (!this.context) return;
    if (hidden) void this.context.suspend().catch(() => {});
    else void this.context.resume().catch(() => {});
  }

  private level(): number {
    const v = volumes();
    return BASE_GAIN * v.master * v.sfx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch {
      // Only a preference.
    }
  }

  play(name: SfxName): void {
    const { context, master } = this;
    if (this.muted || !context || !master || context.state !== "running") return;
    const now = performance.now();
    if (now - (this.last.get(name) ?? -1000) < MIN_GAP_MS) return;
    const clip = CLIPS[name];
    const buffer = this.buffers.get(clip.urls[Math.floor(Math.random() * clip.urls.length)]);
    if (!buffer) return;
    this.last.set(name, now);
    const source = context.createBufferSource();
    source.buffer = buffer;
    // Battle sounds vary a little in pitch so a run of them does not sound like one loop.
    if (name === "hit" || name === "magic") source.playbackRate.value = 0.94 + Math.random() * 0.12;
    const gain = context.createGain();
    gain.gain.value = clip.gain;
    source.connect(gain).connect(master);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }
}

export const sfx = new Sfx();
