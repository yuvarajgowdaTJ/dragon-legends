# Regenerates the per-dragon ability WAVs in public/audio/ (original
# synthesis, no samples). Run from anywhere:
#   python3 scripts/make_dragon_audio.py
# Python standard library only. Mono 22050 Hz 16-bit, peak-normalized per
# sound (no clipping). Output: dragon-<id>-<slot>.wav for the four ability
# slots plus dragon-<id>-charge.wav (the charge-up that precedes a release),
# for zephyra/inferno/frostbane/stormwing/verdant/eclipse = 30 files.
# Each element has its own synthesis character:
#   zephyra   warm harmonic breath      inferno  low fire noise + rumble
#   frostbane crystalline ice bells     stormwing lightning crackle + zap
#   verdant   soft chimes + wind        eclipse  dark detuned swell
import math
import random
import struct
import wave
from pathlib import Path

R = 22050
OUT = Path(__file__).resolve().parents[1] / "public" / "audio"
SLOTS = ("breath", "wing", "roar", "shield", "charge")

# base = fundamental the slot shapes are built around (Hz, distinct per dragon)
DRAGONS = {
    "zephyra":   {"base": 196.0, "kind": "warm"},
    "inferno":   {"base": 82.0,  "kind": "fire"},
    "frostbane": {"base": 523.0, "kind": "ice"},
    "stormwing": {"base": 330.0, "kind": "lightning"},
    "verdant":   {"base": 262.0, "kind": "nature"},
    "eclipse":   {"base": 110.0, "kind": "shadow"},
}
DUR = {"breath": 0.9, "wing": 0.65, "roar": 1.05, "shield": 0.8, "charge": 0.55}


def rng_for(name):
    return random.Random(sum((i + 1) * ord(c) for i, c in enumerate(name)) * 7919)


def noise(rng, n):
    return [rng.uniform(-1.0, 1.0) for _ in range(n)]


def lowpass(x, coeff):
    """One-pole lowpass; coeff in (0,1), smaller = darker."""
    out, y = [], 0.0
    for v in x:
        y += coeff * (v - y)
        out.append(y)
    return out


def highpass(x, coeff):
    lp = lowpass(x, coeff)
    return [a - b for a, b in zip(x, lp)]


def sweep(n, f0, f1, harmonics=(1.0,)):
    """Harmonic tone gliding f0 -> f1 (exponential) over n samples."""
    out, phase = [0.0] * n, 0.0
    for i in range(n):
        f = f0 * (f1 / f0) ** (i / max(1, n - 1))
        phase += 2.0 * math.pi * f / R
        out[i] = sum(a * math.sin((k + 1) * phase) for k, a in enumerate(harmonics))
    return out


def bell(n, freq, decay=5.0):
    """Inharmonic crystalline partials with exponential decay."""
    return [
        sum(a * math.sin(2.0 * math.pi * freq * m * i / R)
            for m, a in [(1.0, 1.0), (2.02, 0.5), (2.94, 0.24), (4.2, 0.11)])
        * math.exp(-decay * i / R)
        for i in range(n)
    ]


def mix(dst, src, amp=1.0, start=0):
    for i, v in enumerate(src):
        j = start + i
        if 0 <= j < len(dst):
            dst[j] += amp * v
    return dst


def envelope(x, attack, release):
    """Raised-cosine attack/release (seconds) so nothing clicks."""
    n, a, r = len(x), int(attack * R), int(release * R)
    for i in range(n):
        g = 1.0
        if i < a:
            g = 0.5 - 0.5 * math.cos(math.pi * i / max(1, a))
        if i >= n - r:
            g = min(g, 0.5 + 0.5 * math.cos(math.pi * (i - (n - r)) / max(1, r)))
        x[i] *= g
    return x


def crackle(rng, n, density=0.012):
    """Sparse short noise bursts: lightning / ice crackle."""
    out = [0.0] * n
    for i in range(n):
        if rng.random() < density:
            length = rng.randint(40, 320)
            amp = rng.uniform(0.4, 1.0)
            for j in range(length):
                if i + j < n:
                    out[i + j] += amp * rng.uniform(-1.0, 1.0) * (1.0 - j / length)
    return highpass(out, 0.25)


