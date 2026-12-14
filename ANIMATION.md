# Coastline character animation standard

This applies to local players, remote players, civilians, emergency crews, bots and every level of detail. The same rules apply to offline asset conversion and runtime playback.

## Preserve the performance

1. Use genuine motion capture or professionally authored skeletal animation for primary movement. Preserve the source timing, weight transfer, pelvis, spine, shoulders, knees, arms, head and foot roll. Keep retargeting reproducible.
2. Each direction needs an independent performance. Never generate a gait, rotate or reposition the legs and pelvis of a forward cycle to create a missing direction, or drive primary joint motion with periodic functions. Renaming, mirroring, retiming or baking a generated cycle does not establish an independent source.
3. Source, acquire or commission a missing performance. Flag missing coverage in validation. Never silently substitute a synthetic cycle or count a fallback as a finished animation.
4. Use code for selection, phase and distance matching, inertial blending, constrained motion warping and secondary corrections. Hand placement, aim, subtle additive motion, terrain adaptation, contact IK and physical reactions must preserve the underlying action. Keep an unmodified playback path for comparison.
5. Orient the character smoothly toward travel direction when exploring unarmed or moving freely; switch to camera-locked eight-way combat strafing when aiming down sights, firing, reloading or crouching with a weapon. Preserve the connection between the shoulders and hips during armed travel.

## Do not over-constrain

Previous iterations degraded natural motion capture into stiff, robotic movement by layering heavy procedural constraints to satisfy overly strict numeric tests. Do not reintroduce these anti-patterns:

- **No unarmed spine lock**: Never overwrite `DEF-spine.001`–`DEF-spine.003` toward camera aim during unarmed or free-running exploration. Only apply subtle additive head glance when unarmed, and additive spine aim/recoil only during active combat aiming.
- **No locomotive world-space foot pinning**: During walking, running, sprinting and strafing, `src/character/foot-plant.ts` performs height-only terrain clearance (checking heel, ball and toe tip) plus pelvis drop on uneven ground. World-space XZ foot anchoring is strictly limited to settled idle stances (`idle && !gaitDriven`) and releases immediately on movement or pivot turns.
- **No toe freezing**: Never reset `DEF-toe.L` / `DEF-toe.R` to bind pose during locomotion; preserve natural heel-to-toe roll.
- **No hardcoded knee-pole overrides or lateral rail clamping**: Derive the two-bone IK pole from the animated knee bend rather than forcing knees onto `bodyYaw`, and never clamp swing feet into artificial lateral lanes.
- **No Goodhart's Law millimeter-pinning tests**: Tests must verify physical grounding (soles clear pavement and curbs), natural toe roll and spine motion preservation, orient-to-travel vs combat-strafe facing, smooth transitions without bone pops and source integrity — never `< 3 mm/frame` locomotive foot pinning or frame-1 phase teleports.
- **No style mixing in a single locomotion set**: Keep all open-source walk, jog and run cycles within a single consistent performance style (`Neutral` in 100STYLE) rather than mixing stylized captures (`Followed`, `BigSteps`, `Rushed`).

## Asset review

Record the source, author, license, redistribution conditions, immutable source identifier, original take or frame range, intended action, direction and stance. Record the source and destination skeletons, rest poses, joint axes, scale and conversion steps. Confirm each take is distinct before accepting it. Keep restricted assets out of public source, history and test fixtures. Check the distribution terms separately before packaging any private input for the game. Never commit credentials or assume conversion changes the license.

Measure distance, usable speed, cadence, left and right contact intervals, takeoff, landing and turn angles from the source. Keep rendering independent of simulation frequency and gameplay independent of asset load order. Match the controller to the capture before tuning IK.

## Verification before release

- Automated checks must inspect actual tracks and source identifiers, prove directional independence and reject synthetic replacements. Cover missing assets, transition selection, speed matching, input response, natural toe roll and spine motion preservation, ground and curb clearance, stance continuity and joint discontinuities. Never weaken a check to mask a regression.
- Record matched before and after sequences in the full world using installed Google Chrome. Verify silence before the first frame. Review front, rear, side and three-quarter views at normal speed and frame by frame. Compare against the underlying performances. Check 20, 30, 60 and 120 fps where supported. Record actual frame times separately from simulated rates.
- Exercise all eight directions, slow walking, diagonal sprints, flicks, stops, alternating strafes, circles, mouse turns, crouch, changing direction mid-jump, soft and hard landings, armed and unarmed states and aiming. Inspect slopes, stairs, curbs, roofs, moving cars and camera tracking.
- Check equipment, actions during movement, vehicle and door contact, seated and hospital transfers, mantle, swimming, impacts, recovery, idle and gestures. Check close NPCs and remote actors for visible timing discontinuities. Verify first input, interruption and return to control.
- Report reproducible measurements, evidence and unresolved limitations. A passing test suite alone cannot certify motion quality. Repeat the visual check after changes and before submission.

