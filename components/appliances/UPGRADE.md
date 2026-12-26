# appliances: upgrade notes

## 0.3.0

Nothing to do. New: the kind `air_conditioner`, known by its `climate` entity. Ramka shows and controls it from 0.59.0; an
older one does not show it. With the component `energy` in the same home take 0.4.1 or later, which knows it is no machine with a run.

## 0.2.0

Nothing to do. New and optional: a speaker may name `bass`, `treble` (numbers) and `loudness` (a switch), as the Sonos
integration has them; a surface can then set them. A machine's sensor has a new attribute `last_run`, which is null until the
next run ends.

## 0.1.0

First version.
