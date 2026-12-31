# Regenerates the flight WAVs in public/audio/ (original synthesis, no samples).
# Run from anywhere:  python3 scripts/make_flight_audio.py
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

R = 32000  # sample rate, matches make_hatch_audio.py / make_roar.py
OUT = Path(__file__).resolve().parents[1] / "public" / "audio"
rng = np.random.default_rng(11)


def band(x, lo, hi):
    return sosfilt(butter(2, [lo, hi], "bandpass", fs=R, output="sos"), x)


def lowpass(x, hi):
    return sosfilt(butter(2, hi, "lowpass", fs=R, output="sos"), x)


def timeline(dur):
    return np.arange(int(R * dur)) / R


def add_into(x, start, seg, amp=1.0):
    i0 = int(start * R)
    n = min(len(seg), len(x) - i0)
    if n > 0:
        x[i0 : i0 + n] += amp * seg[:n]


def sweep_tone(dur, f0, f1, harmonics=(1.0,)):
    """Harmonic tone whose pitch glides f0 -> f1 (exponential) over dur."""
    t = timeline(dur)
    freq = f0 * (f1 / f0) ** (t / dur)
    phase = 2 * np.pi * np.cumsum(freq) / R
    return sum(a * np.sin((k + 1) * phase) for k, a in enumerate(harmonics))


def save(name, x, peak=0.92, loop=False):
    x = np.nan_to_num(x).astype(float)
    if not loop:  # 8 ms edge fades, no clicks (a loop must stay seamless)
        fade = min(len(x), int(R * 0.008))
        ramp = np.linspace(0, 1, fade)
        x[:fade] *= ramp
        x[-fade:] *= ramp[::-1]
    top = np.abs(x).max()
    if top > 0:
        x = x * (peak / top)
    OUT.mkdir(parents=True, exist_ok=True)
    wavfile.write(OUT / name, R, (x * 32767).astype(np.int16))
    print(name, "seconds", round(len(x) / R, 3),
          "rms", round(float(np.sqrt((x**2).mean())), 3), "peak", peak)


