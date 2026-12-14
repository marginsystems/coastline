# Coastline character animation standard

This applies to local players, remote players, civilians, emergency crews, bots and every level of detail. The same rules apply to offline asset conversion and runtime playback.

## Preserve the performance

1. Use genuine motion capture or professionally authored skeletal animation for primary movement. Preserve the source timing, weight transfer, pelvis, spine, shoulders, knees, arms, head and foot roll. Keep retargeting reproducible.
2. Each direction needs an independent performance. Never generate a gait, rotate or reposition the legs and pelvis of a forward cycle to create a missing direction, or drive primary joint motion with periodic functions. Renaming, mirroring, retiming or baking a generated cycle does not establish an independent source.
3. Source, acquire or commission a missing performance. Flag missing coverage in validation. Never silently substitute a synthetic cycle or count a fallback as a finished animation.
4. Use code for selection, phase and distance matching, inertial blending, constrained motion warping and secondary corrections. Hand placement, aim, subtle additive motion, terrain adaptation, contact IK and physical reactions must preserve the underlying action. Keep an unmodified playback path for comparison.
5. Choose starts, stops, reversals and pivots from the actual pose and planted foot. Support short, interrupted inputs. Blend compatible performances across speeds, equipment states and action boundaries. Preserve the connection between the shoulders and hips during armed travel.

## Asset review

Record the source, author, license, redistribution conditions, immutable source identifier, original take or frame range, intended action, direction and stance. Record the source and destination skeletons, rest poses, joint axes, scale and conversion steps. Confirm each take is distinct before accepting it. Keep restricted assets out of public source, history and test fixtures. Check the distribution terms separately before packaging any private input for the game. Never commit credentials or assume conversion changes the license.

Measure distance, usable speed, cadence, left and right contact intervals, takeoff, landing and turn angles from the source. Share deterministic measurements with simulation. Keep rendering independent of simulation frequency and gameplay independent of asset load order. Match the controller to the capture before tuning IK.

## Verification before release

- Automated checks must inspect actual tracks and source identifiers, prove directional independence and reject synthetic replacements. Cover missing assets, transition selection, speed matching, input response, foot slip, contact, knee stability, stance width, displacement and joint discontinuities. Never weaken a check to mask a regression.
- Record matched before and after sequences in the full world using installed Google Chrome. Verify silence before the first frame. Review front, rear, side and three-quarter views at normal speed and frame by frame. Compare against the underlying performances. Check 20, 30, 60 and 120 fps where supported. Record actual frame times separately from simulated rates.
- Exercise all eight directions, slow walking, diagonal sprints, flicks, stops, alternating strafes, circles, mouse turns, crouch, changing direction mid-jump, soft and hard landings, armed and unarmed states and aiming. Inspect slopes, stairs, curbs, roofs, moving cars and camera tracking.
- Check equipment, actions during movement, vehicle and door contact, seated and hospital transfers, mantle, swimming, impacts, recovery, idle and gestures. Check close NPCs and remote actors for visible timing discontinuities. Verify first input, interruption and return to control.
- Report reproducible measurements, evidence and unresolved limitations. A passing test suite alone cannot certify motion quality. Repeat the visual check after changes and before submission.

## Rebuilding and reviewing the library

Use an external cache and Python 3.14 with NumPy 2.5.5 and SciPy 1.18.1. From the repository root run the following commands with that environment active.

```sh
export COASTLINE_CAPTURE="$HOME/Library/Caches/coastline/motion"
python blender/motion_sources.py
python blender/build_motion.py
node --test src/character/motion-library.test.ts src/character/motion-match.test.ts src/character/character-view.test.ts src/character/foot-slide.test.ts
```

The downloader verifies each file against `blender/motion-sources.json`. The public build admits only the reviewed CC0 UAL and CC BY 4.0 100STYLE inputs. The per-take manifest in `public/models/motion.bin` follows its little-endian uint32 JSON length. Each take maps an action name to its original file, source hash, start frame, sample count, rate and output digest. See [asset credits](ASSETS.md) for attribution.

