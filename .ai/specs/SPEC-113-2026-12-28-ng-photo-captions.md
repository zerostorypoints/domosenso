# SPEC-113 Photo captions and legibility in Ramka NG

Status: approved 2026-12-28 by the owner
Source: owner request to make the photo caption options reusable in Ramka NG.
Extends SPEC-057 and SPEC-072. Base ramka 0.67.0, target 0.69.0.

## Goal

A person chooses which captions to see and how to keep them readable on each display.
Home Assistant provides the existing per-screen settings mechanism. It does not render these
captions. The presentation belongs to the shared Ramka component because it works with any
home's photo library. Album selection and private source bindings stay in the home.

## Devices and integrations

Use the existing NG browser, Home Assistant helpers and photo index. No new hardware, application,
permission, network service or dependency. Verify in browser staging. Hardware parity remains
unverified until each installation has been tested.

## Inputs and settings

In NG Settings, group caption choices together when photos are available.
All settings follow the existing per-screen store, including local and preview screens.
Use the same keys in a hand-authored card's helpers map. Without a helper use the default and
do not offer an unusable control. No required installation input.

| Setting | Values (strings) | Default | Example |
| --- | --- | --- | --- |
| photo_title | on, off | on | off |
| photo_date | on, off | on | off |
| photo_ink | light, auto, dark | light | auto |
| photo_vignette | standard, subtle, off | standard | subtle |
| photo_exif | off, on | off | on |
| photo_shadow | standard, subtle, off | standard | subtle |

A wall screen can show camera details with subtle shadows while a handheld screen keeps its defaults.
Changing a choice updates the current frame without stepping the slideshow.

## Behaviour and data

- Apply to Ambient including interleaved photos, the Photos page and overview photo tile.
  Show album or event title and date independently. Add one compact camera line when enabled and space allows.
  Omit absent fields and hide a missing line without leaving space. Keep controls usable on phones.
- Prefer the existing index entry for the current path. It already contains camera, lens, focal,
  aperture, exposure and ISO display strings. Never derive camera data from the resized series copy.
  Expose the formatter and a bounded local JPEG header reader for galleries with direct images
  and no index. Use an existing blob or a same-origin media header only, with no external fetch,
  no GPS, serial numbers, HTML or raw EXIF output. Never delay a photo or show the previous
  photo's details when a request fails or finishes late. No extra reads when disabled.
- Standard preserves existing styles. Subtle reduces the halo on small caption and header text
  over photos. Off removes their shadow. Keep the main clock's size and shadow strength.
- Vignette controls the existing photo gradients at full, half or zero opacity.
- Light and dark force text colour. Auto chooses dark or light separately for the Ambient
  header and the caption using a small local sample of the displayed image. Sample again on
  image and layout changes, fall back to light on unreadable images. No upload or added requests.
  Leave music, controls and unrelated screens alone.

## Provides, consumes and ownership

Six optional stable helpers for screens with photos, input_select.<prefix>_ng_<s>_photo_{title,date,exif,ink,vignette,shadow}. Consume existing photo entities and index.
Managed package, dashboard templates, NG cards, translations and tests belong in ramka.
No changes to local media, albums, classic cards, Studio, the Android app or the gallery backend.

## Compatibility and notices

Additive only. Existing dashboards without the helpers keep working. Document render, reload
and resource refresh in UPGRADE.md. No bridge, migration of private files or new notice kinds.

## Verification

Test missing helpers, per-screen isolation and persistence, default appearance, optional fields,
invalid JPEGs, stale results and rapid slides. Verify fresh render with and without photo_dir and
upgrade of an older dashboard. Run targeted Node and template tests, package validation and catalog
checks. Check fictional photos in light and dark browser staging, including mixed backgrounds, unreadable images, narrow layouts, long
metadata, disabled state, and both Ambient rotation modes.

## Out of scope and open questions

No new EXIF storage, geolocation, photo upload, automatic change to a live home or global restyling.
Direct gallery adapters remain responsible for supplying the current image. No open design questions.
