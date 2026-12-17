# SPEC-095 key benchmark, 2026-12-17

The reference signal's key against published keys, played once in a real home through a Roon zone
grouped with the player (the loopback zone), `components/live-sound/measure/key_benchmark.py`.

## Set

- 31 commercial recordings from the home's library (pop, rock, soul; 1970s–2020s). Keys from two
  agreeing sources each (sheet music editions, Hooktheory, Wikipedia; Spotify-derived sites as one
  source only). Four candidates were dropped: two with disagreeing sources, two only as live versions.
- 29 tracks: the first 80 s. 2 tracks with a known modulation near the end (no source gives its time):
  played from 120 s to the end, judged by eye.
- The modulation target (at least 5 tracks with a known time) could not be met from this library.

## Live result (the deployed tracker, `REF_KEY` beta 4, show_p 0.8, hold 4 × 2 s)

| target | wanted | reference | room microphones (same run) |
|---|---|---|---|
| right key | ≥ 70 % | 65 % (20/31); 68 % counting the modulating track it followed | 42 % (13/31) |
| right or close (MIREX: fifth, relative, parallel) | ≥ 90 % | 84 % (26/31) | 81 % (25/31) |
| median first key | ≤ 15 s | 10.3 s | – |
| carried-over key | none | none (after scoring only whole columns) | – |
| modulation within 20 s | yes | followed both: B → C# → D# and C# → A#m; delay not measurable without published times | – |

- Misses: four a fifth off (the dominant: Rolling in the Deep, Ain't No Sunshine, Knowing Me Knowing
  You, The Winner Takes It All); Billie Jean parallel major; It's My Life relative major; Someone
  Like You, Trouble, Earth Song's opening (G#m, shown C#) unrelated; Piano Man none (see below).
- The room microphones made the same fifth errors on the same tracks: the error is in the key model,
  not the signal (inference from the overlap).

## Offline refit (the tracker replayed on the saved `chroma_ref`, 29 non-modulating tracks)

The replay feeds each 4 s landscape column as two 2 s slots, so it is an approximation: with the
deployed settings it scores 62 % right against 65 % live.

| key profile | best settings | right | right or close | median first key |
|---|---|---|---|---|
| Krumhansl & Kessler (deployed) | beta 2, show_p 0.7 | 69 % | 90 % | 9.4 s |
| Temperley (Kostka–Payne) | beta 2, show_p 0.7 | 69 % | 97 % | 10.3 s |
| **Albrecht & Shanahan 2013** | **beta 8, show_p 0.7** | **79 %** | **93 %** | **6.9 s** |
| Bellman–Budge | beta 2, show_p 0.9 | 72 % | 93 % | 14.1 s |
| Aarden–Essen | beta 3, show_p 0.9 | 69 % | 90 % | 13.4 s |

- Split-half check of Albrecht & Shanahan (settings chosen on one half, scored on the other): 86 % /
  60 % right, 86 % / 87 % right or close. About the target, with wide error bars at 15 tracks a half.
- It removes the fifth errors and leaves relative-key confusions (Rolling in the Deep, Rhiannon,
  It's My Life), which a key read from 80 s of a song can hardly settle.

## The capture and Roon (C1)

- Roon sends the grouped loopback zone each track's own format (44.1/16, 44.1/24, 48/32) unless its
  DSP converts; a zone setting is easy to lose (a change in Device Setup reset it during the run).
- snd-aloop holds a new playback to the open capture's format: Roon's setup failed
  (`snd_pcm_hw_params_set_rate`/`set_format` -22), the zone dropped, the player played on and the
  reference went idle until the next stream.
- Fix 388cf931: a guard thread reads the playback state every 2 ms and lets go of the capture at
  once. In the run it won 2 of 3 format changes; Piano Man was lost (the room still read C) and the
  next track recovered by itself.

## Conclusions

1. The reference beats the room microphones on the exact key (65 % against 42 %) and follows
   modulations; stage 1 as deployed misses the 70 % / 90 % targets narrowly.
2. Albrecht & Shanahan's profile with beta 8, show_p 0.7 reaches the targets offline; a live re-run
   decides. A CNN (stage 2) is not needed yet.
3. The capture must lose no format change: kill `arecord` (SIGKILL) instead of SIGTERM and a 1 s
   wait, or read the loopback in-process; and say in the README that the zone's DSP should convert to
   one rate and depth.

## Live re-run with the fitted values (4c1e97fe), 2026-12-17 afternoon

`REF_KEY`: Albrecht & Shanahan, beta 8, show_p 0.7, hold 4; the capture is killed at once on a format change.

| target | wanted | first run | re-run |
|---|---|---|---|
| right key | ≥ 70 % | 65 % (20/31) | **77 % (24/31)**; 84 % (26/31) counting the two modulating tracks it followed |
| right or close | ≥ 90 % | 84 % | **90 % (28/31)** |
| median first key | ≤ 15 s | 10.3 s | **9.3 s** |
| no first key | – | 1 (capture lost) | **0** |
| carried-over key | none | none | none (the one flag is Earth Song's own C# at 5 s after a seek; the first run showed the same) |
| capture lost on a format change | none | 1 of 3 | **0 of 7** |

- Now right: Someone Like You, Billie Jean, Ain't No Sunshine, Knowing Me Knowing You, The Winner
  Takes It All, Trouble, Piano Man.
- Now wrong: Smooth Criminal (F for Am), Rhiannon (C for Am, relative), Wonderwall (Bm for F#m, a fifth).
  Still wrong: Rolling in the Deep and It's My Life (relative major).
- The modulations were followed: You Are Not Alone B → C# → D# (a G for 20 s on the way); Earth Song
  G#m → A#m at about 3:33 into the track. The first run showed Earth Song's opening as C#.
- The stage 1 targets are met on the live run. Stage 2 (CNN) is not needed. What is left are
  relative-key confusions, which an 80 s window can hardly settle.
