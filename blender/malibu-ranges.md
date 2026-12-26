# Santa Monica Mountains

The ridge visible inland from Malibu is a separate, non-playable terrain mesh. Its lighting is independent of the street lighting atlas. No new mountains are added to the collision world or to the geometry exported by `tools/export-street-probes.ts`.

## Sources

- [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program), [one third arc-second seamless elevation](https://data.usgs.gov/datacatalog/data/USGS%3A3a81321b-c153-416f-98b7-cc8e5f0e17c3). Public domain. Use the [N35W119 GeoTIFF](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/n35w119/USGS_13_n35w119.tif), NAD83, SHA-256 `28fb065b1f33a57bee117377c65558e004488b97d5c61ec4f13c763b9b837afb`. The download URL tracks the latest tile. The shaper checks the digest so a data update cannot silently alter the skyline.
- [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest via Poly Haven, CC0. The same 4096 × 2048 HDR source, solar projection and exposure are used by the street bake.

## Rebuild

Use the repository root. Keep the source tile and intermediates outside the shipped public directory. Python needs NumPy, Rasterio and SciPy. The reference bake uses Blender 4.4.3.

```sh
python blender/shape_malibu.py /tmp/USGS_13_n35w119.tif /tmp/malibu.npz
blender -b --factory-startup --python-exit-code 1 -P blender/bake_malibu_ranges.py -- /tmp/malibu.npz /tmp/sky.npz
python blender/pack_malibu_ranges.py /tmp/malibu.npz /tmp/sky.npz public/models/scenery/santa-monica.bin
node --test src/world/open-world/santa-monica*.test.ts
```

Rebuild all three steps for changes to the geometry or the source tile. Rebuild lighting and repack when changing the sky, sun, diffuse response or UV layout. Keep the Blender sky settings in sync with `src/render/sky-panorama.ts` and the sun with `sim/world/town-weather.ts`. The packer checks the hash of the survey used to bake the illumination. The test checks the digest of the actual HDR.

## Geometry and lighting

The game is a fictional adaptation. The survey is centred at 34.022° N, 118.708° W and spans 2.2–16.4 km in logarithmic steps. The source bearings fan out to 230° around the game’s inland axis. The relief is exaggerated by 1.6×. The ends, apron and rear edge sink below sea level. Normals use differences on the 2561 × 481 height field, with spacing corrected for radius. The mesh and the Cycles surface share every other sample and the same triangle diagonals.

Cycles records diffuse skylight with the sun off and two separate indirect-only passes with the sky off at 128 samples and four bounces. The two low sun directions use the default afternoon light and its reflection across the north–south axis. A directional terrain horizon for each side approximates occlusion as the sun moves. The live solar colour and intensity drive the direct term and the corresponding bounce. The material uses the foreground hills’ grass and rock scans. Air in the view direction samples a coarse mip of the live photographic panorama.

The binary is a gzip stream. The first four inflated bytes give the little-endian JSON header size. Heights follow as signed zigzag residuals predicted in both axes, low byte plane first, at half-metre precision. Five single-byte planes follow at 1280 × 240, in order of positive-X horizon, negative-X horizon, positive-X bounce, negative-X bounce and skylight. Bounce is square-root encoded. The worker decodes these planes into shared geometry arrays and linear textures. Map samples align with cell centres. Only clip depth is compressed so the mountains fit the game’s existing camera range. Terrain culling uses the side planes of each actual view before drawing.
