# Rebuilding Malibu’s street lighting

The street probes describe diffuse light for moving vehicles, characters and static surfaces in the main and reflected views. Coastline keeps direct shadows, the reflection maps, emissive signs and their live neon bounce separate.

## Capture

Use Node 22.18 or later with the project dependencies and Blender 4.4.3 with Cycles. From the project root on a build machine, run

```sh
node tools/export-street-probes.ts /tmp/malibu-street.json
blender -b --factory-startup --python-exit-code 1 -P blender/bake_street_probes.py -- /tmp/malibu-street.json /tmp/malibu-street.npz
blender -b --factory-startup --python-exit-code 1 -P blender/pack_street_probes.py -- /tmp/malibu-street.npz public/models/scenery/malibu-street.bin
node --test tools/export-street-probes.test.ts src/render/street-probe*.test.ts
```

Keep the linear NPZ outside the public build. It holds the reduced coefficients and capture mask so packing changes can be tested independently. Rebuild after changes to exported geometry, linear diffuse colors, sun direction or the 4K panorama. The header records the scene and sky hashes.

The exporter reconstructs static masses from the simulation, including open doors, wall sections, covered bays, bridge decks, terrain, paving and tree crowns. It approximates material reflectance and omits moving props, small trim and animation. It uses the same world coordinates as the building shadow atlas, before camera-relative relief.

Each point has six white diffuse receivers facing ±X, ±Y and ±Z. Three.js (x, y, z) maps to Blender (x, −z, y). Cycles integrates 128 samples per face with four diffuse bounces and no filtering between faces. The first pass captures the diffuse sky and its bounce. The second turns the sky off and captures only indirect light from the fixed afternoon sun. The sky uses the same angular projection and highlight compression as the game’s 4096 × 2048 Kloofendal panorama. The game applies weather and dusk colors at runtime. For each surface normal, the shader compares the local sky lobe to a reference drawn from the 85th through 98th percentiles of upward skylight at 1.72 m. The open component follows the cached panorama’s environment rotation as the clock advances. The contribution from nearby occluders stays in world space. The ratio attenuates the live environment and hemisphere fill. Only the indirect sun pass supplies additional radiance.

The capture covers x = −1496 to 1520 m and z = −776 to 920 m. Samples sit 0.38, 1.72, 4.2 and 8.4 m above the terrain. The grid uses 2 m spacing on asphalt and near buildings and trees, and 8 m in open areas. Points inside solid geometry are masked. Interpolation can soften transitions near narrow walls and awnings.

## Data and shading

For each source, the three luminance differences between opposing faces form a vector pointing toward the dominant incoming light. Its length represents strength. The projection of the color differences along that direction gives the directional tint. The mean of the darker hemispheres provides the ambient term. A single lobe approximates competing sources.

The gzip stream starts with a little-endian 32-bit JSON length, UTF-8 header, occupancy bits and terrain height. Coefficients follow in height order with skylight then bounced sunlight. Each source has seven delta-coded byte planes. The color planes store red and blue relative to green. A worker reconstructs open cells and expands the data into one 16-layer RGBA8 array. The shader filters across the street and between heights, weighting contributors by occupancy. It fades back to the existing street estimate above the volume, beyond the playable boundary and when the file fails to load.

For visual checks, drive north on the opening street from the crosswalk at x = −2.7, z = 212 to the building shade at z = 190. Compare the paint, the pavement and the shaded side of pedestrians at fixed exposure. Check the same route in rain and at night. Delay the street binary in a development preview to check that gameplay can start with the existing estimate and the probes fade in when ready.

The receiver construction and six-direction reduction adapt the [Three.js game rendering kit](https://github.com/marginsystems/threejs-game-rendering) and [Cockroach Simulator](https://github.com/marginsystems/cockroach-simulator/tree/8e3472005c632bac401656b8a90c8bb965f23ef5), MIT © 2026 Margin Systems. See [asset credits](../ASSETS.md) for the sky.
