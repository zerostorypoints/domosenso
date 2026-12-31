# SPEC-109: Ramka photos that stay on a NAS

- **Status:** approved by the home owner 2026-12-27
- **Source:** a home with a large photo archive on its NAS. `photo_dir` must lie under `/config/www`, and Home Assistant does
  not serve a symbolic link that leads out of it, so the whole archive would have to be copied.

## Goal

The Ramka draws from a folder outside `/config/www` and keeps only what is on screen. Placement test: a change of the
Ramka component; any home with its photos on a NAS has the same need.

## Input

`photo_source` (path, optional, with `photo_dir`). Absent: every rendered file and script behaves as before.

## Behaviour

- `shell_command.<prefix>_{index,albums,pick}` keep their ids and output, and call `shell/ramka_source.py`. `index` then
  prints `{"photos", "pending"}`; the index automation repeats it until nothing is pending, at most 60 times, because a
  shell command ends after 60 seconds.
- The list and the rotation are in `/config`, never in `www`: both name the family's folders and `/local/` needs no login.
- A series is copied to `<photo_dir>/@series/` (since amendment 1 `@series/__pycache__/`): at most 1920 pixels, upright, no EXIF, colour profile kept. The current and
  the previous series stay. Files are deleted in that folder only.
- Nothing is written to the source. An empty or missing source is one out of reach: the list and the last series stay.
- A NAS that does not answer does not hold the screen: a pick gives up after 25 seconds and returns the last series, an
  index run after 52 and keeps what it has read. Only one pick and one index run work at a time.
- A listing that takes longer than one run goes on in the next; until the first is complete a pick draws from what is found.
- A folder that cannot be read keeps its photos in the list. A damaged photo is left out.
- Left out: hidden, `@` and `#` folders, folders ending in `.files`, photos in the top folder, anything but JPEG.

## Not here

Filters by date, camera or people; HEIC, raw files and videos.

## Tests

`tests/test_ramka_shell.py` (`test_source_*`) and `tests/test_ramka_render.py` (`test_photo_source_*`).

## Amendment 1 (2026-12-31): nothing that goes is in a backup's way

A backup lists a folder and then opens each file; with `securetar` before 2026.12.0 (Core 2026.12.3, Supervisor up to 2026.12.4) one
file that is gone by then ends the whole backup. No script can tell for sure that a backup runs: Core's backup manager has a
state, but a backup the Supervisor starts by itself only calls the integrations' hooks. Both leave out `**/__pycache__/*`.

- Every file the scripts remove or rename lies in a folder `__pycache__` beside its target, so the rename stays atomic: the copies
  in `<photo_dir>/@series/__pycache__/`, the stand-ins of SPEC-057 in `<photo_dir>/@ramka-long/__pycache__/`, the unfinished
  listing in `/config/__pycache__/`, and all temporary files. Only what an earlier version left is removed where it lies, once.
- A new file that a script will remove or rename goes there too; `test_*_takes_away_no_file_a_backup_packs` checks it.
