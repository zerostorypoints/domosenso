# ramka: the photo slideshow

How the Ramka's photos page picks, shows and captions photos, and what decides what you see. For an
agent answering an owner's question, and for the owner. Read from the code of this component
(`shell/ramka_pick.py`, `shell/ramka_index.py`, `cards/photo-frame-card.js`, the photo parts of
`templates/package.yaml.j2`); ramka 0.2.0 and later, with the input `photo_dir` set.

## In short

- **An event is a folder.** The caption names the folder the photo lies in, exactly as it is
  written on disk, and with the setting "Folder levels in the caption" also the folders above it
  (`Lisbon › Day 1`). Nothing else names it: no album, no tag, no EXIF field.
- **A photo does not come again for a set number of photos.** The Photos page's setting "A photo comes
  again after" says how many (default 1000). Each time the photos page comes round, an event is drawn
  at random, then up to five of its photos (the page's count), ten seconds each. An event with too few
  photos is followed by the next one in the same series.
- **A large folder does not crowd out the small ones.** An event is drawn by the square root of its
  photos: 1200 photos come about 3.5 times as often as 100, not 12 times.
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
without EXIF, of the series on screen and the one before, in `@series/__pycache__/`. A backup leaves folders of that name out, so a
copy that goes while it runs cannot make it fail; after a restore the next series makes the copies again.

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
  is shown through a short stand-in, a hard link (or a copy) at `@ramka-long/__pycache__/<hash>.jpg` in the photo
  folder, which the picker and the index make and the index removes once no photo needs it; the
  caption still names its real folders. A caption wider than the screen ends in "…".

## How the draw works

The ambient rotation runs climate → air → plants → photos → status, each page that the home has.
On the photos page, the loop calls `shell_command.<prefix>_pick`, which runs `ramka_pick.py`. It
lists every event folder (as above) and the folders above them: the photo tree. With albums chosen
on the settings dashboard's Photos page (folder paths, `2026` or `2026/07`), only the folders inside
them count. `2026/07` is all of a folder; `2026/07/.` only the photos that lie in it directly, which is what
the page saves for a ticked folder with one inside it left out. Then:

1. **What rests.** The photos among the last ones shown are left out: as many as the setting "A photo
   comes again after" says (`input_number.<prefix>_photo_repeat`, 0 to 5000, default 1000), but at most
   half of the photos in the chosen folders, so that there is always something to draw from. 0 is no
   limit; a 0 becomes 1000 again at the next restart, as with a new setting.
2. **An event**, at random, weighted by the square root of its photos. The five events shown last
   rest while others have photos.
3. **Photos of that event**, in random order, up to the Photos page's count (default 5): first those it
   has not shown since it last went through all of them. When it has fewer, the next event drawn fills
   the series up.

With `photo_source`, a photo that looks like one of those that rest is passed over: the same shot saved
again under another name, smaller, turned or in another folder. Two shots taken one after the other
still count as two photos. Where so many photos are copies that a series stays short, the older ones may
come again sooner than the setting says.

Ramka NG's Ambient with photos *between the screens* draws on its own, from the photos in `index.json`, and
keeps the same number of them from coming again. With `photo_source` those are only the last two
series; when all of them have been shown, the oldest comes first. A browser forgets this when the page loads anew.

What was shown is kept in `.ramka_rotation.json` next to `photo_dir` (for `/config/www/ramka`:
`/config/www/.ramka_rotation.json`). A folder or photo added since is drawn
from at once, a removed one drops out; deleting the file forgets what was shown.

The loop then shows the series for 10 seconds per photo, the page cross-fades from one to the
next, and the rotation moves on. One pass of the whole rotation with all five pages is 130
seconds, so a photo series comes about every two minutes while the tablet is in ambient mode;
fewer pages (an absent input, `status_page: false`) make the pass, and the wait for the next
series, shorter.

What follows from that:

- **How the tree is arranged counts.** A trip of 1000 photos in ten day folders comes about three
  times as often as the same photos in one folder.
- 1000 photos of ten seconds are not quite three hours of photos.
- To show a set of photos more often, choose its folders as albums on the Photos page.
- An empty `photo_dir` (no event folder) skips the photos page.
- Nothing is drawn while the music view is on, the tablet is off or in controls mode: the loop
  only runs in ambient mode.

## The caption

In Ramka NG, open **Settings → Photo captions** on each display with photos.
The title and date start visible. Hide either independently, or keep just camera details.
**Text colour** starts light. Choose Dark for consistently bright photos or Auto to choose
separately for the Ambient header and the caption. Auto samples the displayed image locally
on load and resize. If the browser blocks pixel access, text stays light.
**Edge shading** keeps the standard gradients by default. Subtle halves their opacity.
None removes them. These choices do not restart the slideshow.

**Camera details (EXIF)** starts off. Turn it on to show available camera, lens, focal length,
aperture, shutter speed and ISO under the date. **Text shadow** offers Standard (the default),
Subtle and None. It applies to small captions and the small header text above a full-screen photo.
The overview tile, Photos page and both Ambient rotation modes use the selected photo's details.
Long lines shorten to fit. A photo without details keeps its ordinary caption.

The source is the existing photo index, even when the displayed copy has lost its metadata.
No additional image request is made for an indexed library. The switch controls display only.
It does not strip data from the file or index. For a manually configured NG card, bind these keys
inside its existing helpers map to the screen's HA selectors. For example, on a wall screen:

```yaml
helpers:
  photo_title: input_select.ramka_ng_wall_photo_title
  photo_date: input_select.ramka_ng_wall_photo_date
  photo_ink: input_select.ramka_ng_wall_photo_ink
  photo_vignette: input_select.ramka_ng_wall_photo_vignette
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
