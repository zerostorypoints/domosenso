"""Key and chords from the boards' chroma (SPEC-092 §3b).

The tempo module's board sends 12 pitch classes in every type-1 frame (200 Hz-5 kHz); its type-2
bass bins, folded into 12 classes through Boomy's semitone map, add the bass at half weight, with
the notes the room makes boom weighted down by their excess. Chords are found per beat (per 0.5 s
without a tempo lock) against 24 triads and "no chord", smoothed by Viterbi over the last 8 beats.
The key is tracked column by column over the Krumhansl-Kessler profiles (tracked_keys), so a change
shows in about 40 s; key_of gives the key of chroma summed over any stretch.

The thresholds are inference, to be tuned on this home's music (SPEC-092, open question 2).
"""
import math
from collections import deque

from dataclasses import dataclass

import numpy as np

from .boomy import NOTE_LO, NOTES, notes_db
from .feed import FLAG_CHROMA_V2, Message, bass, chroma, has_chroma

NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
BASS_WEIGHT = 0.5                  # the folded bass next to the board's 12 classes (inference)
SEGMENT_S = 0.5                    # a chord segment without a tempo lock
V2_FRESH_S = 1.0                   # a board whose last v2 chroma is older is out of the sum (SPEC-093 A1)
VITERBI_BEATS = 8                  # the chords' smoothing window
CHANGE_PENALTY = 0.12              # a chord change costs this much cosine similarity (inference)
NO_CHORD = 24                      # the 25th state; chords are root + 12 for minor
NO_CHORD_SCORE = 0.7               # flat chroma scores 0.5 against a triad, a clean triad 1.0
KEY_MIN_CONFIDENCE = 0.15          # best minus the best other key that is not its relative
KEY_MIN_CLARITY = 0.15             # chroma flatter than this (std / mean) has no key: drums, noise
# The tracked key (SPEC-092 Amendment, 2026-12-16): a hidden Markov model over the 24 keys, fed one
# 2 s column at a time. Tuned offline on this kind of room chroma (4 s columns, one evening); inference.
KEY_BETA = 2.0                     # how sharply one 2 s column votes (4.0 per 4 s column offline)
KEY_CLARITY_FULL = 0.3             # a column this clear (std / mean) votes in full; flatter ones less
KEY_CHANGE_P = 0.00025             # the chance per column of a key change (near keys more, below)
KEY_FIFTH_COST = 0.5               # each step on the circle of fifths makes a change e^-0.5 less likely
KEY_SHOW_P = 0.8                   # a key shows once its probability reaches this ...
KEY_FIRST_P = 0.6                  # (the first key of a track: nothing shown yet to hold against)
KEY_HOLD_COLUMNS = 6               # ... for 12 s running
KEY_GAP_COLUMNS = 2                # a pause longer than this (4 s) starts again: likely a new track
SEGMENTS_KEPT_S = 960.0            # a little over the landscape's ring

# Krumhansl & Kessler (1982), C major and C minor; the other keys are rotations.
KK_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
KK_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
PROFILES = np.array([np.roll(KK_MAJOR, k) for k in range(12)] + [np.roll(KK_MINOR, k) for k in range(12)])
_P = PROFILES - PROFILES.mean(axis=1, keepdims=True)
_P /= np.linalg.norm(_P, axis=1, keepdims=True)
# Albrecht & Shanahan (2013), from a corpus of popular music: the tonic outweighs the dominant, where
# Krumhansl & Kessler's listener ratings took the dominant for the key (SPEC-095 benchmark 2026-12-17).
AS_MAJOR = np.array([0.238, 0.006, 0.111, 0.006, 0.137, 0.094, 0.016, 0.214, 0.009, 0.080, 0.008, 0.081])
AS_MINOR = np.array([0.220, 0.006, 0.104, 0.123, 0.019, 0.103, 0.012, 0.214, 0.062, 0.022, 0.061, 0.052])


def _unit_profiles(major: np.ndarray, minor: np.ndarray) -> np.ndarray:
    p = np.array([np.roll(major, k) for k in range(12)] + [np.roll(minor, k) for k in range(12)])
    p = p - p.mean(axis=1, keepdims=True)
    return p / np.linalg.norm(p, axis=1, keepdims=True)


KEY_PROFILES = {"krumhansl_kessler": _P, "albrecht_shanahan": _unit_profiles(AS_MAJOR, AS_MINOR)}


