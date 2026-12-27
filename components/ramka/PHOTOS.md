# ramka: the photo slideshow

How the Ramka's photos page picks, shows and captions photos, and what decides what you see. For an
agent answering an owner's question, and for the owner. Read from the code of this component
(`shell/ramka_pick.py`, `shell/ramka_index.py`, `cards/photo-frame-card.js`, the photo parts of
`templates/package.yaml.j2`); ramka 0.2.0 and later, with the input `photo_dir` set.

## In short

- **An event is a folder.** The caption names the folder the photo lies in, exactly as it is
  written on disk, and with the setting "Folder levels in the caption" also the folders above it
  (`Lisbon › Day 1`). Nothing else names it: no album, no tag, no EXIF field.
- **Every photo has the same chance.** Each time the photos page comes round, an event is drawn at
  random, weighted by its photos not yet shown, then up to five of them (the Photos page's count),
  ten seconds each. No photo comes twice before every photo has come once, and the same event never
  comes twice in a row while another has photos left.
- **The date comes from the photo** (EXIF "date taken"), and only when it has none from the file's
  modification time.

## Where the photos live

`photo_dir` (default `/config/www/ramka`) is a folder inside Home Assistant's `www` directory.
Inside it, put folders of JPEGs, at any depth:

```
/config/www/ramka/
  2026/
    07/
      Lake trip/            event "Lake trip"
        IMG_1001.jpg
        IMG_1002.jpg
    08/
      Grandma's birthday/   event "Grandma's birthday"
  Summer 2025/              event "Summer 2025"
  a.jpg                     never shown: a photo directly in photo_dir belongs to no event
```

Counted as an event: every folder that holds at least one `.jpg` or `.jpeg` directly. A folder that
holds only other folders (`2026/`, `07/` above) is no event and never shown by itself. Left out:

- photos directly in `photo_dir` (the top level);
- other formats: HEIC, PNG, WebP, video. Convert them to JPEG first (a phone's "most compatible"
  export, or any converter);
- hidden files and folders (a name starting with `.`) and folders starting with `@`, such as a
  Synology's `@eaDir` thumbnails;
- from the captions only: a file Pillow cannot open (damaged, or not really a JPEG) gets no index
  entry; it can still be drawn and then shows without a caption, or not at all.

## Photos that stay on a NAS

With `photo_source` (0.65.0, SPEC-109) the photos stay in a folder outside `/config/www`, such as a NAS share mounted at
`/media/photos`, and nothing is written there. `photo_dir` then holds only copies for the screen, at most 1920 pixels long and
without EXIF, of the series on screen and the one before, in `@series/`.

- **Mount the share with an account that may only read it.** Home Assistant's form for a network share has no read-only
  switch, and an administrator can delete files in the media browser.
- Everything below about events, the draw and albums is the same. Folders ending in `.files` are left out too: an old album
  program's thumbnails, one folder per photo.
- The list of all photos (`/config/.ramka_photos.json`) and the cycle (`/config/.ramka_rotation.json`) lie outside `www`,
  because `/local/` needs no login and both name the folders. `index.json` names only the copied photos.
- The list is made again at start and every 15 minutes. The dates of new photos are read in runs of 40 seconds, one after
  another; a photo can be shown before its turn.
- With the NAS off, the last series stays on screen and the list is kept.
- The Folder integration is not needed.

## Event names come from the file system

The name on screen is the last part of the folder's path, as it is: `2026/07/Lake trip` shows
`Lake trip`. The Photos page's **Folder levels in the caption** (1, the default, 2, 3 or all) adds
the folders above it, outermost first: with 2 it shows `07 › Lake trip`, with all `2026 › 07 › Lake
trip`. So:

- **Name the folder the way it should read**, with spaces, capitals and diacritics (`Urodziny
  babci`, `Wakacje w Grecji`). `lake-trip` shows `lake-trip`: hyphens and underscores are not
  turned into spaces, and nothing is translated.
- With 1 level the parent folders only sort the files; with more they read in the caption too, so
  name them the way they should read. A year or a date in the folder name is not needed for the
  caption: the date is shown anyway, from the photo.
- Two folders with the same name in different places (`2025/07/Summer`, `2026/07/Summer`) are two
  events with the same caption.
- Renaming a folder renames the event from the next index rebuild (below) on.
- The whole path of a photo, `<folders>/<file>`, is held in a helper of 255 characters. A longer one
  is shown through a short stand-in, a hard link (or a copy) at `@ramka-long/<hash>.jpg` in the photo
  folder, which the picker and the index make and the index removes once no photo needs it; the
  caption still names its real folders. A caption wider than the screen ends in "…".

## How the draw works

The ambient rotation runs climate → air → plants → photos → status, each page that the home has.
On the photos page, the loop calls `shell_command.<prefix>_pick`, which runs `ramka_pick.py`. It
lists every event folder (as above) and the folders above them: the photo tree. With albums chosen
on the settings dashboard's Photos page (folder paths, `2026` or `2026/07`), only the folders inside
them count. Then:

1. **An event**, at random, weighted by its photos not yet shown in the running cycle: an event
   with 300 photos left is 300 times as likely as one with a single photo left. The event shown
   last is left out while another has photos left.
2. **Photos of that event.** Up to the Photos page's count (default 5) of the event's photos not
   yet shown, in random order; fewer when fewer are left.
3. **A new cycle** starts once every photo of the chosen folders has been shown.

The cycle is kept in `.ramka_rotation.json` next to `photo_dir` (for `/config/www/ramka`:
`/config/www/.ramka_rotation.json`). A folder or photo added mid-cycle joins the running cycle; a
removed one drops out; deleting the file starts the cycle anew.

The loop then shows the series for 10 seconds per photo, the page cross-fades from one to the
next, and the rotation moves on. One pass of the whole rotation with all five pages is 130
seconds, so a photo series comes about every two minutes while the tablet is in ambient mode;
fewer pages (an absent input, `status_page: false`) make the pass, and the wait for the next
series, shorter.

What follows from that:

- **Folders show as often as their photos.** How the tree is arranged (per year, per trip, per day)
  does not change how often a photo comes: a year with 1000 photos fills about ten times as many
  series as one with 100, and a folder with one photo shows it once per cycle. With 2500 photos and
  five per series, a cycle is about 500 series (about 17 hours of ambient mode at one series every
  two minutes).
- To show a set of photos more often, choose its folders as albums on the Photos page.
- An empty `photo_dir` (no event folder) skips the photos page.
- Nothing is drawn while the music view is on, the tablet is off or in controls mode: the loop
  only runs in ambient mode.

## The caption

In Ramka NG, open **Settings → Turn through screens** on each display with photos.
**Camera details (EXIF)** starts off. Turn it on to show available camera, lens, focal length,
aperture, shutter speed and ISO under the date. **Text shadow** offers Standard (the default),
Subtle and Off. It applies to small captions and the small header text above a full-screen photo.
The overview tile, Photos page and both Ambient rotation modes use the selected photo's details.
Long lines shorten to fit. A photo without details keeps its ordinary caption.

The source is the existing photo index, even when the displayed copy has lost its metadata.
No additional image request is made for an indexed library. The switch controls display only.
It does not strip data from the file or index. For a manually configured NG card, bind these keys
inside its existing helpers map to the screen's HA selectors. For example, on a wall screen:

```yaml
helpers:
  photo_exif: input_select.ramka_ng_wall_photo_exif
  photo_shadow: input_select.ramka_ng_wall_photo_shadow
```

Local gallery adapters can reuse `cameraLine()` from `cards/ng/widgets/photo-details.js`.
Create one per mounted caption. Call `line.show(element, ctx, {blob})` with the current JPEG blob,
or pass `{url}` for a same-origin HA media, local or image proxy URL. Supply `{index, entry}` for
indexed photos, including while the index is pending. Call `line.destroy()` on unmount.
Direct JPEG details use at most the first 256 KiB. GPS and serial numbers are excluded.

The classic frame shows two lines at the bottom left:

1. `<event> · <date>` (with more folder levels set: `<folders› …› event> · <date>`), the date in the language of the Home Assistant user the tablet is signed in
   as (en, de, pl);
2. camera, lens, focal length, aperture, exposure time and ISO, each only when the photo's EXIF
   has it.

They come from `<photo_dir>/index.json`, which `ramka_index.py` writes (inside the Home Assistant
container, with its Pillow): one entry per photo with `event` (the folder's name), `folder` (its path, for the caption levels), `date` (EXIF
DateTimeOriginal, else DateTime, else the file's modification time), size and the camera fields.

The index is rebuilt:

- when Home Assistant starts;
- every 15 minutes;
- when the folder sensor sees the number of photos one level down change (the Folder
  integration's entry, added in the UI; without it the two rebuilds above still run);
- right away by the picker when a photo it drew is not in the index yet (a folder added since the
  last rebuild), so a new folder has its caption on first show.

The card reloads the index every 5 minutes, and at once when the photo on screen is not in its copy.

**Wrong date?** Photos that lost their EXIF (some messenger apps strip it, screenshots never had
it) fall back to the file's modification time, which is often the day the file was copied. Fix it
in the photo's EXIF ("date taken"); renaming the file does not help.

## Adding, removing, renaming

Copy a folder of JPEGs into `photo_dir` (a NAS share, `scp`, the file browser of the host). Nothing
to restart: the picker sees the folder on its next draw and indexes it then. Removing works the same
way. The Ramka's own files (`index.json`, `.ramka_rotation.json`) are rewritten by the scripts; do not
edit them.

## Who can see the photos

Home Assistant serves `/config/www` at `/local/` **without a login** (verified in the 2026.9.2
source: `/local` is registered as a static path, like the frontend's own files, and a static path
checks no authentication). Anyone who can reach the Home Assistant address can open
`<HA URL>/local/<photo_dir under www>/index.json`, which lists every photo's path, and then each
photo. At home that is everyone on the network; with a remote way in (a Cloudflare Tunnel, a
forwarded port, Nabu Casa) it can be anyone on the internet who guesses the folder name.

Choose the photos with that in mind, or keep remote access to people who already have the
address. (The image entity the tablet shows goes through Home Assistant's own login; the files
under `/local/` do not.)
