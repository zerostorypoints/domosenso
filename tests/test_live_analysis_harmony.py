"""SPEC-092 §3b: key and chords from synthetic chroma."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_analysis import harmony
from live_analysis.boomy import NOTE_LO, NOTES
from live_analysis.feed import chroma, has_chroma
from live_analysis.harmony import (NO_CHORD, Harmony, bass_chroma, chord_scores, combine, key_of,
                                   name, tracked_keys, viterbi, KeyParams, ROOM_KEY, REF_KEY, _likelihood)
from test_live_analysis_landscape import FakeTempo, MAC, frame, triad

MAJOR_SCALE, HARMONIC_MINOR = (0, 2, 4, 5, 7, 9, 11), (0, 2, 3, 5, 7, 8, 11)


def scale(tonic, steps):
    c = np.zeros(12)
    c[[(tonic + s) % 12 for s in steps]] = 1.0
    return c


def in_key(tonic, minor):
    """A stretch of music in a key: its scale and the chords I (i), IV (iv), V, I (i)."""
    if minor:
        return scale(tonic, HARMONIC_MINOR) + 2 * triad(tonic, True) + triad(tonic + 5, True) + triad(tonic + 7, False)
    return scale(tonic, MAJOR_SCALE) + 2 * triad(tonic, False) + triad(tonic + 5, False) + triad(tonic + 7, False)


def test_chroma_bytes_decode():
    body47 = bytes(47)
    assert not has_chroma(body47) and chroma(body47) is None
    raw = bytes([254, 0, 0, 0, 254, 0, 0, 254, 0, 0, 0, 0])
    assert chroma(body47 + raw) == [0.25, 0, 0, 0, 0.25, 0, 0, 0.25, 0, 0, 0, 0]
    assert chroma(body47 + bytes([255] * 12)) is None   # silence: no value


def test_key_in_all_24_keys():
    for tonic in range(12):
        for minor in (False, True):
            k = key_of(in_key(tonic, minor))
            assert k["clear"] and k["code"] == tonic + 12 * minor, (tonic, minor, k)
            assert k["mode"] == ("minor" if minor else "major") and k["tonic"] == tonic


def test_every_triad_is_its_own_chord():
    rng = np.random.default_rng(3)
    for code in range(24):
        c = triad(code % 12, code >= 12) + 0.05 * rng.random(12)
        assert int(np.argmax(chord_scores(c))) == code, name(code)


def test_drums_only_are_unclear():
    rng = np.random.default_rng(5)
    for _ in range(20):
        noise = 1 + 0.05 * rng.standard_normal((40, 12))   # flat chroma, a little jitter per frame
        k = key_of(noise.sum(axis=0))
        assert not k["clear"] and k["code"] is None
        path = viterbi(np.array([chord_scores(c / c.sum()) for c in noise]))
        assert set(path) == {NO_CHORD}


def test_viterbi_holds_through_one_odd_beat():
    c, g = triad(0, False), triad(7, False)
    scores = np.array([chord_scores(x) for x in (c, c, c, g * 0.6 + c * 0.4, c, c)])
    assert viterbi(scores) == [0] * 6


def test_chords_found_per_beat_at_120_bpm():
    """C, Am, F, G, two beats each at 120 BPM: the smoothed chord of every beat is the one played."""
    tempo = FakeTempo(locked=True)
    wall = [1_800_000_000.0]
    h = Harmony(tempo)
    prog = [(0, False), (9, True), (5, False), (7, False)]
    played = []
    for i in range(int(32 * 0.5 * 23.4)):              # 32 beats
        t = i / 23.4
        beat = int(t / 0.5)
        tempo.beat_index = beat
        root, minor = prog[(beat // 2) % 4]
        played.append(root + 12 * minor)
        h.on_message(frame(chroma=triad(root, minor) + 0.02), t, wall[0] + t)
    segs = list(h.segments)
    assert 28 <= len(segs) <= 32, "one segment per beat"
    truth = [prog[(b // 2) % 4] for b in range(len(segs))]
    got = [s.label for s in segs]
    hits = sum(g == r + 12 * m for g, (r, m) in zip(got, truth))
    assert hits >= 0.9 * len(segs), (got, truth)


def test_without_a_lock_a_segment_is_half_a_second():
    tempo = FakeTempo(locked=False)
    h = Harmony(tempo)
    for i in range(int(10 * 23.4)):
        h.on_message(frame(chroma=triad(2, True)), i / 23.4, i / 23.4)
    assert 18 <= len(h.segments) <= 20
    assert h.current_chord() == 14   # D minor


def test_a_booming_bass_note_does_not_move_the_key():
    """C major above; in the bass a room mode at F#1 boosts every note near it 15 dB."""
    board = in_key(0, False)
    board = board / board.sum()
    db = np.full(NOTES, -60.0)
    for root in (0, 5, 7):                       # the bass line C, F, G in two octaves
        for midi in (24 + root, 36 + root):
            db[midi - NOTE_LO] = -45.0
    fs = 30 - NOTE_LO                            # F#1
    db[fs] = -25.0
    excess = np.zeros(NOTES)
    excess[fs] = 20.0                            # Boomy: F#1 stands 20 dB over its neighbours
    raw = combine(board, bass_chroma(db))
    weighted = combine(board, bass_chroma(db, excess))
    assert weighted[6] < raw[6] / 2
    k = key_of(weighted * 100)
    assert k["clear"] and k["code"] == 0


