# Health Dashboard

A private dashboard for your Apple Health and Fitbit data. Drop your export zips onto the page and it builds charts of resting heart rate, HRV, sleep, steps and readiness.

**Your data never leaves your device.** Files are read and processed in your browser (in a Web Worker). Nothing is uploaded, saved or shared, and the page's Content-Security-Policy blocks every network request (`connect-src 'none'`). Close or refresh the tab and the data is gone.

## Use it

1. Open the site (GitHub Pages), or run it locally (below).
2. Drop in one or both:
   - **Apple Health:** iPhone → Health → profile picture → *Export All Health Data* → `export.zip`
   - **Fitbit / Google Health:** [takeout.google.com](https://takeout.google.com) → select *Google Health* (Fitbit) → export as `.zip`
3. Use the date picker to change where Apple data starts. By default it starts after your last 45+ day break in Apple Watch wear, which skips an old Watch or a long gap.

## What it shows

- **Apple Watch:** resting heart rate, HRV (SDNN), sleep and stages, steps, respiratory rate, exercise minutes, active calories and VO₂ max, with a baseline table.
- **Fitbit:** monthly trends for resting heart rate, sleep, HRV (RMSSD) and Readiness, plus your first 3 months compared with your last 6 weeks.
- **Watch vs Fitbit:** sleep and resting heart rate side by side on the days both devices were worn.
- **Sleep:** a night-by-night chart of your sleep stages (deep, core/light, REM, awake) through the night, plus your last 14 nights stacked by stage. Tap a night to open it.

Data that Google Health copied in from Apple Health, and Fitbit's duplicate sleep records, are filtered out so nothing is counted twice. HRV is never compared across devices: Apple reports SDNN and Fitbit reports RMSSD, which are different measures.

## Run locally

Browsers don't run Web Workers from `file://`, so serve the folder:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Tech

Plain HTML/CSS/JS, no build step. [fflate](https://github.com/101arrowz/fflate) streams the zip, so only the needed files are decompressed. A 400 MB Apple export takes a few seconds. [d3](https://d3js.org) draws the charts. Both are bundled in `vendor/`. Fonts: Bravo by Michael Chereda (SIL OFL) for titles and numbers; Olympus Mount by Imagex for text. Both are in `fonts/`.

Not medical advice.