| Performance | Selection and conversion |
| --- | --- |
| Walk, jog, run and crouch | Eight independent takes per gait. The four axes and four diagonals are relative to facing. `CYCLE` and `LATERAL` in the builder select distinct BVH ranges. Other directions use the corresponding UAL file. The UAL jog set supplies the faster run tier. Sprint uses one forward take with steering. |
| Starts, checks, reversals, stops and turns | `EVENT` gives the captured ranges, including the two 45 degree pivots. UAL supplies 90 and 180 degree turns, sprint entry and exit, crouch transfers, takeoff, flight and landing. Motion search scores pose, contact, recent velocity and projected trajectory at 100 and 230 ms. |
| Overlays and interaction | `EXTRAS` includes UAL shoulder impacts, seated idle, phone, looking around and equipment actions. Drawing and stowing adapt a table reach. Both long guns use the same reload performance with hand placement. Vehicle, ward and bench sequences combine existing UAL actions with surface and seat alignment. These adaptations are shared performances. |
| Crowd | The same retargeted forward walk drives close civilians and sampled distant limbs. Rebuild `src/world/open-world/crowd-samples.ts` alongside the library. |

The motion header keeps the original dotted bind names. At playback Three.js PropertyBinding sanitizes them exactly as GLTFLoader does when importing the rig. The locomotion base owns the spine and shoulders, so the captured shoulder counter-rotation survives equipment changes. The equipment layer owns the upper arms through fingers. Each of those two masks excludes the other's joints. The far mesh and the DEF skeleton both place anatomical left on positive local X. Keep the instance channels in left then right order.

The target is the DEF skeleton and bind pose of `public/models/character.glb`. UAL global rotations are expressed relative to the source bind and composed with the target bind. BVH uses Y-up, intrinsic YXZ degrees and centimetres. Convert to metres, align the shin axes and scale by the target leg length divided by the 0.869581 m capture leg. Preserve the full capture frame when aligning the take to a heading. Inspect raw source and retargeted playback with corrections disabled before adjusting the contact pass.

`sim/motion-data.ts` stores effective metres per cycle, seconds, each foot's contact phase and duration, support share and sampled progression. Compare against raw take distance in the manifest. The lateral run contract reduces crossover travel to 71.5% for a facing strafe. The simulation owns displacement. The rig advances by observed travel and keeps aim current across render interpolation.

Keep restricted FBX files, reference renders and license records in a separate private directory outside the checkout and cache. Review the original take there with the source rig, record its bind axes and compare contact travel against the target. Do not add restricted sources to the lock, test fixtures, public pack or release. A private conversion requires a separately authorized distribution path and explicit review of the terms for derived files.

## Historical UAL action set

The [31-action library](public/models/character-ual2-anims.glb) is tracked at Git blob `18c557404d0ccf17b0c917acdd682bf4f82da8ca`. The motion library test parses the actual file and checks its contents. Jump actions are outside the 33 distance-driven cycles and retain the flight and landing clocks. Keep this file intact for driving, seated poses, recovery, gestures and other actions. The four legacy cycles Walk_Loop, Jog_Fwd_Loop, Sprint_Loop and Crouch_Fwd_Loop remain in this file. The new directional playback uses the separately reproducible motion library above.

Run the optional `blender/build_character_anims.py` with Blender 4.4 in background mode for access to mathutils. It exports an isolated comparison subset (three slides, chest, consume, knockback and optionally mantle) into the external cache. It requires `UAL2_DIR` containing Quaternius UAL2 Standard GLBs and `MOVEMENT_LAB_BLENDER` pointing to the local Movement Lab Blender tools. The reference revision was 7cd9047d. The local tools provide rig and export support (`mocap_retarget`), clip parsing and climbing (`mocap_sources`) and joint validation (`skeleton_maps`). No redistribution license was found for those Python modules. Keep them private. The public build and motion tests require none of them.
