# Regenerates the combat WAVs in public/audio/ (original synthesis, no samples).
# Run from anywhere:  python3 scripts/make_combat_audio.py
# Mono 22050 Hz, peak-normalized per sound (no clipping); boss-music is a
# seamless ~8 s loop (segment tails wrap, drone frequencies complete whole
# cycles per loop).
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

R = 22050  # sample rate for combat one-shots / boss loop
OUT = Path(__file__).resolve().parents[1] / "public" / "audio"
rng = np.random.default_rng(23)


def band(x, lo, hi):
    return sosfilt(butter(2, [lo, hi], "bandpass", fs=R, output="sos"), x)


def lowpass(x, hi):
    return sosfilt(butter(2, hi, "lowpass", fs=R, output="sos"), x)


def highpass(x, lo):
    return sosfilt(butter(2, lo, "highpass", fs=R, output="sos"), x)


def timeline(dur):
    return np.arange(int(R * dur)) / R


def noise(dur):
    # extra headroom so filters are warmed up before the audible part
    return rng.standard_normal(len(timeline(dur)) + R // 2)[R // 2:]


def add_into(x, start, seg, amp=1.0):
    i0 = int(start * R)
    n = min(len(seg), len(x) - i0)
    if n > 0:
        x[i0 : i0 + n] += amp * seg[:n]


def wrap_add(x, start, seg, amp=1.0):
    """add_into for loops: the tail wraps back over the head, sample-exact."""
    i0 = int(start * R) % len(x)
    idx = (i0 + np.arange(len(seg))) % len(x)
    np.add.at(x, idx, amp * seg)


def sweep_tone(dur, f0, f1, harmonics=(1.0,)):
    """Harmonic tone whose pitch glides f0 -> f1 (exponential) over dur."""
    t = timeline(dur)
    freq = f0 * (f1 / f0) ** (t / dur)
    phase = 2 * np.pi * np.cumsum(freq) / R
    return sum(a * np.sin((k + 1) * phase) for k, a in enumerate(harmonics))


def bell(dur, freq, decay=6.0):
    """Inharmonic bell/pluck partials with exponential decay."""
    t = timeline(dur)
    x = sum(a * np.sin(2 * np.pi * freq * m * t)
            for m, a in [(1.0, 1.0), (2.02, 0.5), (2.94, 0.24), (4.2, 0.11)])
    return x * np.exp(-t * decay)


def drum(dur, f0=125, f1=44):
    """War-drum thump: pitch-dropping sine plus a muffled skin burst."""
    t = timeline(dur)
    return (sweep_tone(dur, f0, f1) * np.exp(-t * 9)
            + lowpass(noise(dur), 520) * np.exp(-t * 26) * 0.7)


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


def swing():
    """~0.34 s: fast blade whoosh, bright hiss falling into a mid swish."""
    dur = 0.34
    t, u = timeline(dur), timeline(dur) / dur
    n = noise(dur)
    x = (band(n, 2600, 7600) * (1 - u) ** 1.6
         + band(n, 900, 3200) * np.sin(np.pi * u)
         + band(n, 320, 1100) * u ** 2 * 0.8)
    return x * np.sin(np.pi * u ** 0.8) ** 1.4


def heavy():
    """~0.6 s: slow heavy swing, deep air displacement, weight at the end."""
    dur = 0.6
    t, u = timeline(dur), timeline(dur) / dur
    n = noise(dur)
    x = (band(n, 1400, 4200) * (1 - u) ** 2 * 0.7
         + band(n, 420, 1600) * np.sin(np.pi * u)
         + band(n, 90, 480) * u ** 1.6 * 1.8)
    x = x * np.sin(np.pi * u ** 0.72) ** 1.2
    add_into(x, 0.40, sweep_tone(0.2, 105, 44) * np.exp(-timeline(0.2) * 11), 0.55)
    return x


def hit():
    """~0.3 s: solid impact — thud, crack, faint metallic ring."""
    dur = 0.3
    t = timeline(dur)
    x = sweep_tone(dur, 165, 52) * np.exp(-t * 16) * 1.25
    x += band(noise(dur), 1700, 6200) * np.exp(-t * 55) * 0.85
    x += lowpass(noise(dur), 700) * np.exp(-t * 30) * 0.8
    for f, a in [(618, 0.16), (934, 0.11), (1417, 0.07)]:
        x += a * np.sin(2 * np.pi * f * t) * np.exp(-t * 22)
    return x


def enemy_hit():
    """~0.38 s: creature yelp — pitch drops fast, throaty growl underneath."""
    dur = 0.38
    t, u = timeline(dur), timeline(dur) / dur
    freq = np.interp(u, [0, 0.18, 1], [540, 610, 235])
    phase = 2 * np.pi * np.cumsum(freq) / R
    tone = sum(a * np.sin((k + 1) * phase)
               for k, a in enumerate((1.0, 0.55, 0.32, 0.16)))
    growl = 1 - 0.4 * (0.5 + 0.5 * np.sin(2 * np.pi * 31 * t)) ** 2
    env = np.interp(u, [0, 0.08, 0.55, 1], [0, 1, 0.75, 0]) ** 1.1
    return (tone * growl + band(noise(dur), 900, 3200) * 0.18) * env


def enemy_defeat():
    """~1.15 s: descending wail dissolving into falling sparkles + soft thud."""
    dur = 1.15
    x = np.zeros(len(timeline(dur)))
    t, u = timeline(0.95), timeline(0.95) / 0.95
    freq = np.interp(u, [0, 0.2, 1], [430, 470, 88]) * (1 + 0.03 * np.sin(2 * np.pi * 9 * t))
    phase = 2 * np.pi * np.cumsum(freq) / R
    tone = sum(a * np.sin((k + 1) * phase)
               for k, a in enumerate((1.0, 0.5, 0.26, 0.12)))
    env = np.interp(u, [0, 0.1, 0.6, 1], [0, 1, 0.65, 0]) ** 1.2
    add_into(x, 0, tone * env, 0.85)
    add_into(x, 0.05, drum(0.4, 95, 40), 0.5)               # body drops
    for i, f in enumerate([1568, 1175, 880, 659]):           # dissolve sparkles
        add_into(x, 0.30 + i * 0.16, bell(0.45, f, decay=9), 0.30)
    add_into(x, 0.25, highpass(noise(0.85), 3200)
             * np.sin(np.pi * timeline(0.85) / 0.85) ** 2, 0.16)
    return x


def breath():
    """~1.25 s: dragon fire-breath — roaring noise swell, crackle, sub rumble."""
    dur = 1.25
    t, u = timeline(dur), timeline(dur) / dur
    n = noise(dur)
    env = np.interp(u, [0, 0.16, 0.72, 1], [0, 1, 0.85, 0]) ** 1.15
    x = (band(n, 110, 520) * 1.7 + band(n, 520, 1900) * 1.05
         + band(n, 1900, 5600) * 0.42) * env
    # crackle: sparse random pops, band-limited so they snap rather than click
    pops = (rng.random(len(t)) < 0.0016) * rng.standard_normal(len(t))
    x += band(pops, 900, 5200) * env * 2.4
    x += 0.5 * np.sin(2 * np.pi * 54 * t) * env              # chest rumble
    growl = 1 - 0.28 * (0.5 + 0.5 * np.sin(2 * np.pi * 23 * t)) ** 2
    return x * growl


def wingblast():
    """~0.85 s: one huge wingbeat gust shoving air forward, echo gust after."""
    dur = 0.85
    x = np.zeros(len(timeline(dur)))
    for start, length, amp in [(0.0, 0.62, 1.15), (0.42, 0.43, 0.5)]:
        u = timeline(length) / length
        n = noise(length)
        gust = (band(n, 1700, 5200) * (1 - u) ** 2
                + band(n, 520, 1800) * np.sin(np.pi * u)
                + band(n, 85, 520) * u ** 1.5 * 1.9)
        gust = gust * np.sin(np.pi * u ** 0.72) ** 1.25
        gust += 0.4 * sweep_tone(length, 92, 46) * np.sin(np.pi * u) ** 2
        add_into(x, start, gust, amp)
    return x


def roar_ability():
    """~1.7 s: ability roar — lower and punchier than Zephyra's call/roar,
    layered fifth + sub so it reads as a power move, not a greeting."""
    dur = 1.7
    t, u = timeline(dur), timeline(dur) / dur
    freq = np.interp(u, [0, 0.16, 0.55, 1], [72, 132, 108, 54])
    freq = freq * (1 + 0.02 * np.sin(2 * np.pi * 13 * t))
    phase = 2 * np.pi * np.cumsum(freq) / R
    voice = sum(a * np.tanh(2.2 * np.sin(m * phase))
                for m, a in [(1.0, 1.0), (1.5, 0.45), (2.0, 0.4), (3.0, 0.18)])
    voice += 0.65 * np.sin(phase / 2)                        # sub-octave weight
    growl = 1 - 0.42 * (0.5 + 0.5 * np.sin(2 * np.pi * 26 * t)) ** 2
    env = np.interp(u, [0, 0.14, 0.62, 1], [0, 1, 0.9, 0]) ** 1.15
    breath_n = band(noise(dur), 300, 2600) * 0.32
    shimmer = sweep_tone(dur, 880, 1760) * np.sin(np.pi * u) ** 2 * 0.05
    return (voice * growl + breath_n) * env + shimmer


def shield():
    """~0.75 s: magic shield chime — rising bells over a warm held chord."""
    dur = 0.75
    x = np.zeros(len(timeline(dur)))
    t = timeline(dur)
    for i, f in enumerate([1318.5, 1760.0, 2637.0]):         # E6 A6 E7
        add_into(x, i * 0.09, bell(dur - i * 0.09, f, decay=7), 0.42)
    chord = sum(np.sin(2 * np.pi * f * t) for f in (659.3, 987.8, 1318.5))
    x += chord * np.sin(np.pi * t / dur) ** 1.6 * 0.16
    x += highpass(noise(dur), 4200) * np.exp(-t * 7) * 0.10  # sparkle edge
    return x


def boss_music():
    """8 s seamless loop, D minor at 120 BPM: war drums, drone, dark pad
    chords (Dm - Bb - A), sparse minor bell melody."""
    dur = 8.0
    x = np.zeros(len(timeline(dur)))
    beat = 0.5
    for b in range(16):                                      # drums
        if b in (0, 3, 6, 8, 11, 14):
            hit = drum(0.42)
            hit[:int(R * 0.004)] *= np.linspace(0, 1, int(R * 0.004))  # soft onset, clean loop seam
            wrap_add(x, b * beat, hit, 0.95 if b % 8 == 0 else 0.75)
        elif b % 2 == 1:                                     # offbeat skin tick
            tick = band(noise(0.12), 1400, 4200) * np.exp(-timeline(0.12) * 34)
            wrap_add(x, b * beat, tick, 0.16)
    t = timeline(dur)
    for f, a in [(73.42, 0.34), (110.0, 0.20), (146.83, 0.13)]:   # D drone
        fq = round(f * dur) / dur                            # whole cycles: seamless
        x += a * np.sin(2 * np.pi * fq * t)
    chords = [(0.0, 4.0, [146.83, 174.61, 220.0]),           # Dm
              (4.0, 2.0, [116.54, 146.83, 174.61]),          # Bb
              (6.0, 2.0, [110.0, 138.59, 164.81])]           # A (dominant pull)
    for start, length, freqs in chords:
        tt = timeline(length)
        env = np.sin(np.pi * tt / length) ** 1.3             # zero at both ends
        pad = sum(sum(np.sin(2 * np.pi * f * m * tt) / m for m in (1, 2, 3, 4))
                  for f in freqs)
        wrap_add(x, start, lowpass(pad, 950) * env, 0.20)
    melody = [(0.0, 587.33), (1.0, 698.46), (2.0, 659.25), (3.0, 587.33),
              (4.0, 523.25), (5.0, 466.16), (6.0, 440.0), (6.5, 554.37),
              (7.0, 659.25)]                                 # D5 F5 E5 D5 C5 Bb4 A4 C#5 E5
    for start, f in melody:
        wrap_add(x, start, bell(0.85, f, decay=5.5), 0.30)
    return x


def victory():
    """~1.7 s: bright major arpeggio resolving onto a warm chord."""
    dur = 1.7
    x = np.zeros(len(timeline(dur)))
    for i, f in enumerate([523.25, 659.25, 783.99, 1046.5]):  # C5 E5 G5 C6
        add_into(x, i * 0.17, bell(dur - i * 0.17, f, decay=4.5), 0.45)
    t = timeline(dur)
    chord = sum(np.sin(2 * np.pi * f * t) for f in (261.63, 329.63, 392.0, 523.25))
    env = np.interp(t / dur, [0, 0.42, 0.6, 1], [0, 0, 1, 0])
    x += chord * env * 0.13
    add_into(x, 0.68, highpass(noise(0.9), 4600)
             * np.sin(np.pi * timeline(0.9) / 0.9) ** 2, 0.08)
    return x


def player_hurt():
    """~0.42 s: pained grunt with a body thud and a sharp gasp of noise."""
    dur = 0.42
    t, u = timeline(dur), timeline(dur) / dur
    freq = np.interp(u, [0, 0.25, 1], [185, 205, 108])
    phase = 2 * np.pi * np.cumsum(freq) / R
    tone = sum(a * np.sin((k + 1) * phase)
               for k, a in enumerate((1.0, 0.5, 0.24, 0.1)))
    env = np.interp(u, [0, 0.07, 0.6, 1], [0, 1, 0.7, 0]) ** 1.1
    x = tone * env + sweep_tone(dur, 120, 48) * np.exp(-t * 14) * 0.7
    x += band(noise(dur), 700, 2800) * np.exp(-t * 18) * 0.35
    return x


if __name__ == "__main__":
    save("combat-swing.wav", swing(), peak=0.85)
    save("combat-heavy.wav", heavy(), peak=0.95)
    save("combat-hit.wav", hit(), peak=0.95)
    save("combat-enemy-hit.wav", enemy_hit(), peak=0.80)
    save("combat-enemy-defeat.wav", enemy_defeat(), peak=0.90)
    save("combat-breath.wav", breath(), peak=0.95)
    save("combat-wingblast.wav", wingblast(), peak=0.95)
    save("combat-roar-ability.wav", roar_ability(), peak=0.95)
    save("combat-shield.wav", shield(), peak=0.70)
    save("combat-boss-music.wav", boss_music(), peak=0.82, loop=True)
    save("combat-victory.wav", victory(), peak=0.80)
    save("combat-player-hurt.wav", player_hurt(), peak=0.90)
