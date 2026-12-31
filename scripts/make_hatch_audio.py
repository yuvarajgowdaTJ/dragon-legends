# Regenerates the hatch-sequence WAVs in public/audio/ (original synthesis, no samples).
# Run from anywhere:  python3 scripts/make_hatch_audio.py
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

R = 32000  # sample rate, matches make_roar.py
OUT = Path(__file__).resolve().parents[1] / "public" / "audio"
rng = np.random.default_rng(7)


def band(x, lo, hi):
    return sosfilt(butter(2, [lo, hi], "bandpass", fs=R, output="sos"), x)


def timeline(dur):
    return np.arange(int(R * dur)) / R


def add_tone(x, start, freq, dur, amp=1.0, decay=4.0, harmonics=(1.0, 0.35, 0.12)):
    """Add a decaying harmonic tone (a chime/sparkle note) into buffer x."""
    i0 = int(start * R)
    n = min(int(dur * R), len(x) - i0)
    if n <= 0:
        return
    t = np.arange(n) / R
    env = (1 - np.exp(-t * 180)) * np.exp(-decay * t)  # soft attack, long ring
    tone = sum(a * np.sin(2 * np.pi * freq * (k + 1) * t) for k, a in enumerate(harmonics))
    x[i0 : i0 + n] += amp * env * tone


def add_glide(x, start, dur, f_curve, amp=1.0):
    """Add a pitch-gliding sine (a chirp); f_curve maps 0..1 progress to Hz."""
    i0 = int(start * R)
    n = min(int(dur * R), len(x) - i0)
    if n <= 0:
        return
    t = np.arange(n) / R
    u = t / dur
    freq = f_curve(u) * (1 + 0.015 * np.sin(2 * np.pi * 28 * t))  # gentle vibrato
    phase = 2 * np.pi * np.cumsum(freq) / R
    env = np.sin(np.pi * u) ** 1.5
    x[i0 : i0 + n] += amp * env * (np.sin(phase) + 0.25 * np.sin(2 * phase))


def whoosh(dur, swell=1.0):
    """Filtered-noise sweep: low band early, bright band late, bell envelope."""
    t = timeline(dur)
    u = t / dur
    noise = rng.standard_normal(len(t))
    x = (
        band(noise, 300, 900) * (1 - u) ** 2
        + band(noise, 900, 2600) * np.sin(np.pi * u)
        + band(noise, 2600, 7000) * u**2
    )
    return swell * x * np.sin(np.pi * u) ** 1.4


def save(name, x):
    x = np.nan_to_num(x)
    fade = min(len(x), int(R * 0.008))  # 8 ms edge fades, no clicks
    ramp = np.linspace(0, 1, fade)
    x[:fade] *= ramp
    x[-fade:] *= ramp[::-1]
    peak = np.abs(x).max()
    if peak > 0:
        x = x * (0.92 / peak)
    OUT.mkdir(parents=True, exist_ok=True)
    wavfile.write(OUT / name, R, (x * 32767).astype(np.int16))
    print(name, "seconds", round(len(x) / R, 3),
          "rms", round(float(np.sqrt((x**2).mean())), 3), "peak", 0.92)


def egg_crack():
    """~0.8 s: irregular shell snaps that grow, ending in the big crack."""
    dur = 0.8
    t = timeline(dur)
    x = np.zeros(len(t))
    crackle = band(rng.standard_normal(len(t)), 1500, 8000)
    body = band(rng.standard_normal(len(t)), 500, 2200)
    snaps = [(0.04, 0.35), (0.15, 0.45), (0.26, 0.55),
             (0.39, 0.7), (0.52, 0.85), (0.65, 1.3)]  # (time, strength)
    for start, amp in snaps:
        i0 = int(start * R)
        n = min(int(0.09 * R), len(t) - i0)
        decay = np.exp(-np.arange(n) / R * 90)
        x[i0 : i0 + n] += amp * decay * (crackle[i0 : i0 + n] * 1.4 + body[i0 : i0 + n] * 0.7)
        # brittle shell resonance ping, higher as the cracks spread
        add_tone(x, start, rng.uniform(1900, 3400), 0.07, amp=0.22 * amp,
                 decay=70, harmonics=(1.0, 0.4))
    for _ in range(36):  # tiny micro-crackles between the main snaps
        start = rng.uniform(0.03, 0.72)
        i0 = int(start * R)
        n = min(int(0.02 * R), len(t) - i0)
        x[i0 : i0 + n] += rng.uniform(0.05, 0.18) * np.exp(-np.arange(n) / R * 220) * crackle[i0 : i0 + n]
    # low thump under the final break
    i0 = int(0.65 * R)
    tt = np.arange(len(t) - i0) / R
    x[i0:] += 0.55 * np.sin(2 * np.pi * 135 * tt) * np.exp(-tt * 26)
    return x


def hatch_magic():
    """~2.5 s: rising pentatonic shimmer arpeggio over a soft whoosh."""
    dur = 2.5
    x = whoosh(dur, swell=0.32)
    notes = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98, 2093.00]  # C E G C E G C
    for i, freq in enumerate(notes):
        add_tone(x, 0.15 + i * 0.23, freq, dur - 0.15 - i * 0.23,
                 amp=0.5 + 0.05 * i, decay=2.6)
    for _ in range(26):  # random high sparkles
        add_tone(x, rng.uniform(0.2, 2.1), rng.uniform(2600, 5200), 0.35,
                 amp=rng.uniform(0.04, 0.11), decay=11, harmonics=(1.0, 0.3))
    return x


def baby_chirp():
    """~0.7 s: two cute upward chirps, the second brighter."""
    x = np.zeros(len(timeline(0.7)))
    add_glide(x, 0.05, 0.26, lambda u: np.interp(u, [0, 0.55, 1], [1350, 2150, 1650]), amp=0.85)
    add_glide(x, 0.38, 0.27, lambda u: np.interp(u, [0, 0.55, 1], [1550, 2450, 1900]), amp=1.0)
    return x


def rarity_reveal():
    """~1.8 s: rising chime fanfare landing on a bright final chord."""
    dur = 1.8
    x = whoosh(dur, swell=0.14)
    notes = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98]  # C E G C E G
    for i, freq in enumerate(notes):
        add_tone(x, 0.05 + i * 0.16, freq, dur - 0.05 - i * 0.16,
                 amp=0.55, decay=3.2)
    for freq in (1046.50, 1318.51, 1567.98, 2093.00):  # final chord
        add_tone(x, 1.02, freq, dur - 1.02, amp=0.42, decay=2.4)
    t = timeline(dur)  # warm root swell underneath
    x += 0.22 * np.sin(2 * np.pi * 261.63 * t) * np.sin(np.pi * t / dur) ** 2
    for _ in range(14):
        add_tone(x, rng.uniform(0.9, 1.55), rng.uniform(2800, 5600), 0.3,
                 amp=rng.uniform(0.03, 0.08), decay=12, harmonics=(1.0, 0.3))
    return x


if __name__ == "__main__":
    save("egg-crack.wav", egg_crack())
    save("hatch-magic.wav", hatch_magic())
    save("baby-chirp.wav", baby_chirp())
    save("rarity-reveal.wav", rarity_reveal())
