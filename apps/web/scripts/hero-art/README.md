# Omni hero previews

Run the web app from `apps/web`. Open `/preview/heroes` to compare the concepts.
The gallery links to `/preview/heroes/<hero>`. Use **Pair** to place a text
opening before the hero, or visit `/preview/heroes/<hero>/<opening>#hero`
to start at the illustration. The original essay is named `passage`.

The left and right arrow keys change heroes. Shift + H hides or restores the
controls. The settings in the URL let reviewers share the same spacing, type,
art size and motion. Interactions use example data and reset when you leave.

## One Silicon. Many models.

Open `/preview/reveals` for the ten treatments of the same post-scroll
headline. Choose **Start with intro** to read Passage first, or open a hero
and use the stack menu to try another opening, reading or dial.
For example, `/preview/reveals/koi/halo#hero` starts at Koi below Halo.
Remove the fragment to start with Halo, or use `/preview/reveals/koi`
for the hero alone. The two galleries have separate keyboard navigation.

## Artwork

The drawings in `public/heroes/art` are checked in. The app build does not run
the print scripts. To regenerate the artwork with the web app’s installed Sharp
encoder, run the following from `apps/web`.

```sh
for print in meadow cabin rail scout airmail wallet tide planets
do
  node "scripts/hero-art/$print.mjs"
done
```

Set `PROOFS` to an existing output directory to also write PNG proofs. Keep
those proofs outside `public`. Pollen reuses the botanical prints from Garden.
Patch and Signal draw their interactive scenes in the browser.

The gallery uses separate WebP snapshots in `public/heroes/<hero>.webp`. To
refresh a thumbnail, open the standalone preview with `?motion=off` in a
1440 × 900 viewport, leave the controls visible and wait for fonts and images.
Capture only `.omni-hero` and scale the 1440 × 768 region to 900 × 480.
For the second collection save the same crop to `public/reveals/<hero>.webp`.

Run `npm run check` and `npm test` after changing a scene. The rendering tests
cover gallery links, navigation order, all pairs, and the shared content that
follows each hero.