def _triad(root: int, minor: bool) -> np.ndarray:
    t = np.zeros(12)
    t[[root % 12, (root + (3 if minor else 4)) % 12, (root + 7) % 12]] = 1.0
    return t / np.linalg.norm(t)


TRIADS = np.array([_triad(r, False) for r in range(12)] + [_triad(r, True) for r in range(12)])
CLASS_OF_NOTE = np.array([(NOTE_LO + i) % 12 for i in range(NOTES)])


def name(code: "int | None") -> "str | None":
    """A key or chord code (tonic + 12 for minor) as text: 2 → "D", 14 → "Dm"."""
    if code is None or not 0 <= code < 24:
        return None
    return NAMES[code % 12] + ("m" if code >= 12 else "")


def _shares(v: np.ndarray) -> "np.ndarray | None":
    s = float(v.sum())
    return v / s if s > 0 else None


def bass_chroma(db: np.ndarray, excess: "np.ndarray | None" = None) -> "np.ndarray | None":
    """Boomy's 39 semitones (dB) folded into 12 classes, as shares. A booming note's power is
    divided by its excess over its neighbours, so the room's mode does not vote."""
    power = 10 ** (np.asarray(db, dtype=float) / 10)
    if excess is not None:
        power = power / 10 ** (np.asarray(excess, dtype=float) / 10)
    amp = np.sqrt(power)                 # the board's classes sum magnitudes, not power
    out = np.zeros(12)
    np.add.at(out, CLASS_OF_NOTE, amp)
    return _shares(out)


def _board_map_bias(tilt: float = -0.5) -> np.ndarray:
    """How much each class weighs in the board's chroma map (audio_spectrum/chroma.h: bins 18-426 of a
    4096-point FFT at 48 kHz, a triangular weight in cents, half under 400 Hz), for a spectrum whose
    magnitude falls as f^tilt (music is roughly pink). The map ends at 5 kHz, in the middle of the top
    octave, so C to D# and A# to B hold more bins than E to G (D 1.2x, E 0.8x): measured live
    2026-12-15, where that pattern read as B minor whatever played. Mean 1."""
    w = np.zeros(12)
    for k in range(18, 427):
        f = k * 48000.0 / 4096.0
        m = 69.0 + 12.0 * np.log2(f / 440.0)
        n = int(round(m))
        wt = max(0.0, 1.0 - abs(m - n) * 100.0 / 50.0) * (0.5 if f < 400.0 else 1.0)
        w[n % 12] += wt * f ** tilt
    return w / w.mean()


BOARD_MAP_BIAS = _board_map_bias()

# The v2 map's bias (whitened chroma, frames with FLAG_CHROMA_V2): pink noise through the firmware's
# own code in the host test (tests/fixtures/audio_spectrum/test_live_frame.cpp, which checks this
# table within 0.03). Whitening leaves noise only its peaks above the local mean, so the bias is not
# a sum of weights as in v1, but the shape is the same: the 5 kHz edge in the top octave. Mean 1.
BOARD_MAP_BIAS_V2 = np.array([1.1148, 1.1342, 1.2143, 1.0594, 0.7740, 0.8224,
                              0.8404, 0.8539, 0.9858, 1.0230, 1.0724, 1.1056])


def map_bias(flags: int) -> np.ndarray:
    """The bias of the map a type 1 frame's chroma came from, by its header flags."""
    return BOARD_MAP_BIAS_V2 if flags & FLAG_CHROMA_V2 else BOARD_MAP_BIAS


def combine(board: "np.ndarray | None", bass_: "np.ndarray | None",
            bias: "np.ndarray | None" = BOARD_MAP_BIAS) -> "np.ndarray | None":
    """The board's classes plus the bass at half weight, as shares; the board's alone without
    bass. None without the board's: the bass alone (under 250 Hz) is no harmony. bias: the map's
    bias to divide out; None when the caller has already (Harmony, per frame, by its map)."""
    if board is None:
        return None
    board = np.asarray(board, dtype=float)
    b = _shares(board / bias if bias is not None else board)
    if b is None:
        return None
    # No floor is taken away: with the map's bias divided out, what is left of v1's live frames is the
    # music's true contrast (a few % on 2026-12-15); stretching it found keys in noise. key_of's
    # flatness rule then says "unclear", which is the truth for v1; v2 boards whiten on the board.
    if bass_ is not None:
        b = b + BASS_WEIGHT * bass_
    return _shares(b)


