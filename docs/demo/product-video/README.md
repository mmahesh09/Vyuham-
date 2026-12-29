# The 60-second product video

`frontend/public/demo/vyuham-60s.mp4`, shown on `/try`. It is silent, and the words on `/try` under the player repeat it.

`build.py` holds the seven scenes: their text, lengths and camera moves. To change the video:

1. Copy into `assets/`: `step-connect`, `check-readonly`, `step-ask`, `pipeline-canvas` and `dashboard` (`.webp`) from `frontend/public/product`, and `frontend/src/app/icon.svg` as `mark.svg`. Put Instrument Sans and Geist in `assets/fonts` as `instrument.woff2` and `geist.woff2`. `rows.png` and `sql.png` are screenshots of the live demo.
2. Run `mkdir compositions`, then `python build.py`, then `npx hyperframes check`.
3. Run `npx hyperframes render --output vyuham.mp4`.
