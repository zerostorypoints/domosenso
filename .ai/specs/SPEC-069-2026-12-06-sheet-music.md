# SPEC-069: sheet music for the playing track — how far it goes, and the steps

Status: draft 2026-12-06, for the maintainer's decision before any build. The maintainer reads
notes and calls this "a proper game changer for music lovers"; the question is how far it can go and
how to cover all, or most, of the music. Builds on SPEC-067 (media-screen views) and SPEC-068
(Pocket listening). Research of 2026-12-06 (two rounds), sources at the end; inference is marked.

## The answer in short

- **No source of sheet music covers all tracks.** Open scores exist for classical music only
  (OpenScore, PDMX, IMSLP). Pop and jazz sheets are copyrighted and sold (Hal Leonard / Sheet Music
  Direct, Musicnotes): their APIs serve shops, not a home screen. Chord services (Chordify,
  Songsterr) have no public API. iReal Pro's jazz charts use a closed, scrambled format.
- **What covers (almost) every track is generating the notation from the recording itself**, on the
  home's own computer:
  - separate the voice and the instruments (Demucs);
  - find the melody and the chords (SheetSage2 / Sheet Sage, madmom);
  - track the beats (Beat This!);
  - for solo piano, transcribe every note (ByteDance's piano model).

  The result is a **lead sheet**: melody, chord symbols and bars. That is what pop and jazz
  musicians read.
- **The quality is honest, not perfect** (published figures, then inference):
  - **Solo piano:** close to readable (96.7 % onset F1 on MAESTRO).
  - **Pop and rock:** the vocal melody is right about two times in three (melody F1 67–74), and the
    chords are usable.
  - **Jazz chords:** weaker (64.5 % chord recall on JAAH).
  - **A band's or an orchestra's full score:** not readable.
  - **Commercial tools** (Klangio, Songscription) reach the same level: a good piano score and
    usable chords, never a skilled transcriber's sheet.
- **Following the music is exact for a generated sheet:** its note times are seconds of that very
  recording, so the track's position places the cursor. Only the player's position drift (tens to
  hundreds of ms) and a different master (a remaster, another service's version) get in the way.
  For an existing classical score, the score is aligned to the recording once, offline (Sync
  Toolbox, DTW).
- **The microphone is not enough:** its 31 third-octave bands carry no pitch. Every step after the
  first needs **the audio stream**, captured on the NUC.

## The steps

| step | what the screen and the phone show | needs |
|---|---|---|
| 0 | for classical tracks with an open score: the score's page, by the track's progress, no cursor; labelled approximate | nothing new: title → work (MusicBrainz, Wikidata P839 → IMSLP; OpenScore and PDMX metadata), Verovio in the browser |
| 1 | from the second play of any track: a generated lead sheet (or a piano score for solo piano), a bar cursor driven by the track's position, the badge "generated, may contain errors" | the audio captured on the NUC (a USB S/PDIF or line input from the streamer, or a Roon ALSA loopback); a worker on the NUC per new track, about 2–6 min without a GPU (inference) |
| 2 | the cursor corrected by the sound itself; vinyl and the Apple TV get one too | live alignment of the captured audio against the stored track (chroma, online DTW: Matchmaker, about 0.1–0.5 s, so bar or beat level) |
| 3 | the most-played tracks prepared overnight; a published chart preferred where the home owns one (iReal Pro, a bought sheet), aligned | a batch over the library; per-track corrections by the person |

What is stored per track (step 1): MusicXML, the beat map and the chords as JSON, about 50–200 kB,
keyed by the track and its duration. **The captured audio is deleted** after the analysis: keeping
it would be a copy of the stream (a streaming service's terms may forbid recording).

## What it looks like (proposal)

- **Media screen**, a new view **Score** (in the view helper and rotation like the others):
  - one or two systems of notation across the 1920 × 720 field, the current bar in the accent, the
    next system already visible;
  - the source named small ("OpenScore" or "generated");
  - while the score is being prepared: "Preparing the score for the next play".
- **Pocket**, a fifth view **Score** next to Lyrics: the score full width, scrolling with the music,
  a tap on a bar seeks there.

## Legal (inference, not legal advice)

- **Switzerland:** private use in the personal sphere is free (URG Art. 19(1)(a)); the ban on
  copying sheet music applies only outside it. Whether making an adaptation is covered is not
  settled in what was found.
- **Germany** (an EU example): making an adaptation, "insbesondere auch einer Melodie", is free;
  publishing it is not (UrhG §23).
- **Rules for the build:** transcriptions stay in the home; nothing is published or put in the
  catalog; no audio is kept.

## Decisions for the maintainer

1. **Hardware for step 1:** capture the stream on the NUC. Either a USB S/PDIF input fed from the
   streamer's digital out (covers streaming, the turntable through the streamer, and the Apple TV),
   or Roon's ALSA loopback (Roon only, "feasible but difficult").
2. **Start with step 0** (classical, no hardware) while step 1's hardware is chosen, or go straight
   to step 1.
3. **Licences of the models:** SheetSage2's weights are CC BY-NC (non-commercial), so they suit a
   home but not the catalog's code. Basic Pitch (Apache-2.0) and the piano model are open; Demucs
   is MIT. The catalog would ship the worker and fetch the weights at install.

## Sources

OpenScore (github.com/OpenScore/Lieder), PDMX (arxiv.org/abs/2409.10831), IMSLP
(imslp.org/wiki/IMSLP:API), MusicBrainz works (musicbrainz.org/doc/Style/Classical/Works),
Wikidata P839; Verovio (github.com/rism-digital/verovio); Sheet Music Direct API
(api.sheetmusicdirect.com), Musicnotes affiliates, Chordify (chordify.net/llms.txt), iReal Pro
parser (github.com/drs251/pyRealParser); Spotify Web API changes (developer.spotify.com/blog/
2024-11-27-changes-to-the-web-api); Basic Pitch (github.com/spotify/basic-pitch); ByteDance piano
transcription (arxiv.org/abs/2010.01815); MT3 (arxiv.org/pdf/2111.03017), YourMT3+
(arxiv.org/pdf/2407.04822); Demucs timing (linuxlinks.com, Demucs); Beat This!
(arxiv.org/html/2407.21658v1); Sheet Sage (arxiv.org/abs/2212.01884), SheetSage2
(huggingface.co/drgaz/SheetSage2); PM2S (github.com/cheriell/PM2S); Sync Toolbox
(github.com/groupmm/synctoolbox); Matchmaker (arxiv.org/html/2510.10087v1); Roon audio on Linux
(help.roonlabs.com/portal/en/kb/articles/audio-on-linux); URG Art. 19 (swissrights.ch); UrhG §23
(gesetze-im-internet.de/urhg/__23.html); Klangio review (musicradar.com), Songscription
(techcrunch.com, 2025-06-30).