class ChromaAcc:
    """Board and bass chroma summed separately over a stretch, combined at the end."""

    def __init__(self) -> None:
        self.board = np.zeros(12)
        self.nb = 0
        self.bass = np.zeros(12)
        self.nl = 0

    def add_board(self, c) -> None:
        self.board += c
        self.nb += 1

    def add_bass(self, c: np.ndarray) -> None:
        self.bass += c
        self.nl += 1

    def combined(self) -> "np.ndarray | None":
        if not self.nb:
            return None
        # The board's frames were divided by their map's bias as they came (Harmony.on_message).
        return combine(self.board / self.nb, self.bass / self.nl if self.nl else None, bias=None)


def key_of(chroma_sum) -> "dict | None":
    """The key of chroma summed over any stretch: Krumhansl-Kessler correlation with the 24 keys.
    confidence = best minus the best other key that is not its relative; `clear` when that is at
    least 0.15 and the chroma is not flat. None without chroma."""
    c = np.asarray(chroma_sum, dtype=float)
    if c.shape != (12,) or c.sum() <= 0:
        return None
    clarity = float(c.std() / c.mean())
    x = c - c.mean()
    n = np.linalg.norm(x)
    if n <= 0:
        return {"tonic": 0, "mode": "major", "confidence": 0.0, "code": None, "clear": False}
    r = _P @ (x / n)
    best = int(np.argmax(r))
    relative = (best + 9) % 12 + 12 if best < 12 else (best - 12 + 3) % 12
    others = np.delete(r, [best, relative])
    conf = max(0.0, float(r[best] - others.max()))
    clear = conf >= KEY_MIN_CONFIDENCE and clarity >= KEY_MIN_CLARITY
    return {"tonic": best % 12, "mode": "minor" if best >= 12 else "major",
            "confidence": round(conf, 3), "code": best if clear else None, "clear": clear}


def _fifths(a: int, b: int) -> float:
    """Distance of two key codes on the circle of fifths (a minor key at its relative major), half a
    step more between major and minor."""
    def pos(c: int) -> int:
        return ((c % 12 if c < 12 else (c - 12 + 3) % 12) * 7) % 12
    d = abs(pos(a) - pos(b))
    return min(d, 12 - d) + (0.0 if (a < 12) == (b < 12) else 0.5)


@dataclass(frozen=True)
class KeyParams:
    """The tracker's settings (SPEC-095): the room's chroma and the player's clean chroma differ in how
    much one column can be trusted."""
    beta: float
    clarity_full: float
    change_p: float
    fifth_cost: float
    show_p: float
    first_p: float
    hold_columns: int
    gap_columns: int
    profile: str = "krumhansl_kessler"


ROOM_KEY = KeyParams(KEY_BETA, KEY_CLARITY_FULL, KEY_CHANGE_P, KEY_FIFTH_COST, KEY_SHOW_P, KEY_FIRST_P,
                     KEY_HOLD_COLUMNS, KEY_GAP_COLUMNS)
# The reference's values, fitted on the SPEC-095 benchmark 2026-12-17 (offline: 79 % right, 93 % right
# or close, median first key 6.9 s on 29 tracks; Krumhansl & Kessler with beta 4, show_p 0.8: 65 % live)
REF_KEY = KeyParams(beta=8.0, clarity_full=0.3, change_p=0.00025, fifth_cost=0.5, show_p=0.7, first_p=0.6,
                    hold_columns=4, gap_columns=2, profile="albrecht_shanahan")
_TRANS_CACHE: "dict[tuple[float, float], np.ndarray]" = {}


def _trans(p: KeyParams) -> np.ndarray:
    key = (p.change_p, p.fifth_cost)
    if key not in _TRANS_CACHE:
        t = np.array([[1.0 if i == j else p.change_p * math.exp(-p.fifth_cost * _fifths(i, j))
                       for j in range(24)] for i in range(24)])
        _TRANS_CACHE[key] = t / t.sum(axis=1, keepdims=True)
    return _TRANS_CACHE[key]


_TRANS = _trans(ROOM_KEY)


def _likelihood(c: "np.ndarray | None", p: KeyParams = ROOM_KEY) -> "np.ndarray | None":
    if c is None:
        return None
    c = np.asarray(c, dtype=float)
    if c.sum() <= 0 or c.std() <= 0:
        return None
    x = c - c.mean()
    r = KEY_PROFILES[p.profile] @ (x / np.linalg.norm(x))
    w = min(1.0, float(c.std() / c.mean()) / p.clarity_full)
    return np.exp(p.beta * w * (r - r.max()))


