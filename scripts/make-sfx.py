"""Turns the PixelLab sound effects (44.1 kHz stereo WAV) into the small mono MP3s the game loads from
src/assets/sfx: leading silence cut, peak brought to -1 dBFS (loudnorm is no use on clips this
short: it left them near silent). How loud each sits in the game is CLIPS in src/game/audio/sfx.ts.
Needs ffmpeg on PATH.

    python scripts/make-sfx.py <folder of downloaded WAVs named like the outputs, e.g. hit_a_v1.wav>

A changed clip gets a new name (_v2) so no player keeps an old copy.
"""
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "assets" / "sfx"

TRIM = "silenceremove=start_periods=1:start_threshold=-45dB"


def peak_db(wav: pathlib.Path) -> float:
    result = subprocess.run(["ffmpeg", "-i", str(wav), "-af", "volumedetect", "-f", "null", "-"],
                            capture_output=True, text=True, check=True)
    line = next(l for l in result.stderr.splitlines() if "max_volume" in l)
    return float(line.split("max_volume:")[1].split("dB")[0])


def main(source: pathlib.Path) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for wav in sorted(source.glob("*.wav")):
        out = OUT / f"{wav.stem}.mp3"
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-af", f"{TRIM},volume={-1 - peak_db(wav):.2f}dB,areverse,afade=t=in:d=0.01,areverse",
             "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k", str(out)],
            check=True,
        )
        print(f"{out.name}: {out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]))
