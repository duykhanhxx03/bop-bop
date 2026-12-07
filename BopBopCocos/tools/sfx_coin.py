"""Synthesises the pickup sounds: eight soft chimes going up a pentatonic scale (a row of
coins climbs it), and a two-note sparkle for gems and power-ups. Mono, 44.1 kHz, 16 bit."""
import math
import struct
import sys
import wave

RATE = 44100
NOTES = [783.99, 880.00, 1046.50, 1174.66, 1318.51, 1567.98, 1760.00, 2093.00]  # G5 A5 C6 D6 E6 G6 A6 C7


def chime(freq, seconds=0.24, decay=0.060, level=0.30, start=0.0):
    """A bell-like tone: a soft attack, a quick fall, a little of the octave above."""
    out = []
    for i in range(int(RATE * (start + seconds))):
        t = i / RATE - start
        if t < 0:
            out.append(0.0)
            continue
        attack = min(1.0, t / 0.004)
        env = attack * math.exp(-t / decay)
        # The overtones die faster than the note, so it starts bright and ends round.
        tone = (math.sin(2 * math.pi * freq * t)
                + 0.32 * math.exp(-t / 0.03) * math.sin(2 * math.pi * 2 * freq * t)
                + 0.10 * math.exp(-t / 0.02) * math.sin(2 * math.pi * 3.01 * freq * t))
        out.append(level * env * tone)
    return out


def mix(*tracks):
    n = max(len(t) for t in tracks)
    return [sum(t[i] if i < len(t) else 0.0 for t in tracks) for i in range(n)]


def save(path, samples):
    # Fade the tail so the file never ends on a click.
    tail = int(RATE * 0.01)
    for i in range(tail):
        samples[-1 - i] *= i / tail
    with wave.open(path, 'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, s)) * 32767)) for s in samples))


out = sys.argv[1]
for i, freq in enumerate(NOTES):
    save(f'{out}/coin{i}.wav', chime(freq))
save(f'{out}/gem.wav', mix(chime(1318.51, 0.3, 0.07, 0.24), chime(1760.00, 0.36, 0.09, 0.24, 0.055), chime(2637.02, 0.4, 0.10, 0.12, 0.11)))