def tracked_keys(chromas: "list[np.ndarray | None]", slots: "list[int]",
                 starts: "list[int]" = (), params: KeyParams = ROOM_KEY) -> "list[int | None]":
    """Per 2 s column, the key as code or None (not yet sure). Causal: the newest column's key is
    what the screen shows now, decided only from what came before it. A key shows once its
    probability holds at 0.8 (a track's first key at 0.6) for 12 s; when it takes over, its columns go back to where it first
    led, so the strip's colour changes where the music did. A column without chroma votes for
    nothing; a pause over 4 s starts again (probably a new track), and so does `starts`: the slots
    where the player says a track began (a pause the room still hears as music is no pause)."""
    out: "list[int | None]" = []
    trans = _trans(params)
    post = np.full(24, 1 / 24)
    shown = cand = None
    held = 0
    lead_since: "dict[int, int]" = {}       # key -> the index from which it has led without a break
    leader = None
    for i, c in enumerate(chromas):
        if i and (slots[i] - slots[i - 1] > params.gap_columns
                  or any(slots[i - 1] < s <= slots[i] for s in starts)):
            post, shown, cand, held, leader = np.full(24, 1 / 24), None, None, 0, None
        post = post @ trans
        lik = _likelihood(c, params)
        if lik is not None:
            post = post * lik
        post /= post.sum()
        best = int(np.argmax(post))
        if best != leader:
            leader, lead_since = best, {best: i}
        if post[best] >= (params.show_p if shown is not None else params.first_p) and best != shown:
            held = held + 1 if best == cand else 1
            cand = best
            if held >= params.hold_columns:
                start = lead_since.get(best, i)
                for j in range(start, i):
                    out[j] = best
                shown = best
        elif best == shown:
            cand, held = None, 0
        out.append(shown)
    return out


def chord_scores(c: "np.ndarray | None") -> np.ndarray:
    """Cosine similarity with the 24 triads, and "no chord" at a fixed score."""
    s = np.zeros(25)
    s[NO_CHORD] = NO_CHORD_SCORE
    if c is None:
        s[NO_CHORD] = 1.0
        return s
    n = np.linalg.norm(c)
    if n > 0:
        s[:24] = TRIADS @ (c / n)
    return s


def viterbi(scores: np.ndarray, penalty: float = CHANGE_PENALTY) -> "list[int]":
    """The path through the states that maximises the summed scores minus a penalty per change."""
    t, k = scores.shape
    if t == 0:
        return []
    total = scores[0].copy()
    back = np.zeros((t, k), dtype=int)
    for i in range(1, t):
        j = int(np.argmax(total))
        stay = total
        move = total[j] - penalty
        back[i] = np.where(stay >= move, np.arange(k), j)
        total = np.maximum(stay, move) + scores[i]
    path = [int(np.argmax(total))]
    for i in range(t - 1, 0, -1):
        path.append(int(back[i][path[-1]]))
    return path[::-1]


class Segment:
    __slots__ = ("start", "end", "chroma", "label")

    def __init__(self, start: float, end: float, c: "np.ndarray | None") -> None:
        self.start, self.end, self.chroma, self.label = start, end, c, NO_CHORD