def element_layer(kind, rng, n, base):
    """The element's signature texture, added under every slot shape."""
    if kind == "fire":      # low roaring noise + sub rumble
        x = lowpass(noise(rng, n), 0.06)
        mix(x, sweep(n, base * 0.6, base * 0.45, (1.0, 0.4)), 0.9)
        return x
    if kind == "ice":       # crystalline bells + fine crackle
        x = bell(n, base * 2.4, 4.0)
        mix(x, bell(n, base * 3.6, 6.0), 0.55, int(0.07 * R))
        mix(x, crackle(rng, n, 0.006), 0.35)
        return x
    if kind == "lightning":  # crackle + falling zap
        x = crackle(rng, n, 0.02)
        mix(x, sweep(n, base * 6.0, base * 1.2, (1.0, 0.3)), 0.45)
        return x
    if kind == "nature":    # soft pentatonic chimes + breathing wind
        x = [0.0] * n
        for k, ratio in enumerate((1.0, 1.25, 1.5, 2.0)):
            mix(x, bell(n, base * 2.0 * ratio, 3.2), 0.4, int(0.09 * k * R))
        wind = lowpass(noise(rng, n), 0.03)
        mix(x, [w * (0.6 + 0.4 * math.sin(2.0 * math.pi * 1.7 * i / R))
                for i, w in enumerate(wind)], 0.8)
        return x
    if kind == "shadow":    # dark detuned swell that blooms then sinks
        x = sweep(n, base, base * 0.72, (1.0, 0.55, 0.22))
        mix(x, sweep(n, base * 1.007, base * 0.75, (1.0, 0.4)), 0.8)
        mix(x, lowpass(noise(rng, n), 0.02), 0.7)
        return [v * math.sin(math.pi * min(1.0, i / n)) ** 1.5
                for i, v in enumerate(x)]
    # warm (zephyra): round harmonics + gentle breath noise
    x = sweep(n, base, base * 0.85, (1.0, 0.5, 0.24, 0.1))
    mix(x, lowpass(noise(rng, n), 0.10), 0.55)
    return x


def slot_shape(kind, rng, n, base, slot):
    """Slot gesture (breath/wing/roar/shield/charge) in the element's voice."""
    x = [0.0] * n
    if slot == "breath":    # sustained exhale: swell, hold, fall away
        mix(x, element_layer(kind, rng, n, base), 1.0)
        mix(x, sweep(n, base * 1.5, base * 0.9, (1.0, 0.35)), 0.5)
        return envelope(x, 0.14, 0.30)
    if slot == "wing":      # gust: noise swell sweeping down (dash = fast zap)
        gust = lowpass(noise(rng, n), 0.16 if kind == "lightning" else 0.08)
        mix(x, gust, 1.1)
        mix(x, element_layer(kind, rng, n, base), 0.65)
        f0, f1 = (base * 7.0, base * 1.4) if kind == "lightning" else (base * 2.2, base * 1.1)
        mix(x, sweep(n, f0, f1, (1.0, 0.25)), 0.4)
        return envelope(x, 0.05, 0.28)
    if slot == "roar":      # growling fundamental with tremolo + element layer
        growl = sweep(n, base * 0.9, base * 0.68, (1.0, 0.7, 0.45, 0.28, 0.15))
        growl = [v * (0.72 + 0.28 * math.sin(2.0 * math.pi * 13.0 * i / R))
                 for i, v in enumerate(growl)]
        mix(x, growl, 1.0)
        mix(x, element_layer(kind, rng, n, base), 0.7)
        return envelope(x, 0.09, 0.34)
    if slot == "shield":    # resonant chord blooming around the dragon
        for ratio in (1.0, 1.5, 2.0):
            mix(x, bell(n, base * 2.0 * ratio, 2.6), 0.5)
        mix(x, element_layer(kind, rng, n, base), 0.45)
        return envelope(x, 0.06, 0.36)
    # charge: rising pitch + gathering texture, peaking at the release
    mix(x, sweep(n, base * 1.1, base * 3.3, (1.0, 0.4, 0.16)), 0.75)
    mix(x, element_layer(kind, rng, n, base), 0.55)
    x = [v * (0.12 + 0.88 * (i / n) ** 1.6) for i, v in enumerate(x)]
    return envelope(x, 0.03, 0.035)


def save(name, x, peak=0.88):
    top = max((abs(v) for v in x), default=0.0) or 1.0
    scale = peak / top
    frames = b"".join(
        struct.pack("<h", max(-32767, min(32767, int(v * scale * 32767))))
        for v in x)
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(R)
        w.writeframes(frames)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    made = []
    for dragon, prof in DRAGONS.items():
        for slot in SLOTS:
            name = f"dragon-{dragon}-{slot}.wav"
            n = int(DUR[slot] * R)
            x = slot_shape(prof["kind"], rng_for(name), n, prof["base"], slot)
            save(name, x)
            made.append(name)
    print(f"wrote {len(made)} dragon ability sounds to {OUT}")
    for name in made:
        print(" ", name)


if __name__ == "__main__":
    main()