def flap_segment(dur):
    """One powerful wingbeat: noise swell sweeping bright -> deep, soft attack."""
    t = timeline(dur)
    u = t / dur
    noise = rng.standard_normal(len(t) + R // 2)[R // 2:]  # skip filter warm-up
    x = (
        band(noise, 1800, 5200) * (1 - u) ** 2          # feather hiss, early
        + band(noise, 600, 1800) * np.sin(np.pi * u)    # mid whoosh
        + band(noise, 110, 600) * u**1.5 * 1.6          # deep air push, late
    )
    env = np.sin(np.pi * u**0.75) ** 1.3  # soft attack, peak ~40% through
    # low body thump under the downstroke, pitch dropping as the wing bites
    x = x * env + 0.35 * sweep_tone(dur, 95, 52) * np.sin(np.pi * u) ** 2
    return x


def wing_flap():
    """~0.7 s: a single wingbeat whoosh."""
    return flap_segment(0.7)


def wind_loop():
    """~4 s: seamless filtered-noise wind bed for looping in flight."""
    dur, cross = 4.0, 0.6  # crossfade length folded back over the head
    n, m = int(R * dur), int(R * cross)
    # generate extra noise so the tail can wrap into the head sample-exactly
    noise = rng.standard_normal(n + m + R)[R:]  # drop 1 s filter warm-up
    x = (
        lowpass(noise, 420) * 1.5
        + band(noise, 420, 1400) * 0.8
        + band(noise, 1400, 4200) * 0.28
    )
    y = x[:n].copy()
    ramp = np.linspace(0, 1, m)
    y[:m] = x[:m] * ramp + x[n : n + m] * (1 - ramp)  # y[-1] -> y[0] is continuous
    t = timeline(dur)
    # slow gusts; whole cycles per loop so the modulation wraps seamlessly too
    gust = 1 + 0.22 * np.sin(2 * np.pi * 2 * t / dur + 0.7) \
             + 0.13 * np.sin(2 * np.pi * 3 * t / dur + 2.1)
    return y * gust


def grunt(dur, f0=135, f1=185):
    """Soft dragon grunt: low harmonic glide with a throaty growl AM."""
    t = timeline(dur)
    u = t / dur
    freq = np.interp(u, [0, 0.45, 1], [f0, f1, f1 * 0.82])
    freq = freq * (1 + 0.02 * np.sin(2 * np.pi * 11 * t))  # loose vibrato
    phase = 2 * np.pi * np.cumsum(freq) / R
    tone = sum(a * np.sin((k + 1) * phase)
               for k, a in enumerate((1.0, 0.55, 0.3, 0.15, 0.07)))
    growl = 1 - 0.35 * (0.5 + 0.5 * np.sin(2 * np.pi * 27 * t)) ** 2
    env = np.sin(np.pi * u**0.85) ** 1.2
    breath = band(rng.standard_normal(len(t)), 500, 1600) * 0.12
    return (tone * growl + breath) * env


def takeoff():
    """~1.6 s: wingbeats accelerating into a rising whoosh, grunt underneath."""
    dur = 1.6
    x = np.zeros(len(timeline(dur)))
    beats = [(0.02, 0.55, 0.75), (0.44, 0.48, 0.95),
             (0.79, 0.42, 1.15), (1.09, 0.38, 1.3)]  # (start, length, strength)
    for start, length, amp in beats:
        add_into(x, start, flap_segment(length), amp)
    # rising whoosh as she leaves the ground: deep band hands over to bright
    t = timeline(dur)
    u = t / dur
    noise = rng.standard_normal(len(t) + R // 2)[R // 2:]
    rise = (
        band(noise, 200, 800) * (1 - u) ** 1.5
        + band(noise, 800, 3000) * u**1.5
        + band(noise, 3000, 7500) * u**3 * 0.7
    )
    x += 0.55 * rise * np.sin(np.pi * u**0.7) ** 1.6
    add_into(x, 0.5, grunt(0.7), 0.5)  # effort grunt on the hard beats
    return x


def landing():
    """~0.9 s: wing-brake whoosh that cuts off into a ground thud."""
    dur = 0.9
    x = np.zeros(len(timeline(dur)))
    # brake: big swell peaking late, then a fast cut as the feet touch down
    brake_dur = 0.62
    t = timeline(brake_dur)
    u = t / brake_dur
    noise = rng.standard_normal(len(t) + R // 2)[R // 2:]
    brake = (
        band(noise, 1500, 5000) * (1 - u) ** 1.5
        + band(noise, 500, 1600) * np.sin(np.pi * u)
        + band(noise, 100, 520) * u**2 * 1.7
    )
    env = np.sin(np.pi * u**1.6 / 2) ** 1.2 * (1 - np.clip((u - 0.88) / 0.12, 0, 1))
    add_into(x, 0.0, brake * env, 1.1)
    # thud at touchdown: dropping low sine + muffled noise burst + grit
    hit = 0.58
    thud_dur = dur - hit
    tt = timeline(thud_dur)
    thud = sweep_tone(thud_dur, 82, 38) * np.exp(-tt * 13)
    burst = lowpass(rng.standard_normal(len(tt)), 480) * np.exp(-tt * 30)
    grit = band(rng.standard_normal(len(tt)), 900, 3800) * np.exp(-tt * 55) * 0.35
    add_into(x, hit, thud * 1.2 + burst * 0.9 + grit, 1.0)
    # faint settling rustle after the thud
    add_into(x, 0.72, band(rng.standard_normal(int(R * 0.18)), 600, 2600)
             * np.sin(np.pi * timeline(0.18) / 0.18) ** 2, 0.12)
    return x


def zephyra_call():
    """~1.4 s: friendly two-syllable call, pitch gliding up then settling."""
    dur = 1.4
    t = timeline(dur)
    u = t / dur
    # "mrr-oo?": rise, dip between syllables, brighter rise, gentle fall
    freq = np.interp(u, [0, 0.22, 0.42, 0.55, 0.78, 1],
                     [300, 470, 390, 340, 590, 440])
    vibrato = 1 + 0.018 * np.clip((u - 0.15) / 0.3, 0, 1) * np.sin(2 * np.pi * 6.5 * t)
    phase = 2 * np.pi * np.cumsum(freq * vibrato) / R
    tone = sum(a * np.sin((k + 1) * phase)
               for k, a in enumerate((1.0, 0.52, 0.3, 0.16, 0.08, 0.04)))
    tone += 0.3 * np.sin(phase / 2)  # warm sub-octave body
    growl = 1 - 0.16 * (0.5 + 0.5 * np.sin(2 * np.pi * 23 * t)) ** 2
    # envelope with a soft dip between the two syllables
    env = np.interp(u, [0, 0.1, 0.4, 0.5, 0.62, 0.85, 1],
                    [0, 1, 0.92, 0.45, 1, 0.8, 0]) ** 1.1
    breath = band(rng.standard_normal(len(t)), 900, 3000) * 0.05
    return (tone * growl + breath) * env


if __name__ == "__main__":
    save("wing-flap.wav", wing_flap())
    save("wind-loop.wav", wind_loop(), peak=0.6, loop=True)
    save("takeoff.wav", takeoff())
    save("landing.wav", landing())
    # lower peak: the harmonic stack has a low crest factor, so it would
    # otherwise sound far louder than the noise-based sounds at equal peak
    save("zephyra-call.wav", zephyra_call(), peak=0.7)