## Rebuilding the public open-source library

`blender/motion_import.py` uses pure NumPy (no SciPy dependency) and runs directly inside Blender 4.4's bundled Python. Use an external cache outside the repository:

```sh
export COASTLINE_CAPTURE="$HOME/Library/Caches/coastline/motion"
/Applications/Blender.app/Contents/MacOS/Blender -b --python blender/motion_sources.py
/Applications/Blender.app/Contents/MacOS/Blender -b --python blender/build_motion.py
node --test src/character/motion-library.test.ts src/character/locomotion.test.ts src/character/character-view.test.ts src/character/foot-slide.test.ts
```

The downloader verifies each file against `blender/motion-sources.json`. The public build admits only the reviewed CC0 UAL and CC BY 4.0 100STYLE inputs. The per-take manifest in `public/models/motion.bin` follows its little-endian uint32 JSON length. Each take maps an action name to its original file, source hash, start frame, sample count, rate and output digest. See [asset credits](ASSETS.md) for attribution.

| Performance | Selection and conversion |
| --- | --- |
| Walk, jog and run | Eight independent takes per gait drawn exclusively from 100STYLE `Neutral` (`Neutral_FW`, `Neutral_FR`, `Neutral_BW`, `Neutral_BR`, `Neutral_SW`, `Neutral_SR`, `Neutral_TR1`) with automatic per-clip ground calibration to `REST_TOE_Y`. |
| Crouch and sprint | Eight independent crouch cycles (`Crouched_SR` for lateral strafes and CC0 UAL crouch loops for remaining directions) plus CC0 UAL forward sprint. |
| Idle, starts, stops and turns | `Neutral_ID` provides the standing idle; `EVENT` provides starts, stops, reversals and 45 degree turns from 100STYLE `Neutral`. CC0 UAL supplies 90/180 turns, crouch transfers, jump takeoff/flight/landing, pistol actions, seated poses and overlays. |
| Crowd | The retargeted `Neutral_FW` walk and seated idle drive close civilians and sampled distant limbs. Rebuild `src/world/open-world/crowd-samples.ts` alongside the library. |

The motion header keeps the original dotted bind names. At playback Three.js PropertyBinding sanitizes them exactly as GLTFLoader does when importing the rig. The locomotion base owns the spine and shoulders, so the captured shoulder counter-rotation survives equipment changes. The equipment layer owns the upper arms through fingers. Each of those two masks excludes the other's joints. The far mesh and the DEF skeleton both place anatomical left on positive local X. Keep the instance channels in left then right order.

The target is the DEF skeleton and bind pose of `public/models/character.glb`. UAL global rotations are expressed relative to the source bind and composed with the target bind. BVH uses Y-up, intrinsic YXZ degrees and centimetres. Convert to metres, align the shin axes and scale by the target leg length divided by the 0.869581 m capture leg. Preserve the full capture frame when aligning the take to a heading.

`sim/motion-data.ts` stores effective metres per cycle, seconds, each foot's contact phase and duration, support share and sampled progression for the public library. The simulation owns displacement (`sim/player.ts` uses deterministic `MOVE` constants decoupled from asset load order). The rig advances by observed travel, inertializes both joint rotations and `DEF-hips` translation across pose switches (`src/character/pose-inertia.ts`), and keeps aim current across render interpolation.

## Optional private motion overlay (`public/local/`)

Restricted or licensed motion libraries (such as private Mixamo unarmed + eight-way rifle packs) live outside the public repository (for example in `~/Dev/coastline-private-assets/`). The runtime checks `public/local/manifest.json` (`src/local-assets.ts`) for an optional `"motion": "models/motion-local.bin"` entry. When present, `src/character/character-assets.ts` merges the overlay on top of `public/models/motion.bin` via `mergeMotionLibraries()`, reads per-take stride measurements from each take's embedded `measure` array, and enables full-body `rifle_*` locomotion, reloads and idle clips automatically.

- `public/local/` is git-ignored and excluded from `test/assets.test.ts` so private assets never enter git history or public open-source distributions.
- When `public/local/manifest.json` is absent, the game seamlessly falls back to the 100% open-source `public/models/motion.bin`.
- Never add restricted FBX files, derived binaries or private builder scripts to git, `blender/motion-sources.json` or test fixtures.

## Historical UAL action set

The [31-action library](public/models/character-ual2-anims.glb) is tracked at Git blob `18c557404d0ccf17b0c917acdd682bf4f82da8ca`. The motion library test parses the actual file and checks its contents. Jump actions are outside the 33 distance-driven cycles and retain the flight and landing clocks. Keep this file intact for driving, seated poses, recovery, gestures and other actions. The four legacy cycles Walk_Loop, Jog_Fwd_Loop, Sprint_Loop and Crouch_Fwd_Loop remain in this file. Primary locomotion comes from `public/models/motion.bin` (and the optional private `public/local/models/motion-local.bin` overlay when installed).