def _stretch(tonics, noise, seed):
    rng = np.random.default_rng(seed)
    out = []
    for t in tonics:
        c = in_key(t, False) + noise * rng.random(12)
        out.append(c / c.sum())
    return out


def test_a_modulation_shows_live_within_40_s_and_the_strip_where_it_began():
    """60 s in C major, then 60 s in E flat major, as 2 s columns with a little noise."""
    chromas = _stretch([0] * 30 + [3] * 30, 0.3, 7)
    slots = list(range(1000, 1060))
    keys = tracked_keys(chromas, slots)
    assert keys[5:25] == [0] * 20 and keys[-20:] == [3] * 20
    change = next(i for i, k in enumerate(keys) if k == 3)
    assert 28 <= change <= 37, keys           # the new key's colour starts near where it began
    live = [tracked_keys(chromas[:n], slots[:n])[-1] for n in range(31, 61)]
    shown = next(i for i, k in enumerate(live) if k == 3)
    assert shown * 2 <= 40, live              # on the screen within 40 s


def test_a_short_excursion_does_not_become_a_key():
    chromas = _stretch([7 if 28 <= i < 33 else 0 for i in range(60)], 0.2, 8)   # 10 s of G in C
    keys = tracked_keys(chromas, list(range(60)))
    assert 7 not in keys and keys[10:] == [0] * 50


def test_a_key_needs_12_s_of_music_to_show():
    chromas = [None] * 10 + [in_key(0, False) / 20] * 5
    assert tracked_keys(chromas, list(range(15))) == [None] * 15
    chromas = [None] * 10 + [in_key(0, False) / 20] * 10
    assert tracked_keys(chromas, list(range(20)))[-1] == 0


def test_a_pause_starts_again():
    chromas = _stretch([0] * 30 + [9] * 12, 0.2, 9)
    slots = list(range(30)) + list(range(40, 52))           # 20 s of silence, then 24 s of A major
    keys = tracked_keys(chromas, slots)
    assert keys[29] == 0 and keys[30:] == [9] * 12     # the new track's key from its start


def test_a_new_track_starts_again_without_a_pause():
    """Back to back (a crossfade, or a pause the room still hears as music): at the track's start the
    player reports, the old key is dropped and the new one shows as fast as a first key does."""
    chromas = _stretch([9] * 40 + [4] * 20, 0.2, 11)        # 80 s of A major, then E major at once
    slots = list(range(2000, 2060))
    keys = tracked_keys(chromas, slots, starts=[2040])
    assert keys[39] == 9 and 9 not in keys[40:]              # nothing of A in the new track
    assert keys[-1] == 4 and keys[40] == 4                   # E, back-dated to the track's start
    live = [tracked_keys(chromas[:n], slots[:n], starts=[2040])[-1] for n in range(41, 61)]
    assert next(i for i, k in enumerate(live) if k == 4) * 2 <= 18, live   # on the screen within 18 s
    old = tracked_keys(chromas, slots)                       # without the start: A holds on
    assert old[44] == 9
    assert tracked_keys(chromas, slots, starts=[1000, 3000]) == old   # starts outside change nothing


