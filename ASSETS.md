# Assets

Every file shipped in `public/` is open-source: CC0 1.0 (public domain), CC BY 4.0 with attribution, SIL Open Font License 1.1, or own work under the MIT license. Nothing in this repository is Splice or Mixamo.

Checked automatically by `test/assets.test.ts`.

## Coastline Character & Combat Assets

| File | Source | Edits | Licence |
|---|---|---|---|
| `public/models/character.glb` | [MakeHuman MPFB](https://github.com/makehumancommunity/mpfb2/tree/3dd4b202ab5c2f1ac47e391d89302e0258ca3803/src/mpfb/data) with [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html), [Quaternius Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) | Fitted MakeHuman adult mesh, skin, brows, eyes, short hair, male casual suit 01 and shoes 02 to the Quaternius skeleton. Added expression and face shape targets, packed textures and removed occluded skin. | CC0 1.0 |
| `public/models/civilians.glb` | [MakeHuman MPFB](https://github.com/makehumancommunity/mpfb2/tree/3dd4b202ab5c2f1ac47e391d89302e0258ca3803/src/mpfb/data) with [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html), [Quaternius Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html), Quaternius Universal Animation Library 2 Standard | Two adult body shapes, skin, eyes, brows, short hair, ponytail and braid, casual suits 06 and 01, shoes 02, facial targets and retargeted skin weights. Includes folded arms and nod clips. | CC0 1.0 |
| `public/models/motion.bin` | [Universal Animation Library 1](https://quaternius.itch.io/universal-animation-library) and [2](https://quaternius.itch.io/universal-animation-library-2) by Quaternius, via [KinemIQ](https://kinemiq.app/sources/), and [100STYLE](https://www.ianxmason.com/100style/) by Ian Mason, Sebastian Starke and Taku Komura | Retargeted, trimmed and registered skeletal performances, isolated root travel and contact features. Source files, ranges and SHA-256 in the embedded manifest. See ANIMATION.md. | Quaternius CC0 1.0, 100STYLE [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/character-ual2-anims.glb` | Quaternius Universal Animation Library 1 & 2 Standard (CC0) | 31 CC0 locomotion, driving, seating, slide, mantle, chest, consume, combat, dance, conversational, folded arms and recovery clips retargeted to Wanderer DEF-*. The checked-in GLB is the full action library. The optional build_character_anims.py study exports only six UAL2 actions and an optional mantle outside the repository. New directional motion comes from motion.bin | CC0 1.0 |
| `public/models/weapons.glb` | Built in Blender for GG No Re No QQ (generator script not included in this repository) | AR, SMG, Shotgun, Sniper with authored grip, support, sight, stock & muzzle sockets | Own work, MIT |
| `public/models/parachute.glb` | Built in Blender for GG No Re No QQ | Parachute canopy & pack | Own work, MIT |
| `public/models/chest.glb` | Built in Blender for GG No Re No QQ | Loot chest with animated lid | Own work, MIT |
| `public/models/supply_drop.glb` | Built in Blender for GG No Re No QQ | Supply drop crate | Own work, MIT |
| `public/models/items.glb` | Built in Blender for GG No Re No QQ | Consumable & pickup meshes | Own work, MIT |

## Malibu Open World, Vehicles, Surfaces, & Audio (from Rainline)

| File | Source | Edits | Licence |
|---|---|---|---|
| `src/styles/fonts/saira-latin.woff2` | [Saira](https://fonts.google.com/specimen/Saira), The Saira Project Authors | Google Fonts Latin variable subset, width 75–100% and weights 400–900 | SIL OFL 1.1 |
| `public/fonts/saira-ofl.txt` | [The Saira Project Authors](https://github.com/google/fonts/blob/main/ofl/saira/OFL.txt) | None | SIL OFL 1.1 |
| `src/styles/fonts/manrope-latin.woff2` | [Manrope](https://fonts.google.com/specimen/Manrope), The Manrope Project Authors | Google Fonts Latin variable subset, weights 400–800 | SIL OFL 1.1 |
| `public/fonts/manrope-ofl.txt` | [The Manrope Project Authors](https://github.com/google/fonts/blob/main/ofl/manrope/OFL.txt) | None | SIL OFL 1.1 |
| `public/textures/shop-displays.webp` | Original Malibu retail merchandise generated with OpenAI ImageGen for Coastline | 4×4 sRGB WebP display atlas | Own work, MIT |
| `public/textures/shop-rooms.webp` | Original Malibu store aisles generated with OpenAI ImageGen for Coastline | 4×4 sRGB WebP interior atlas | Own work, MIT |
| `public/fonts/barlow-ofl.txt` | [The Barlow Project Authors](https://github.com/google/fonts/blob/main/ofl/barlowcondensed/OFL.txt) | None | SIL OFL 1.1 |
| `public/models/scenery/abandoned-building.glb` | [Abadoned Building \| Lowpoly](https://sketchfab.com/3d-models/abadoned-building-lowpoly-3b2e12886d00454e8d93e9a4d9419194) by Frid.blend (Fridqeir) | Reduced mesh and compressed textures. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/scenery/brick-shop.glb` | [Brick Shop Building \| Lowpoly](https://sketchfab.com/3d-models/brick-shop-building-lowpoly-548d4a0e62b54efcab4483fb6d0c3611) by Frid.blend (Fridqeir) | Compressed textures and centred the storefront. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/scenery/register.glb` | [Low Poly Cash Register](https://sketchfab.com/3d-models/low-poly-cash-register-f3a551c2c9be419493830b60f01f617f) by Ellis Fossett | Reduced mesh and textures for the market counter. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/traffic/compact.glb` | [VAZ Lada Vesta GFL](https://sketchfab.com/3d-models/vaz-lada-vesta-gfl-a63acb2e5f2b409a924b4c8e88581214) by Nieve5677 | Removed badge and plate detailing, reduced mesh and combined finishes into vertex colours. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/scenery/cone.glb` | [Street Asset Pack](https://sketchfab.com/3d-models/street-asset-pack-f3eb47d02e2e4ab290e66752fa354b48) by vmatthew | Extracted the cone, reduced mesh and textures. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/scenery/hydrant.glb` | [Street Asset Pack](https://sketchfab.com/3d-models/street-asset-pack-f3eb47d02e2e4ab290e66752fa354b48) by vmatthew | Extracted the hydrant, reduced mesh and textures. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/scenery/refuse-bin.glb` | [Street Asset Pack](https://sketchfab.com/3d-models/street-asset-pack-f3eb47d02e2e4ab290e66752fa354b48) by vmatthew | Extracted the refuse bin, reduced mesh and textures. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/scenery/delivery-box.glb` | [Street Asset Pack](https://sketchfab.com/3d-models/street-asset-pack-f3eb47d02e2e4ab290e66752fa354b48) by vmatthew | Extracted the delivery box, reduced mesh and textures. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/scenery/hill-outcrop.glb` | [Namaqualand Boulder 03](https://polyhaven.com/a/namaqualand_boulder_03) by Jenelle van Heerden and Dario Barresi, Poly Haven | Decimated to 3000 triangles in Blender, with the scan's normals and Cycles ambient occlusion baked into 1K WebP colour | CC0 1.0 |
| `public/models/car.glb` | Generated by `blender/build_car.py` | | Own work, MIT |
| `public/models/car.features.json` | Generated by `blender/build_car.py` | | Own work, MIT |
| `public/models/malibu-small-tree.glb` | [Tree Small 02](https://polyhaven.com/a/tree_small_02) by Rico Cilliers, Poly Haven | Bark and branches reduced in Blender, Cycles-baked 512px atlas of connected leaf sprigs, two alpha-cut crown LODs below 900 triangles per tree | CC0 1.0 |
| `public/models/malibu-island-tree.glb` | [Island Tree 01](https://polyhaven.com/a/island_tree_01) by Rico Cilliers and Rob Tuytel, Poly Haven | As above | CC0 1.0 |
| `public/models/traffic/sedan.glb` | [Fairheaven LT '80](https://sketchfab.com/3d-models/e2678da920cc4be68dbc193727919ffb) by Daniel Zhabotinsky | Badges and plates removed, meshes joined and reduced, textures reduced, glass and paint recoloured in the game | CC BY 4.0 |
| `public/models/traffic/police.glb` | [Fairheaven LT '80 Cop Cruiser](https://sketchfab.com/3d-models/61766c1e6e1e4b2b803c174f33433a74) by Daniel Zhabotinsky | As above | CC BY 4.0 |
| `public/hdr/malibu_sky_1k.hdr` | [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest via Poly Haven | 1k daylight coastal sky dome & vehicle environment IBL | CC0 1.0 |
| `public/hdr/city_night_1k.hdr` | [Modern Buildings Night](https://polyhaven.com/a/modern_buildings_night), Poly Haven | 1k | CC0 1.0 |
| `public/textures/asphalt_diff.jpg` | [Asphalt 04](https://polyhaven.com/a/asphalt_04), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/asphalt_diff.ktx2` | [Asphalt 04](https://polyhaven.com/a/asphalt_04), Poly Haven | ETC1S q210 with lower-left origin and full mip chain | CC0 1.0 |
| `public/textures/asphalt_nor_gl.jpg` | [Asphalt 04](https://polyhaven.com/a/asphalt_04), Poly Haven | Re-encoded as JPEG quality 90 | CC0 1.0 |
| `public/textures/asphalt_nor_gl.ktx2` | [Asphalt 04](https://polyhaven.com/a/asphalt_04), Poly Haven | ETC1S q210 with lower-left origin and full mip chain | CC0 1.0 |
| `public/textures/asphalt_rough.jpg` | [Asphalt 04](https://polyhaven.com/a/asphalt_04), Sergej Majboroda and Jenelle van Heerden, Poly Haven | 1K packed displacement (R) and roughness (G/B), JPEG quality 90 with full chroma resolution | CC0 1.0 |
| `public/textures/asphalt_rough.ktx2` | [Asphalt 04](https://polyhaven.com/a/asphalt_04), Sergej Majboroda and Jenelle van Heerden, Poly Haven | ETC1S q210 with lower-left origin and full mip chain | CC0 1.0 |
| `public/textures/bark_diff.jpg` | [Pine Bark](https://polyhaven.com/a/pine_bark), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/bark_nor_gl.jpg` | [Pine Bark](https://polyhaven.com/a/pine_bark), Poly Haven | Re-encoded as JPEG quality 90 | CC0 1.0 |
| `public/textures/beach_sand_diff.jpg` | [Aerial Beach 01](https://polyhaven.com/a/aerial_beach_01) by Rob Tuytel, Poly Haven | 1K diffuse map | CC0 1.0 |
| `public/textures/beach_sand_nor_gl.jpg` | [Aerial Beach 01](https://polyhaven.com/a/aerial_beach_01) by Rob Tuytel, Poly Haven | 1K OpenGL normal map | CC0 1.0 |
| `public/textures/beach_sand_rough.jpg` | [Aerial Beach 01](https://polyhaven.com/a/aerial_beach_01) by Rob Tuytel, Poly Haven | 1K roughness map | CC0 1.0 |
| `public/textures/trampled_sand_diff.jpg` | [Aerial Sand](https://polyhaven.com/a/aerial_sand) by Rob Tuytel, Poly Haven | 1K diffuse map | CC0 1.0 |
| `public/textures/trampled_sand_nor_gl.jpg` | [Aerial Sand](https://polyhaven.com/a/aerial_sand) by Rob Tuytel, Poly Haven | 1K OpenGL normal map | CC0 1.0 |
| `public/textures/kelp-wrack.webp` | Procedural giant-kelp and eelgrass wrack clumps modelled and rendered top-down with Cycles in `blender/bake_kelp.py` (this project), which writes four 512×256 clump renders `kelp_{0..3}.png`; no script in this repository assembles the 2×2 atlas or converts it to WebP | 1024×512 RGBA atlas of four clumps with baked contact shadow | MIT |
| `public/textures/sidewalk_diff.jpg` | [Concrete Floor 03](https://polyhaven.com/a/concrete_floor_03), Matterfield and Rob Tuytel for Poly Haven | 1024 px sRGB albedo, neutral colour balance, resampled and JPEG compressed | CC0 1.0 |
| `public/textures/sidewalk_nor_gl.jpg` | [Concrete Floor 03](https://polyhaven.com/a/concrete_floor_03), Matterfield and Rob Tuytel for Poly Haven | 512 px OpenGL tangent normal, resampled and JPEG compressed | CC0 1.0 |
| `public/textures/sidewalk_rough.jpg` | [Concrete Floor 03](https://polyhaven.com/a/concrete_floor_03), Matterfield and Rob Tuytel for Poly Haven | 512 px linear roughness, resampled and JPEG compressed | CC0 1.0 |
| `public/textures/kerb_diff.jpg` | [Concrete Floor 01](https://polyhaven.com/a/concrete_floor_01), Rob Tuytel for Poly Haven | 512 px sRGB albedo, neutral colour balance, resampled and JPEG compressed | CC0 1.0 |
| `public/textures/kerb_nor_gl.jpg` | [Concrete Floor 01](https://polyhaven.com/a/concrete_floor_01), Rob Tuytel for Poly Haven | 512 px OpenGL tangent normal, resampled and JPEG compressed | CC0 1.0 |
| `public/textures/kerb_rough.jpg` | [Concrete Floor 01](https://polyhaven.com/a/concrete_floor_01), Rob Tuytel for Poly Haven | 512 px linear roughness, resampled and JPEG compressed | CC0 1.0 |
| `public/textures/concrete_diff.jpg` | [Dirty Concrete](https://polyhaven.com/a/dirty_concrete), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/concrete_diff.ktx2` | [Dirty Concrete](https://polyhaven.com/a/dirty_concrete), Poly Haven | ETC1S q210 with lower-left origin and full mip chain | CC0 1.0 |
| `public/textures/concrete_nor_gl.jpg` | [Dirty Concrete](https://polyhaven.com/a/dirty_concrete), Poly Haven | Re-encoded as JPEG quality 90 | CC0 1.0 |
| `public/textures/concrete_nor_gl.ktx2` | [Dirty Concrete](https://polyhaven.com/a/dirty_concrete), Poly Haven | ETC1S q210 with lower-left origin and full mip chain | CC0 1.0 |
| `public/textures/concrete_rough.jpg` | [Dirty Concrete](https://polyhaven.com/a/dirty_concrete), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/concrete_rough.ktx2` | [Dirty Concrete](https://polyhaven.com/a/dirty_concrete), Poly Haven | ETC1S q210 with lower-left origin and full mip chain | CC0 1.0 |
| `public/textures/stucco_diff.jpg` | [Plastered Wall 03](https://polyhaven.com/a/plastered_wall_03) by Rob Tuytel, Poly Haven | 1K JPEG quality 80 | CC0 1.0 |
| `public/textures/stucco_nor_gl.jpg` | [Plastered Wall 03](https://polyhaven.com/a/plastered_wall_03) by Rob Tuytel, Poly Haven | 1K OpenGL normal, JPEG quality 80 | CC0 1.0 |
| `public/textures/stucco_rough.jpg` | [Plastered Wall 03](https://polyhaven.com/a/plastered_wall_03) by Rob Tuytel, Poly Haven | 1K roughness, JPEG quality 72 | CC0 1.0 |
| `public/textures/brick_diff.jpg` | [Red Brick](https://polyhaven.com/a/red_brick) by Rob Tuytel, Poly Haven | 1K JPEG quality 80 | CC0 1.0 |
| `public/textures/brick_nor_gl.jpg` | [Red Brick](https://polyhaven.com/a/red_brick) by Rob Tuytel, Poly Haven | 1K OpenGL normal, JPEG quality 80 | CC0 1.0 |
| `public/textures/brick_rough.jpg` | [Red Brick](https://polyhaven.com/a/red_brick) by Rob Tuytel, Poly Haven | 1K roughness, JPEG quality 72 | CC0 1.0 |
| `public/textures/facade_diff.jpg` | [Rectangular Facade Tiles 02](https://polyhaven.com/a/rectangular_facade_tiles_02) by Charlotte Baglioni, Poly Haven | 1K JPEG quality 80 | CC0 1.0 |
| `public/textures/facade_nor_gl.jpg` | [Rectangular Facade Tiles 02](https://polyhaven.com/a/rectangular_facade_tiles_02) by Charlotte Baglioni, Poly Haven | 1K OpenGL normal, JPEG quality 80 | CC0 1.0 |
| `public/textures/facade_rough.jpg` | [Rectangular Facade Tiles 02](https://polyhaven.com/a/rectangular_facade_tiles_02) by Charlotte Baglioni, Poly Haven | 1K roughness, JPEG quality 72 | CC0 1.0 |
| `public/textures/fir-bough.webp` | [Fir Tree 01](https://polyhaven.com/a/fir_tree_01) by Rico Cilliers and Rob Tuytel, Poly Haven | Cropped bough color and alpha merged into one WebP | CC0 1.0 |
| `public/textures/fir-tip.webp` | [Fir Tree 01](https://polyhaven.com/a/fir_tree_01) by Rico Cilliers and Rob Tuytel, Poly Haven | Cropped branch tip color and alpha merged into one WebP | CC0 1.0 |
| `public/textures/grass_diff.jpg` | [Leafy Grass](https://polyhaven.com/a/leafy_grass), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/grass_nor_gl.jpg` | [Leafy Grass](https://polyhaven.com/a/leafy_grass), Poly Haven | Re-encoded as JPEG quality 90 | CC0 1.0 |
| `public/textures/gravel_diff.jpg` | [Tarred Gravel](https://polyhaven.com/a/tarred_gravel), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/gravel_nor_gl.jpg` | [Tarred Gravel](https://polyhaven.com/a/tarred_gravel), Poly Haven | Re-encoded as JPEG quality 90 | CC0 1.0 |
| `public/textures/gravel_rough.jpg` | [Tarred Gravel](https://polyhaven.com/a/tarred_gravel), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/guardrail_diff.jpg` | [Metal Plate 02](https://polyhaven.com/a/metal_plate_02), Poly Haven | 1k color map | CC0 1.0 |
| `public/textures/hill_grass_diff.jpg` | [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) by Rob Tuytel, Poly Haven | 2K JPEG quality 85, Malibu hillsides | CC0 1.0 |
| `public/textures/hill_grass_nor_gl.jpg` | [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) by Rob Tuytel, Poly Haven | 2K OpenGL normal, JPEG quality 85 | CC0 1.0 |
| `public/textures/hill_grass_rough.jpg` | [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) by Rob Tuytel, Poly Haven | 2K roughness, JPEG quality 85 | CC0 1.0 |
| `public/textures/hill_rock_diff.jpg` | [Aerial Rocks 02](https://polyhaven.com/a/aerial_rocks_02) by Rob Tuytel, Poly Haven | 2K JPEG quality 85, steep hillside rock | CC0 1.0 |
| `public/textures/hill_rock_nor_gl.jpg` | [Aerial Rocks 02](https://polyhaven.com/a/aerial_rocks_02) by Rob Tuytel, Poly Haven | 2K OpenGL normal, JPEG quality 85 | CC0 1.0 |
| `public/textures/road_shoulder_diff.jpg` | [Coast Sand 01](https://polyhaven.com/a/coast_sand_01) by Rob Tuytel, Poly Haven | 2K diffuse map | CC0 1.0 |
| `public/textures/road_shoulder_nor_gl.jpg` | [Coast Sand 01](https://polyhaven.com/a/coast_sand_01) by Rob Tuytel, Poly Haven | 1K OpenGL normal map | CC0 1.0 |
| `public/textures/road_shoulder_rough.jpg` | [Coast Sand 01](https://polyhaven.com/a/coast_sand_01) by Rob Tuytel, Poly Haven | 1K roughness map | CC0 1.0 |
| `public/models/scenery/fallen-log.glb` | [Dead Tree Trunk](https://polyhaven.com/a/dead_tree_trunk) by Rob Tuytel, Poly Haven | `blender/bake_scan.py`: decimated to 2600 triangles, Cycles-baked normals from the scan and ambient occlusion into 1K WebP colour | CC0 1.0 |
| `public/models/scenery/delineator.glb` | Flexible roadside delineator post modelled in `blender/bake_delineator.py` (this project) | 1.22 m channel-profile post; weathered plastic, base dirt splash and reflector sheeting Cycles-baked with ambient occlusion into a 64×512 WebP colour map | MIT |
| `public/models/scenery/fallen-log-shadow.png` | Baked from [Dead Tree Trunk](https://polyhaven.com/a/dead_tree_trunk), Poly Haven | `blender/bake_scan.py`: Cycles ambient-occlusion ground shadow, 256 px alpha | CC0 1.0 |
| `public/textures/latigo-coffee-ao.png` | Rainline's original Latigo Coffee frontage and patio geometry | `blender/bake_latigo_coffee.py`: 512 px whole-scene Cycles AO atlas. The awning darkens the recessed wall, and the façade and furniture add patio contacts. The sun casts the canopy shadow onto the patio in-game. | MIT |
| `public/models/scenery/malibu-building-sun.atlas` | Coastline’s Malibu buildings and fixed afternoon sun. Imported street shops: [Abadoned Building \| Lowpoly](https://sketchfab.com/3d-models/abadoned-building-lowpoly-3b2e12886d00454e8d93e9a4d9419194) by Frid.blend (Fridqeir) and [Brick Shop Building \| Lowpoly](https://sketchfab.com/3d-models/brick-shop-building-lowpoly-548d4a0e62b54efcab4483fb6d0c3611) by Frid.blend (Fridqeir) | `tools/export-building-sun.ts` exports the building meshes from Coastline, including the imported street shops. `blender/bake_building_sun.py` traces the fixed sun through those meshes in Blender Cycles and packs the results for the walls, roofs, and pavement. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), attribution to Frid.blend (Fridqeir) for the imported street shops |
| `public/models/scenery/malibu-building-sun-2.atlas` | Coastline’s fixed afternoon sun bake, derived from the same inputs as the row above | Second part of the same Blender Cycles shadow atlas, generated and loaded with the first part. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), attribution to Frid.blend (Fridqeir) for the imported street shops |
| `public/models/scenery/malibu-tower-light.png` | Coastline’s Malibu tower layout and architecture from Rainline | `blender/bake_town_tower_light.py`: Cycles façade lightmap baked at Coastline’s fixed afternoon sun angle. The PNG encodes linear luminance clamped to 0–1 in 63 steps of 4 bytes, so 1.0 is stored as byte 252 and the ceiling is 252/255, not 255. Regenerate with `blender -b --python blender/bake_town_tower_light.py`. | CC0 1.0 |
| `public/textures/guardrail_nor_gl.jpg` | [Metal Plate 02](https://polyhaven.com/a/metal_plate_02), Poly Haven | 1k OpenGL normal map | CC0 1.0 |
| `public/textures/guardrail_rough.jpg` | [Metal Plate 02](https://polyhaven.com/a/metal_plate_02), Poly Haven | 1k roughness map | CC0 1.0 |
| `public/textures/rock_diff.jpg` | [Rock Face](https://polyhaven.com/a/rock_face), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/rock_nor_gl.jpg` | [Rock Face](https://polyhaven.com/a/rock_face), Poly Haven | Re-encoded as JPEG quality 90 | CC0 1.0 |
| `public/textures/rock_rough.jpg` | [Rock Face](https://polyhaven.com/a/rock_face), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/tiles_diff.jpg` | [Long White Tiles](https://polyhaven.com/a/long_white_tiles), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/textures/tiles_nor_gl.jpg` | [Long White Tiles](https://polyhaven.com/a/long_white_tiles), Poly Haven | Re-encoded as JPEG quality 90 | CC0 1.0 |
| `public/textures/tiles_rough.jpg` | [Long White Tiles](https://polyhaven.com/a/long_white_tiles), Poly Haven | Re-encoded as JPEG quality 85 | CC0 1.0 |
| `public/audio/fallback/engine.ogg` | [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | | CC0 1.0 |
| `public/audio/fallback/skid.ogg` | [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | | CC0 1.0 |
| `public/audio/fallback/impact.ogg` | [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | | CC0 1.0 |
| `public/audio/engine-loop.ogg` | `audio/fallback/engine.ogg` from [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | 0.25 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/engine-idle-loop.ogg` | `audio/fallback/engine.ogg` from [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | resampled 0.62x, 0.25 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/engine-low-loop.ogg` | `audio/fallback/engine.ogg` from [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | resampled 0.8x, 0.25 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/engine-mid-loop.ogg` | `audio/fallback/engine.ogg` from [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | 0.25 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/engine-high-loop.ogg` | `audio/fallback/engine.ogg` from [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | resampled 1.3x, 0.25 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/skid-loop.ogg` | `audio/fallback/skid.ogg` from [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | 0.2 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/skid-loop-2.ogg` | `audio/fallback/skid.ogg` from [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | resampled 0.88x, 0.2 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/rain-loop.ogg` | `amb_rain_loop_1.ogg` from [Amb Rain Loop 1](https://opengameart.org/content/amb-rain-loop-1) by kresiek-the-furry | 10 s to 18 s, 1 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/rain-heavy-loop.ogg` | `amb_rain2.ogg` from [Amb Rain Loop 2](https://opengameart.org/content/amb-rain-loop-2) by kresiek-the-furry | 60 s to 68 s, 1 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/wind-loop.ogg` | `wind woosh loop.ogg` from [Wind Whoosh Loop](https://opengameart.org/content/wind-whoosh-loop) by sketchman3 | 0 s to 5.9 s, 0.8 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/road-wet-loop.ogg` | `loop_rain.ogg` from [40 CC0 water / splash / slime SFX](https://opengameart.org/content/40-cc0-water-splash-slime-sfx) by rubberduck | 0 s to 6.8 s, high-pass 300 Hz, 0.8 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/gravel-loop.ogg` | `rolling.ogg` from [30 CC0 SFX loops](https://opengameart.org/content/30-cc0-sfx-loops) by rubberduck | 0.2 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/scrape-loop.ogg` | `scrape-1.ogg` from [Scrapes](https://opengameart.org/content/scrapes) by antumdeluge | 0.25 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/nitro-loop.ogg` | `noise_02.ogg` from [30 CC0 SFX loops](https://opengameart.org/content/30-cc0-sfx-loops) by rubberduck | 0.6 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/impact.ogg` | `audio/fallback/impact.ogg` from [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | level matched | CC0 1.0 |
| `public/audio/impact-heavy.ogg` | `bfh1_metal_hit_01.ogg` from [75 CC0 breaking / falling / hit sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/impact-light.ogg` | `metal_hit_02.ogg` from [100 CC0 metal and wood SFX](https://opengameart.org/content/100-cc0-metal-and-wood-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/boost.ogg` | `phaserUp3.mp3` from [63 Digital sound effects](https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc) by Kenney | resampled 0.7x, level matched | CC0 1.0 |
| `public/audio/boost-end.ogg` | `phaserDown2.mp3` from [63 Digital sound effects](https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc) by Kenney | resampled 0.7x, level matched | CC0 1.0 |
| `public/audio/engine-start.ogg` | `generic_car_startengine.wav` from [Car Engine Start 01](https://opengameart.org/content/car-engine-start-01) by looneybits | level matched | CC0 1.0 |
| `public/audio/gear-shift.ogg` | `sfx100v2_switch_01.ogg` from [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) by rubberduck | level matched | CC0 1.0 |
| `public/audio/turbo-blowoff.ogg` | `sfx100v2_air_01.ogg` from [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) by rubberduck | 0 s to 1.3 s, level matched | CC0 1.0 |
| `public/audio/backfire-1.ogg` | `explosion.ogg` from [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx) by rubberduck | 0 s to 0.6 s, low-pass 2500 Hz, level matched | CC0 1.0 |
| `public/audio/backfire-2.ogg` | `explosion.ogg` from [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx) by rubberduck | 0 s to 0.5 s, resampled 1.15x, low-pass 2500 Hz, level matched | CC0 1.0 |
| `public/audio/tyre-chirp.ogg` | `audio/fallback/skid.ogg` from [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) by Kenney | 0 s to 0.35 s, resampled 1.2x, level matched | CC0 1.0 |
| `public/audio/splash.ogg` | `splash_03.ogg` from [40 CC0 water / splash / slime SFX](https://opengameart.org/content/40-cc0-water-splash-slime-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/thunder-1.ogg` | `sfx100v2_thunder_01.ogg` from [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) by rubberduck | level matched | CC0 1.0 |
| `public/audio/thunder-2.ogg` | `sfx100v2_thunder_01.ogg` from [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) by rubberduck | resampled 0.8x, level matched | CC0 1.0 |
| `public/audio/ui-hover.ogg` | `select_001.ogg` from [Interface Sounds](https://opengameart.org/content/interface-sounds) by Kenney | level matched | CC0 1.0 |
| `public/audio/ui-click.ogg` | `click_001.ogg` from [Interface Sounds](https://opengameart.org/content/interface-sounds) by Kenney | level matched | CC0 1.0 |
| `public/audio/ui-start.ogg` | `confirmation_002.ogg` from [Interface Sounds](https://opengameart.org/content/interface-sounds) by Kenney | level matched | CC0 1.0 |
| `public/audio/countdown-beep.ogg` | `synth_beep_01.ogg` from [50 CC0 retro / synth SFX](https://opengameart.org/content/50-cc0-retro-synth-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/countdown-go.ogg` | `synth_beep_02.ogg` from [50 CC0 retro / synth SFX](https://opengameart.org/content/50-cc0-retro-synth-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/lap-complete.ogg` | `confirmation_004.ogg` from [Interface Sounds](https://opengameart.org/content/interface-sounds) by Kenney | level matched | CC0 1.0 |
| `public/audio/best-lap.ogg` | `power_up_03.ogg` from [50 CC0 retro / synth SFX](https://opengameart.org/content/50-cc0-retro-synth-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/score-bank.ogg` | `retro_coin_01.ogg` from [50 CC0 retro / synth SFX](https://opengameart.org/content/50-cc0-retro-synth-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/combo-up.ogg` | `powerUp2.mp3` from [63 Digital sound effects](https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc) by Kenney | level matched | CC0 1.0 |
| `public/audio/drift-fail.ogg` | `error_004.ogg` from [Interface Sounds](https://opengameart.org/content/interface-sounds) by Kenney | level matched | CC0 1.0 |
| `public/audio/horn.ogg` | `Car_Horn.ogg` from [Car Sound Effects Pack (Low Quality)](https://opengameart.org/content/car-sound-effects-pack-low-quality) by ggbotnet | level matched | CC0 1.0 |
| `public/audio/meme-kick-1.ogg` | `hit_01.ogg` from [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-kick-2.ogg` | `hit_02.ogg` from [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-kick-3.ogg` | `hit_03.ogg` from [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-kick-4.ogg` | `hit_04.ogg` from [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-kick-5.ogg` | `sfx100v2_hit_01.ogg` from [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-kick-6.ogg` | `sfx100v2_hit_02.ogg` from [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-kick-7.ogg` | `sfx100v2_hit_03.ogg` from [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-kick-8.ogg` | `bfh1_hit_05.ogg` from [75 CC0 breaking / falling / hit sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-whoosh.ogg` | `swish-1.wav` from [Swishes Sound Pack](https://opengameart.org/content/swishes-sound-pack) by artisticdude | level matched | CC0 1.0 |
| `public/audio/meme-whoosh-2.ogg` | `swish-7.wav` from [Swishes Sound Pack](https://opengameart.org/content/swishes-sound-pack) by artisticdude | level matched | CC0 1.0 |
| `public/audio/meme-whoosh-3.ogg` | `whoosh.wav` from [18 Random Video Game Sound Effects](https://opengameart.org/content/18-random-video-game-sound-effects) by Bart Kelsey | level matched | CC0 1.0 |
| `public/audio/meme-slide-whistle.ogg` | `highUp.mp3` from [63 Digital sound effects](https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-slide-whistle-2.ogg` | `highDown.mp3` from [63 Digital sound effects](https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-slide-whistle-3.ogg` | `phaserUp1.mp3` from [63 Digital sound effects](https://opengameart.org/content/63-digital-sound-effects-lasers-phasers-space-etc) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-airhorn.ogg` | `Car_Horn.ogg` from [Car Sound Effects Pack (Low Quality)](https://opengameart.org/content/car-sound-effects-pack-low-quality) by ggbotnet | resampled 1.5x, level matched | CC0 1.0 |
| `public/audio/meme-airhorn-2.ogg` | `Car_Horn.ogg` from [Car Sound Effects Pack (Low Quality)](https://opengameart.org/content/car-sound-effects-pack-low-quality) by ggbotnet | resampled 1.8x, level matched | CC0 1.0 |
| `public/audio/meme-vocal-1.ogg` | `combo.ogg` from [Voiceover Pack: Fighter](https://opengameart.org/content/voiceover-pack-fighter-40-taunts) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-vocal-2.ogg` | `multi_kill.ogg` from [Voiceover Pack: Fighter](https://opengameart.org/content/voiceover-pack-fighter-40-taunts) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-vocal-3.ogg` | `flawless_victory.ogg` from [Voiceover Pack: Fighter](https://opengameart.org/content/voiceover-pack-fighter-40-taunts) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-vocal-4.ogg` | `combo_breaker.ogg` from [Voiceover Pack: Fighter](https://opengameart.org/content/voiceover-pack-fighter-40-taunts) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-vocal-5.ogg` | `winner.ogg` from [Voiceover Pack: Fighter](https://opengameart.org/content/voiceover-pack-fighter-40-taunts) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-vocal-6.ogg` | `fight.ogg` from [Voiceover Pack: Fighter](https://opengameart.org/content/voiceover-pack-fighter-40-taunts) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-vocal-7.ogg` | `congratulations.ogg` from [Voiceover Pack](https://opengameart.org/content/voiceover-pack-40-lines) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-vocal-8.ogg` | `new_highscore.ogg` from [Voiceover Pack](https://opengameart.org/content/voiceover-pack-40-lines) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-vocal-9.ogg` | `war_go_go_go.ogg` from [Voiceover Pack](https://opengameart.org/content/voiceover-pack-40-lines) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-bus-horn.ogg` | `Car_Horn.ogg` from [Car Sound Effects Pack (Low Quality)](https://opengameart.org/content/car-sound-effects-pack-low-quality) by ggbotnet | resampled 0.7x, level matched | CC0 1.0 |
| `public/audio/meme-horn-2.ogg` | `bicycle-horn-1.wav` from [Bicycle Horn](https://opengameart.org/content/bicycle-horn) by antumdeluge | level matched | CC0 1.0 |
| `public/audio/meme-horn-3.ogg` | `Car_Horn.ogg` from [Car Sound Effects Pack (Low Quality)](https://opengameart.org/content/car-sound-effects-pack-low-quality) by ggbotnet | resampled 1.2x, level matched | CC0 1.0 |
| `public/audio/meme-horn-4.ogg` | `squeak.wav` from [18 Random Video Game Sound Effects](https://opengameart.org/content/18-random-video-game-sound-effects) by Bart Kelsey | level matched | CC0 1.0 |
| `public/audio/meme-ouch.ogg` | `ogre2.wav` from [RPG Sound Pack](https://opengameart.org/content/rpg-sound-pack) by artisticdude | level matched | CC0 1.0 |
| `public/audio/meme-ouch-2.ogg` | `giant3.wav` from [RPG Sound Pack](https://opengameart.org/content/rpg-sound-pack) by artisticdude | level matched | CC0 1.0 |
| `public/audio/meme-ouch-3.ogg` | `ogre4.wav` from [RPG Sound Pack](https://opengameart.org/content/rpg-sound-pack) by artisticdude | level matched | CC0 1.0 |
| `public/audio/meme-crash.ogg` | `qubodup-crash.ogg` from [Crash Collision](https://opengameart.org/content/crash-collision) by qubodup | level matched | CC0 1.0 |
| `public/audio/meme-crash-2.ogg` | `bfh1_glass_breaking_02.ogg` from [75 CC0 breaking / falling / hit sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-crash-3.ogg` | `bfh1_metal_falling_01.ogg` from [75 CC0 breaking / falling / hit sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) by rubberduck | level matched | CC0 1.0 |
| `public/audio/meme-fanfare.ogg` | `fanfare_3.ogg` from [Classic Fanfare Lick](https://opengameart.org/content/classic-fanfare-lick) by fvcalderan | level matched | CC0 1.0 |
| `public/audio/meme-fanfare-2.ogg` | `life.ogg` from [8bit Fanfare Jingle (The Lick)](https://opengameart.org/content/8bit-fanfare-jingle-the-lick) by haley-halcyon | level matched | CC0 1.0 |
| `public/audio/meme-record-scratch.ogg` | `scratch_001.ogg` from [Interface Sounds](https://opengameart.org/content/interface-sounds) by Kenney | level matched | CC0 1.0 |
| `public/audio/meme-boing-1.ogg` | `boing.wav` from [18 Random Video Game Sound Effects](https://opengameart.org/content/18-random-video-game-sound-effects) by Bart Kelsey | level matched | CC0 1.0 |
| `public/audio/meme-boing-2.ogg` | `bung_01.mp3` from [Boings](https://opengameart.org/content/boings) by ezduzziteh | level matched | CC0 1.0 |
| `public/audio/coastal-gulls.ogg` | [Seagull by AlienXXX, Freesound](https://freesound.org/people/AlienXXX/sounds/798340/) | Selected calls, filtered, mono Ogg Vorbis | CC0 1.0 |
| `public/audio/lobby-music.ogg` | `Juhani Junkala [Retro Game Music Pack] Title Screen.wav` from [5 Chiptunes (Action)](https://opengameart.org/content/5-chiptunes-action) by Juhani Junkala (SubspaceAudio) | 1 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/race-music-1.ogg` | `Juhani Junkala [Retro Game Music Pack] Level 1.wav` from [5 Chiptunes (Action)](https://opengameart.org/content/5-chiptunes-action) by Juhani Junkala (SubspaceAudio) | 1.5 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/race-music-2.ogg` | `Juhani Junkala [Retro Game Music Pack] Level 2.wav` from [5 Chiptunes (Action)](https://opengameart.org/content/5-chiptunes-action) by Juhani Junkala (SubspaceAudio) | 1.5 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/music-loop.ogg` | `Juhani Junkala [Retro Game Music Pack] Level 3.wav` from [5 Chiptunes (Action)](https://opengameart.org/content/5-chiptunes-action) by Juhani Junkala (SubspaceAudio) | 1.5 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/meme-music-loop.ogg` | `main1_not_looped.flac` from [Skateboard Car Chase](https://opengameart.org/content/skateboard-car-chase) by bertsz | 1.5 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/meme-music-loop-2.ogg` | `Juhani Junkala [Retro Game Music Pack] Ending.wav` from [5 Chiptunes (Action)](https://opengameart.org/content/5-chiptunes-action) by Juhani Junkala (SubspaceAudio) | 1.5 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/meme-music-loop-3.ogg` | `shop_not_looped.flac` from [Skateboard Car Chase](https://opengameart.org/content/skateboard-car-chase) by bertsz | 1.5 s crossfade loop, level matched | CC0 1.0 |
| `public/audio/radio/labubu.ogg` | Original track `labubu-master.wav` | loudness normalised, encoded to Ogg Vorbis 148 kbps | Own work, MIT |
| `public/audio/turbo-blowoff-1.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/turbo-blowoff-2.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/turbo-blowoff-3.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/turbo-blowoff-4.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/backfire-3.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/backfire-4.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/gear-shift-1.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/gear-shift-2.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/gear-shift-3.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/radio-static-1.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/radio-static-2.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/passby-1.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/passby-2.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/passby-3.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/police-siren-loop.ogg` | Generated for Rainline with ElevenLabs Sound Effects | looped, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/police-radio-1.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/police-radio-2.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/wanted-up.ogg` | Generated for Rainline with ElevenLabs Sound Effects | trimmed, loudness normalised to Ogg Vorbis | Own work, MIT |
| `public/audio/npc/surfer-greet-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/surfer-greet-2.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/surfer-horn-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/surfer-panic-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/valley-greet-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/valley-greet-2.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/valley-horn-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/valley-panic-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/casual-greet-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/casual-greet-2.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/casual-horn-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/casual-panic-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/warm-greet-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/warm-greet-2.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/warm-horn-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/warm-panic-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/elder-m-greet-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/elder-m-greet-2.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/elder-m-horn-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/elder-m-panic-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/elder-f-greet-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/elder-f-greet-2.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/elder-f-horn-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/elder-f-panic-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/kid-m-greet-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/kid-m-greet-2.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/kid-m-horn-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/kid-m-panic-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/kid-f-greet-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/kid-f-greet-2.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/kid-f-horn-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/kid-f-panic-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/harbor-greet-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/harbor-greet-2.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/harbor-horn-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/harbor-panic-1.ogg` | Generated for Coastline with ElevenLabs Text-to-Speech | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/dog-greet-1.ogg` | Generated for Coastline with ElevenLabs Sound Effects | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/dog-greet-2.ogg` | Generated for Coastline with ElevenLabs Sound Effects | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/audio/npc/dog-alert-1.ogg` | Generated for Coastline with ElevenLabs Sound Effects | trimmed, loudness normalised, mono Ogg Vorbis | Own work, MIT |
| `public/og.jpg` | Screenshot of the game | None | Own work, MIT |
| `public/favicon.svg`, `public/apple-touch-icon.png`, `public/icon-256.png`, `public/icon-512.png` | Drawn for this project | None | Own work, MIT |
| `public/models/scenery/trash-barrel.glb` | Dented, rust-worn 55-gallon beach trash drum with a liner bag folded over the rim, modelled and baked (diffuse × AO) with Cycles in `blender/bake_trash_barrel.py` (this project) | glTF, 1024² baked atlas | CC0 1.0 |
| `public/models/scenery/trash-barrel-shadow.png` | Overcast contact shadow of the trash barrel rendered with a Cycles shadow catcher in `blender/bake_trash_barrel.py` (this project) | 128×128 RGBA decal | CC0 1.0 |
| `public/textures/red-curb.webp` | Sun-faded California red curb paint with chipped arrises, tyre scuffs and gutter grime, rendered to PNG by `blender/bake_red_curb.py` (this project); the shipped WebP is a conversion of that PNG | 256×1024 tileable RGBA | CC0 1.0 |
| `public/models/scenery/beach-signs.glb` | Two galvanised sign posts carrying generic beach rule plates (tsunami hazard zone, no dogs, rip current danger, no glass). The faces are set in Blender's bundled font, then sun-faded, scratched, stained and stickered in numpy, and baked (diffuse × AO, sRGB) with Cycles in `blender/bake_beach_signs.py` (this project) | glTF, 2048² baked atlas | CC0 1.0 |
| `public/models/scenery/beach-sign-shadow.png` | Overcast contact shadows of the two sign posts rendered with a Cycles shadow catcher in `blender/bake_beach_signs.py` (this project) | 320×160 RGBA atlas of two 3.2 m decals | CC0 1.0 |
| `public/models/malibu-palm.glb` | Malibu California Fan Palm (`Washingtonia robusta`) with curved fibrous trunk, dried frond skirt, and arching 3D palmate crown modelled in `blender/build_palm_tree.py` (this project) | glTF binary with vertex colours | Own work, MIT |
| `public/models/malibu-shrubs.glb` | Southern California coastal landscaping cluster (Century Agave rosettes, coastal sage mounds, and Malibu bougainvillea blooms) modelled in `blender/build_coastal_shrubs.py` (this project) | glTF binary with vertex colours | Own work, MIT |
| `public/models/malibu-planters.glb` | Ribbed terracotta coastal planter urn with sculpted Mediterranean olive foliage modelled in `blender/build_coastal_props.py` (this project) | glTF binary with vertex colours | Own work, MIT |
| `public/models/malibu-surf-rack.glb` | Weathered cedar A-frame surfboard rack holding three sculpted retro Malibu surfboards with solid fins modelled in `blender/build_malibu_surf_props.py` (this project) | glTF binary with vertex colours | Own work, MIT |
| `public/models/malibu-lifeguard-stand.glb` | Southern California blue-and-white timber beach lifeguard tower on braced stilts with look-out deck, railings, pitched roof, side steps, rescue buoy, and tinted cabin glazing modelled in `blender/build_malibu_beach_props.py` (this project) | glTF binary with vertex colours | Own work, MIT |
| `public/models/vehicles/supercar.glb` | [Ferrari 458 Italia](https://github.com/mrdoob/three.js/blob/dev/examples/models/gltf/ferrari.glb) by vicent091036 (via Three.js `examples/models/gltf/ferrari.glb`) | Badges scrubbed; standardised `Body`, `WheelFL`/`FR`/`RL`/`RR` + `_Spin`, `ExhaustL`/`R` hierarchy and `Paint`/`Glass`/`Rim`/`Headlight`/`Taillight`/`BrakeLens`/`ReverseLight` materials | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/vehicles/gt.glb` | [FREE 1975 Porsche 911 (930) Turbo](https://sketchfab.com/3d-models/free-1975-porsche-911-930-turbo-8568d9d14a994b9cae59499f0dbed21e) by Lionsharp Studios | Stickers, plates, and shadow plane removed; standardised `Body`, `WheelFL`/`FR`/`RL`/`RR` + `_Spin`, `ExhaustL`/`R` hierarchy and `Paint`/`Glass`/`Rim`/`Headlight`/`Taillight` materials | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/models/vehicles/suv.glb` | [2013 Jeep Grand Cherokee SRT8](https://sketchfab.com/3d-models/2013-jeep-grand-cherokee-srt8-74686a75e26146a19337724a7e1d458a) by Galaxy Car Showroom | Badging scrubbed; 3D 5-twin-spoke rims and brake calipers; standardised `Body`, `WheelFL`/`FR`/`RL`/`RR` + `_Spin`, `ExhaustL`/`R` hierarchy and `Paint`/`Glass`/`Rim`/`Headlight`/`Taillight`/`BrakeLens`/`ReverseLight` materials | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

Rebuild the Malibu trees with the Poly Haven 1K Blender files and their included texture folders. Rename each Blender file to `source.blend` in its own download directory, then run `blender -b --disable-autoexec source.blend --python blender/build_town_tree.py -- tree_small_02 public/models/malibu-small-tree.glb`. Use `island_tree_01` as the asset name and `public/models/malibu-island-tree.glb` as the destination for the second tree. Cycles bakes the leaf clusters onto the alpha atlas. The moving sun, storm light, and game shadows render in WebGL.
