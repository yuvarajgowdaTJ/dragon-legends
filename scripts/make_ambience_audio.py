# Regenerates the regional ambience loops in public/audio/ (original
# synthesis, no samples): ambience-{emerald,frozen,volcanic,desert,sky}.wav
# Run from anywhere:  python3 scripts/make_ambience_audio.py
#
# Every loop is mono 22050 Hz, 6-8 s, peak-normalised below clipping and
# seamless by construction:
#   * noise beds are FFT-filtered, so the signal is exactly periodic;
#   * amplitude LFOs use a whole number of cycles per loop;
#   * sustained tones are snapped to whole cycles per loop;
#   * one-shot events (chirps, chimes, crackles) are wrap-added, so a tail
#     that runs past the end continues at the start.
from pathlib import Path
import wave

import numpy as np

R = 22050  # sample rate (mono ambience; half the SFX rate is plenty)
OUT = Path(__file__).resolve().parents[1] / "public" / "audio"
rng = np.random.default_rng(20261229)


def timeline(dur):
    return np.arange(int(R * dur)) / R


def fft_noise(dur, shape):
    """Periodic noise bed: white noise shaped in the frequency domain.

    shape(freqs_hz) -> gain per bin. Because filtering happens on the DFT
    of exactly one loop, the result wraps sample-exactly.
    """
    n = int(R * dur)
    spec = np.fft.rfft(rng.standard_normal(n))
    freqs = np.fft.rfftfreq(n, 1 / R)
    return np.fft.irfft(spec * shape(freqs), n)


def band_gain(lo, hi, roll=1.0):
    """Smooth band-pass magnitude response between lo and hi Hz."""
    def shape(f):
        g = np.zeros_like(f)
        inside = (f >= lo) & (f <= hi)
        g[inside] = 1.0
        below = (f > 0) & (f < lo)
        g[below] = (f[below] / lo) ** (2 * roll)
        above = f > hi
        g[above] = (hi / f[above]) ** (2 * roll)
        return g
    return shape


def lfo(dur, cycles, depth, phase=0.0):
    """Amplitude modulation with a whole number of cycles per loop."""
    t = timeline(dur)
    return 1.0 + depth * np.sin(2 * np.pi * cycles * t / dur + phase)


def wrap_add(x, start, seg, amp=1.0):
    """Add seg at `start` seconds, wrapping past the end back to 0."""
    n = len(x)
    i0 = int(start * R) % n
    idx = (i0 + np.arange(len(seg))) % n
    np.add.at(x, idx, amp * seg)


def chirp(dur, f0, f1, wobble=0.0):
    """Short bird-like pitch glide with a soft bell envelope."""
    t = timeline(dur)
    u = t / dur
    freq = f0 * (f1 / f0) ** u
    if wobble:
        freq = freq * (1 + wobble * np.sin(2 * np.pi * 28 * t))
    phase = 2 * np.pi * np.cumsum(freq) / R
    env = np.sin(np.pi * u) ** 1.5
    return (np.sin(phase) + 0.25 * np.sin(2 * phase)) * env


def ping(dur, freq, decay, harmonics=((1, 1.0), (2, 0.35), (3, 0.12))):
    """Decaying struck tone (chime / sparkle)."""
    t = timeline(dur)
    x = sum(a * np.sin(2 * np.pi * freq * k * t) for k, a in harmonics)
    return x * np.exp(-t * decay) * np.minimum(1.0, t * 400)  # click-free attack


def snapped(freq, dur):
    """Nearest frequency completing a whole number of cycles in the loop."""
    return max(1, round(freq * dur)) / dur


def save(name, x, peak=0.85):
    x = np.nan_to_num(x).astype(float)
    top = np.abs(x).max()
    if top > 0:
        x = x * (peak / top)
    OUT.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(x, -1, 1) * 32767).astype("<i2")
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(R)
        w.writeframes(pcm.tobytes())
    # Loop-seam check: the wrap step should look like any other step.
    steps = np.abs(np.diff(x))
    wrap = abs(float(x[0] - x[-1]))
    print(name, "seconds", round(len(x) / R, 3),
          "rms", round(float(np.sqrt((x ** 2).mean())), 3),
          "peak", round(float(np.abs(x).max()), 3),
          "wrap_step", round(wrap, 5),
          "median_step", round(float(np.median(steps)), 5))


def emerald():
    """8 s: soft canopy wind, leaf rustle and scattered bird phrases."""
    dur = 8.0
    wind = fft_noise(dur, band_gain(80, 700)) * lfo(dur, 2, 0.35, 0.6)
    rustle = fft_noise(dur, band_gain(1800, 6500, roll=0.7)) \
        * lfo(dur, 3, 0.45, 2.1) * lfo(dur, 1, 0.3, 4.0)
    x = wind * 0.55 + rustle * 0.16
    # Bird phrases: little two/three-note figures at varied pitches.
    phrases = [
        (0.35, 3100, 4200), (0.62, 4200, 3400),
        (1.55, 2600, 3300), (1.85, 3300, 2900), (2.12, 2900, 3800),
        (3.30, 3700, 4600), (3.58, 4600, 3900),
        (4.75, 2400, 3100), (5.02, 3100, 2700),
        (5.95, 3400, 4300), (6.22, 4300, 3600), (6.50, 3600, 4100),
        (7.35, 2900, 3500),
    ]
    for start, f0, f1 in phrases:
        wrap_add(x, start, chirp(0.22, f0, f1, wobble=0.02), amp=0.16)
    # One distant, lower answering call.
    wrap_add(x, 2.9, chirp(0.4, 1500, 1150), amp=0.07)
    wrap_add(x, 6.9, chirp(0.4, 1350, 1050), amp=0.06)
    return x