def test_reference_params_show_a_key_sooner():
    """SPEC-095: clean chroma from the player votes harder and holds shorter than the room's."""
    rng = np.random.default_rng(12)
    chromas = [(lambda c: c / c.sum())(in_key(9, False) + 0.2 * rng.random(12)) for _ in range(20)]
    slots = list(range(20))
    live = lambda p: [tracked_keys(chromas[:n], slots[:n], params=p)[-1] for n in range(1, 21)]
    ref, room = live(REF_KEY), live(ROOM_KEY)
    assert 9 in ref[:10], ref
    assert 9 not in room[:8], room
    assert isinstance(REF_KEY, KeyParams) and ROOM_KEY.beta == 2.0 and ROOM_KEY.hold_columns == 6
    assert tracked_keys(chromas, slots) == tracked_keys(chromas, slots, params=ROOM_KEY)


def test_minor_keys_are_tracked():
    rng = np.random.default_rng(10)
    chromas = [(lambda c: c / c.sum())(in_key(9, True) + 0.2 * rng.random(12)) for _ in range(20)]
    assert tracked_keys(chromas, list(range(20)))[-1] == 21


def test_names():
    assert name(2) == "D" and name(14) == "Dm" and name(None) is None and name(NO_CHORD) is None
    assert harmony.CHANGE_PENALTY > 0


def test_a_clear_scale_through_the_boards_map_is_found_and_a_weak_one_is_not():
    """With the map's bias divided out, a D-major scale the board sends is D major; the same scale at a
    few % over a broadband floor (the live level on 2026-12-15) stays unclear rather than guessed."""
    from live_analysis import harmony as h
    scale = np.zeros(12)
    for pc, w in ((2, 1.0), (4, 0.6), (6, 0.8), (7, 0.6), (9, 0.9), (11, 0.6), (1, 0.6)):
        scale[pc] = w
    strong = (scale / scale.sum() + 0.5 / 12) * h.BOARD_MAP_BIAS
    k = h.key_of(sum(h.combine(strong, None) for _ in range(20)))
    assert k["clear"] and k["tonic"] == 2 and k["mode"] == "major"
    weak = (0.05 * scale / scale.sum() + 1.0 / 12) * h.BOARD_MAP_BIAS
    k = h.key_of(sum(h.combine(weak, None) for _ in range(20)))
    assert not k["clear"]


def test_the_board_maps_own_bias_is_no_key():
    """2026-12-15, live: noise through the board's chroma map has D high and E-G low, which read as
    B minor for every record. With the map's bias divided out, noise says nothing."""
    from live_analysis import harmony as h
    noise = h.BOARD_MAP_BIAS * 1.0          # what pink noise sends
    rng = np.random.default_rng(3)
    total = sum(h.combine(noise * (1 + 0.03 * rng.standard_normal(12)), None) for _ in range(200))
    k = h.key_of(total)
    assert k is None or not k["clear"]
    assert 1.15 < h.BOARD_MAP_BIAS[2] < 1.3 and 0.75 < h.BOARD_MAP_BIAS[4] < 0.85