class Harmony:
    """Fed by the landscape with every board's messages; keeps the chord segments and the chroma of
    the current column."""

    def __init__(self, tempo, excess=None) -> None:
        self.tempo = tempo
        self.excess = excess                 # mac -> Boomy's excess per note, or None
        self.segments: "deque[Segment]" = deque()
        self.seg = ChromaAcc()
        self.seg_start: "float | None" = None
        self.beat = None
        self.col = ChromaAcc()
        self.no_chroma = False               # the chosen board's last type 1 was 66 bytes
        self.v2: "dict[str, float]" = {}     # mac -> the last v2 chroma frame (SPEC-093 Amendment 1)
        self.boards_in = 0                   # how many boards the chroma came from, last frame

    def on_message(self, msg: Message, now_s: float, wall: float) -> None:
        """SPEC-093 Amendment 1: the chroma (and the bass) of every board that sends whitened v2 chroma,
        each frame as shares, so a louder board does not outweigh the others; the harmony is the same
        at every position, the sum evens out the notes one position's room modes lift. Without a v2
        board, the chosen board's alone (v1 chroma are too flat to add). The segments' timing and the
        music gate stay the chosen board's."""
        if msg.mac.startswith("02:"):
            return
        chosen = self.tempo.chosen
        if msg.type == 1 and msg.flags & FLAG_CHROMA_V2 and has_chroma(msg.body):
            self.v2[msg.mac] = now_s
        v2 = {m for m, t in self.v2.items() if now_s - t <= V2_FRESH_S}
        use = msg.mac in v2 if v2 else msg.mac == chosen
        music = chosen is not None and self.tempo.music(chosen, now_s)
        if msg.type == 2:
            if not use or not music:
                return
            bins = bass(msg.body)
            db = notes_db(bins) if bins else None
            if db is None:
                return
            c = bass_chroma(db, self.excess(msg.mac) if self.excess else None)
            if c is not None:
                self.seg.add_bass(c)
                self.col.add_bass(c)
            return
        if msg.type != 1:
            return
        if msg.mac == chosen:
            self.no_chroma = not has_chroma(msg.body)
            self._boundary(wall)
        if not use or not music:
            return
        c = chroma(msg.body)
        if c is not None:
            c = _shares(np.array(c) / map_bias(msg.flags))   # v1 and v2 boards may mix during a reflash
            if c is not None:
                self.seg.add_board(c)
                self.col.add_board(c)
        self.boards_in = len(v2) if v2 else 1

    def _boundary(self, wall: float) -> None:
        """Close the segment on each beat while the tempo is locked, else every 0.5 s."""
        if self.seg_start is None:
            self.seg_start = wall
            return
        locked = self.tempo.state in ("locked", "held") and self.tempo.period is not None
        beat = self.tempo.beat_index if locked else None
        if locked:
            close = self.beat is not None and beat != self.beat
        else:
            close = wall - self.seg_start >= SEGMENT_S
        self.beat = beat
        if close:
            self._close(wall)

    def _close(self, wall: float) -> None:
        self.segments.append(Segment(self.seg_start, wall, self.seg.combined()))
        self.seg = ChromaAcc()
        self.seg_start = wall
        while self.segments and wall - self.segments[0].end > SEGMENTS_KEPT_S:
            self.segments.popleft()
        last = list(self.segments)[-VITERBI_BEATS:]
        path = viterbi(np.array([chord_scores(s.chroma) for s in last]))
        for s, p in zip(last, path):
            s.label = p

    def take_column(self) -> "np.ndarray | None":
        """The combined chroma since the last call (the landscape's column), as shares."""
        c = self.col.combined()
        self.col = ChromaAcc()
        return c

    def chord_between(self, start: float, end: float) -> "int | None":
        """The chord that held longest between two wall times (code, or None for no chord)."""
        held: "dict[int, float]" = {}
        for s in reversed(self.segments):
            if s.end <= start:
                break
            d = min(end, s.end) - max(start, s.start)
            if d > 0:
                held[s.label] = held.get(s.label, 0.0) + d
        if not held:
            return None
        best = max(held, key=held.get)
        return None if best == NO_CHORD else best

    def current_chord(self) -> "int | None":
        if not self.segments:
            return None
        lab = self.segments[-1].label
        return None if lab == NO_CHORD else lab


B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
CHROMA_CHAR_SCALE = 126            # a share of 0.5 or more is "/" (63)


def chroma_chars(c: "np.ndarray | None") -> str:
    """A column's chroma for the sensor: one base64 digit per class (6 bits), round(share × 126),
    saturating at a share of 0.5; "AAAAAAAAAAAA" (all 0) without chroma. 12 characters, not 16 as
    base64 of 12 bytes: the sensor stays under 16 KB with 225 columns."""
    if c is None:
        return "A" * 12
    return "".join(B64[max(0, min(63, int(math.floor(v * CHROMA_CHAR_SCALE + 0.5))))] for v in c)


def chroma_from_chars(s: str) -> "list[np.ndarray | None]":
    """The sensor's chroma string back to shares per column (None for a column without chroma):
    the reference for the view's decoder."""
    out = []
    for i in range(0, len(s), 12):
        v = np.array([B64.index(ch) for ch in s[i:i + 12]], dtype=float) / CHROMA_CHAR_SCALE
        out.append(v if v.any() else None)
    return out
