# The homepage demo film

`frontend/public/demo/home-demo.mp4` (18 seconds, silent, loops) and its poster `home-demo.webp`, shown under the homepage's hero by
`frontend/src/components/marketing/home-demo.tsx`. Every screen is a screenshot of the real demo on `/try`.

When the demo changes, or to change the film:

1. Retake `assets/ask`, `rows`, `sql` and `checks` (`.png`) at the same size (1361 x 800, twice the pixels), after asking "Which channel brings the most revenue?".
2. Put Instrument Sans and Geist in `assets/fonts` as `instrument.woff2` and `geist.woff2`.
3. Edit `compositions/demo.html` (words, times, camera), then run `npm run check` and `npx hyperframes render --output demo.mp4`.
4. Compress it: `ffmpeg -i demo.mp4 -an -c:v libx264 -preset medium -crf 25 -pix_fmt yuv420p -movflags +faststart home-demo.mp4`. The poster is the frame at 3.6 seconds.
5. Keep the hidden description in `home-demo.tsx` matching what the film shows.