def test_each_frame_is_corrected_by_its_own_maps_bias():
    """SPEC-092 Amendment "chroma v2": a frame with flags bit 2 has whitened chroma, whose map has its
    own bias (BOARD_MAP_BIAS_V2, measured in the firmware's host test). During a reflash v1 and v2
    frames mix, so the bias is taken per frame: noise from either map reads as no key, and a scale
    sent through either map reads as its key."""
    import dataclasses
    from live_analysis import harmony as h
    from live_analysis.feed import FLAG_CHROMA_V2
    assert h.map_bias(1) is h.BOARD_MAP_BIAS and h.map_bias(1 | FLAG_CHROMA_V2) is h.BOARD_MAP_BIAS_V2
    assert abs(h.BOARD_MAP_BIAS_V2.mean() - 1) < 1e-3

    d_major = np.zeros(12)
    for pc, w in ((2, 1.0), (4, 0.6), (6, 0.8), (7, 0.6), (9, 0.9), (11, 0.6), (1, 0.6)):
        d_major[pc] = w
    d_major = d_major / d_major.sum() + 0.5 / 12
    rng = np.random.default_rng(5)

    def column(shape, v2_share):
        hm = Harmony(FakeTempo(locked=False))
        for i in range(200):
            v2 = i < v2_share * 200
            sent = shape * (h.BOARD_MAP_BIAS_V2 if v2 else h.BOARD_MAP_BIAS) * (1 + 0.03 * rng.standard_normal(12))
            msg = frame(chroma=sent)
            if v2:
                msg = dataclasses.replace(msg, flags=msg.flags | FLAG_CHROMA_V2)
            hm.on_message(msg, i / 23.4, i / 23.4)
        return hm.take_column()

    for share in (0.0, 0.5, 1.0):
        k = key_of(column(np.ones(12), share))
        assert k is None or not k["clear"], share
        k = key_of(column(d_major, share))
        assert k["clear"] and k["tonic"] == 2 and k["mode"] == "major", share
    # Both maps end at 5 kHz mid-octave, so their biases share a shape (within about 4 %): the
    # per-frame choice is exact, not decisive.
    assert np.abs(h.BOARD_MAP_BIAS_V2 / h.BOARD_MAP_BIAS - 1).max() < 0.1


def test_the_chroma_of_every_v2_board_is_summed_and_v1_boards_stay_out():
    """SPEC-093 Amendment 1: the harmony is the same at every position, so every v2 board adds its
    frames (each as shares); a v1 board that is not chosen is too flat to add; without a v2 board the
    chosen board alone counts, as before."""
    import dataclasses
    from live_analysis import harmony as h
    from live_analysis.feed import FLAG_CHROMA_V2
    other, old = "aa:bb:cc:00:00:08", "aa:bb:cc:00:00:09"
    tempo = FakeTempo(locked=False)
    tempo.music = lambda mac, now_s: mac == tempo.chosen     # the gate is the chosen board's
    hm = Harmony(tempo)

    def send(mac, shape, v2, t):
        msg = dataclasses.replace(frame(chroma=shape * (h.BOARD_MAP_BIAS_V2 if v2 else h.BOARD_MAP_BIAS), mac=mac),
                                  flags=1 | (FLAG_CHROMA_V2 if v2 else 0))
        hm.on_message(msg, t, t)

    c_major, a_flat = triad(0, False), triad(8, False)
    for i in range(50):
        t = i / 23.4
        send(MAC, c_major + 0.01, True, t)               # the chosen board
        send(other, a_flat + 0.01, True, t + 0.001)       # another v2 board: added, as much as the chosen one
        send(old, triad(6, False) + 0.01, False, t + 0.002)   # v1, not chosen: out
    col = hm.take_column()
    assert hm.boards_in == 2
    assert abs(col[7] - col[3]) < 0.02 and col[6] < 0.02  # G (C major) and Eb (Ab major) equal, F# absent

    solo = Harmony(FakeTempo(locked=False))               # no v2 board: the chosen board alone
    for i in range(50):
        msg = frame(chroma=c_major * h.BOARD_MAP_BIAS + 0.01)
        solo.on_message(msg, i / 23.4, i / 23.4)
        solo.on_message(frame(chroma=a_flat * h.BOARD_MAP_BIAS + 0.01, mac=other), i / 23.4, i / 23.4)
    col = solo.take_column()
    assert col[0] > 0.2 and col[8] < 0.05 and solo.boards_in == 1


def test_the_reference_reads_keys_with_albrecht_and_shanahans_profile():
    """SPEC-095 benchmark 2026-12-17: Krumhansl & Kessler's profile took the dominant for the key in
    4 of 31 tracks; Albrecht & Shanahan's (2013, from a pop corpus) fitted beta 8, show_p 0.7."""
    assert REF_KEY.profile == "albrecht_shanahan" and ROOM_KEY.profile == "krumhansl_kessler"
    assert (REF_KEY.beta, REF_KEY.show_p, REF_KEY.hold_columns) == (8.0, 0.7, 4)
    c = np.array([.16, .01, .12, .01, .10, .06, .01, .22, .01, .10, .01, .19])   # C, its dominant loud
    assert name(int(np.argmax(_likelihood(c, ROOM_KEY)))) == "G"
    assert name(int(np.argmax(_likelihood(c, REF_KEY)))) == "C"