def frozen():
    """8 s: thin polar wind with a whistle edge and sparse ice chimes."""
    dur = 8.0
    wind = fft_noise(dur, band_gain(120, 900)) * lfo(dur, 2, 0.4, 1.3)
    whistle = fft_noise(dur, band_gain(900, 2400, roll=1.6)) \
        * lfo(dur, 3, 0.55, 0.2) * lfo(dur, 1, 0.35, 2.8)
    x = wind * 0.5 + whistle * 0.20
    # Pentatonic ice chimes, long decays wrapped around the loop.
    notes = [(0.5, 1568), (1.7, 2093), (2.6, 1319), (3.9, 1760),
             (5.1, 2349), (6.0, 1568), (7.2, 1175)]
    for start, freq in notes:
        wrap_add(x, start, ping(2.2, freq, decay=2.4), amp=0.14)
    return x


def volcanic():
    """7 s: deep rumble bed, sub pulse, ember crackle and faint hiss."""
    dur = 7.0
    rumble = fft_noise(dur, band_gain(25, 160, roll=1.4)) \
        * lfo(dur, 2, 0.3, 0.9) * lfo(dur, 5, 0.15, 3.1)
    hiss = fft_noise(dur, band_gain(2500, 8000, roll=0.8)) * lfo(dur, 3, 0.4, 1.7)
    t = timeline(dur)
    sub = np.sin(2 * np.pi * snapped(38, dur) * t) * lfo(dur, 2, 0.35, 0.9)
    x = rumble * 0.9 + sub * 0.35 + hiss * 0.05
    # Crackles: tiny bright bursts with fast decay, wrap-added.
    for _ in range(46):
        start = rng.uniform(0, dur)
        seg_dur = rng.uniform(0.015, 0.06)
        seg = rng.standard_normal(int(R * seg_dur))
        seg = seg * np.exp(-timeline(seg_dur) * rng.uniform(60, 140))
        # crude one-pole brightening so pops read as embers, not thuds
        seg = np.diff(np.concatenate([[0.0], seg]))
        wrap_add(x, start, seg, amp=rng.uniform(0.05, 0.22))
    # Two slow magma glugs: low pitch-drop blips.
    for start in (1.8, 4.9):
        seg = chirp(0.55, 130, 62)
        wrap_add(x, start, seg, amp=0.30)
    return x


def desert():
    """8 s: warm dune wind, bands crossfading like shifting gusts."""
    dur = 8.0
    t = timeline(dur)
    low = fft_noise(dur, band_gain(90, 600))
    mid = fft_noise(dur, band_gain(500, 1800, roll=0.8))
    sand = fft_noise(dur, band_gain(3000, 7500, roll=0.7))
    # Whole-cycle crossfades keep every gust pattern loop-exact.
    gust = 0.5 + 0.5 * np.sin(2 * np.pi * 2 * t / dur + 0.8)
    gust2 = 0.5 + 0.5 * np.sin(2 * np.pi * 3 * t / dur + 2.4)
    x = (low * (0.45 + 0.35 * gust)
         + mid * (0.18 + 0.38 * gust * gust2)
         + sand * (0.04 + 0.13 * gust2 ** 2))
    # A far-off dry rattle of grit at the gust peaks.
    x = x * lfo(dur, 1, 0.18, 5.0)
    return x


def sky():
    """8 s: ethereal pad chord, airy shimmer and sparse sparkle pings."""
    dur = 8.0
    t = timeline(dur)
    # Aadd9-ish pad; every partial snapped to whole cycles per loop.
    pad = np.zeros_like(t)
    for freq, amp in [(220, 0.30), (330, 0.20), (440, 0.22), (494, 0.13),
                      (554, 0.16), (659, 0.10), (880, 0.06)]:
        f = snapped(freq, dur)
        pad += amp * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28))
    pad *= lfo(dur, 1, 0.25, 1.1) * lfo(dur, 2, 0.12, 3.6)
    air = fft_noise(dur, band_gain(3500, 9000, roll=0.6)) * lfo(dur, 2, 0.4, 0.4)
    x = pad * 0.8 + air * 0.035
    # Slow sparkle arpeggio over the pad.
    notes = [(0.4, 1320), (1.6, 1760), (2.9, 1568), (4.2, 2093),
             (5.5, 1760), (6.8, 1319)]
    for start, freq in notes:
        wrap_add(x, start,
                 ping(1.8, freq, decay=2.0,
                      harmonics=((1, 1.0), (2, 0.22), (4, 0.05))),
                 amp=0.10)
    return x


if __name__ == "__main__":
    save("ambience-emerald.wav", emerald(), peak=0.82)
    save("ambience-frozen.wav", frozen(), peak=0.82)
    save("ambience-volcanic.wav", volcanic(), peak=0.88)
    save("ambience-desert.wav", desert(), peak=0.85)
    save("ambience-sky.wav", sky(), peak=0.80)
