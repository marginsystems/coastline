# Coastline

Open-source Malibu open-world driving and third-person shooter/builder client built with Three.js, deterministic Rapier, and TypeScript.

Coastline combines **Rainline** and **GG No Re No QQ** into one unified **Malibu City** open world with a clean split:

- **In the car = Rainline:** You load straight into the Kaldera GT-5 coupe at Main Street Garage in verbatim Rainline Malibu — exact roads, curbs, traffic lights, crosswalks, pedestrians, traffic, police cruisers, drive-in garages, ocean, beach, trees, dynamic weather, standing puddles & planar reflections, storm lightning & thunder, raindrops on the lens, exhaust & wet tyre spray, FM radio, one full-quality look with a render scale setting (`50%` to `100%`), and Rainline's `ChaseCamera` + HUD.
- **Out of the car = GG No Re No QQ:** Press `F` to step out into a MakeHuman character on the Quaternius skeleton with measured locomotion gait, 2-bone leg IK (`FootPlanter`), retargeted CC0 UAL2 clips (`Slide`, `Mantle`, `Chest_Open`, `Consume`, `Hit_Knockback`), 2-handed `weapons.glb` gun holds, `items.glb` heals & shields, `chest.glb` loot chests, parachuting `supply_drop.glb` supply drops, Fortnite-style **Build & Hammer** mechanics (3.2 m grid Walls, Stairs, Floors with Rapier 3D colliders), and 8 roaming armed Malibu bots.
- **Open-Source Client / Closed-Source Server:** This repository is the MIT-licensed open-source client, deterministic simulation (`sim/`), and network protocol (`net/`). The authoritative multiplayer game server lives separately in the private `marginsystems/coastline-server` repository, which pins this client as its `client/` submodule.

### The first drive

The camera settles behind the coupe on first load. Moving or looking around shortens the transition. Turn off motion effects or camera shake in Settings to skip it. Press `F` to leave the car and `0` to walk with empty hands. After a sprint, the character catches their breath. The lead leg and reach of a jump depend on the approach.

After rain, water collects by the drain covers on Main Street. The road and gutter share the same drying cycle. Nearby grates have loose leaves, a windblown scrap of plastic and an occasional mouse that ducks back under the curb as you approach.

## Run locally

Requires Node 22.18 or later.

```bash
npm install
npm run dev
```

Open http://localhost:5190 (append `?rain=1` to load directly into a Malibu rainstorm with puddles and lightning).

## Controls

### Driving (Rainline)

| Key | Action |
| --- | --- |
| `W A S D` / Arrows | Throttle, Brake, Steer |
| `Space` | Handbrake |
| `Shift` | Nitro boost |
| `F` | Exit car into on-foot mode |
| `V` | Cycle camera (`Chase`, `Far`, `Hood`, `Orbit`) |
| `C` / Right Click | Look back |
| Mouse | Free-look around the car |
| `Q` / `E` | Tune FM radio station / Next track |
| `R` | Reset car to nearest road |
| `H` | Horn |
| `J` | Start / cancel Malibu Street Sprint |
| `P` | Toggle Malibu Live Lobby Scoreboard |
| `T` | Cycle weather (`Rain` → `Clearing up` → `Changing weather`) |
| `G` / `Z` / `X` | Automatic or manual gears / Shift down / Shift up (manual) |
| `M` | Mute / unmute audio |
| Drive onto Garage pad | Open Malibu Garage Shop (Carbon Spoiler, Sport Suspension, GPS, Hatch, Repair) |

### On Foot (GG No Re No QQ)

| Key | Action |
| --- | --- |
| `W A S D` | Move |
| Mouse (click canvas) | Aim (third-person over-the-shoulder) |
| `Y` | Swap aiming shoulder |
| `H` | Hail / recall Malibu coupe to nearest road |
| `P` | Toggle Malibu Live Lobby Scoreboard |
| `Shift` / `Space` / `C` | Sprint / Jump / Crouch & Sprint-slide |
| `F` or `E` | Walk to the driver door and board (move to cancel), open chest or supply drop, swap weapon |
| Left Click | Fire weapon / Use heal / Place Wall, Stairs, or Floor (Build mode) |
| Right Click | Aim down sights / Swing Build Hammer to harvest & demolish (Build mode) |
| `1`–`7` / Wheel | Hotbar slots (1–2 weapons, 3–7 heals & shields) |
| `0` / `I` | Holster or draw / toggle walking pace |
| `G` / `K` / `L` | Dance / gesture / fold arms. Move or press again to stop. |
| `V` (hold) | Zoom on foot. Left-click to fire while holding V. |
| `Z` / `B` / `8` | Toggle build mode. X selects stairs directly. |
| `N` / `Enter` | Open the phone on foot in free roam, then call or cancel a car delivery. N closes the phone. |
| `Q` / `R` / `E` | Select **Stairs** / **Wall** / **Floor** in build mode |
| `T` | Rotate build piece 90° in build mode |
| `R` | Reload weapon outside build mode |
| `N` | Recover at the nearest hospital after death in freeroam |

## Checks

```bash
npm run typecheck
npm test
npm run build
```

For the optional headless-browser QA gauntlet, install Playwright once and run `npm run qa`:

```bash
npm install --no-save playwright && npx playwright install chromium
npm run qa
```

## Layout

| Folder | Purpose |
| --- | --- |
| `sim/` | Pure deterministic 120 Hz simulation (Malibu world/roads/curbs, Rainline arcade car & suspension, Rapier 3D KCC + built-piece colliders, CC0 boarding choreography, building grid + hammer, weapons, loot, chests, parachuting supply drops, roaming bots, Malibu PD). Zero Three.js or DOM. |
| `src/` | Three.js WebGL2 reversed-depth renderer, verbatim Rainline Malibu venue/shaders/storm/puddles/audio/HUD, Quaternius CC0 character locomotion + 2-bone IK + weapon/hammer/heal poses, 3D loot/chest/supply-drop/build FX, and on-foot HUD. |
| `net/` | Shared multiplayer protocol (`protocol.ts`). |
| `blender/` | Offline Blender 4.4 scripts for car build, coastal scans, and CC0 UAL2 animation retargeting. |
| `public/` | 100% open-source models, PBR textures, HDRI skies, and CC0/MIT audio (every file verified against [ASSETS.md](ASSETS.md)). Optional private audio overlays go in git-ignored `public/local/`. |
| `test/` | Static code rules (`rules.test.ts`) and 1:1 open-source asset licence gate (`assets.test.ts`). |

## Licence

Code and project-authored assets are licensed under MIT ([LICENSE](LICENSE)). Third-party assets retain their own open-source licences listed in [ASSETS.md](ASSETS.md).

## Traffic regression scenarios

Run `npm run test:traffic` with Node 22.18 or newer. The command exits unsuccessfully if a synthetic car hits another vehicle, passes a moving lead, passes a blocked queue, crosses early into approaching traffic or fails to return to its lane after a clear pass. The 216 runs vary the timestep, approach speed, lateral placement and starting distance. Stopped time counts frames below 0.2 m/s. Each trial ends after a completed pass or 18 simulated seconds.

The city check samples the first 50 qualifying Malibu routes and 50 assigned curb approaches in registry order. It checks the parked handoff distance after the final physics step and reports missed passes separately from contacts. The thresholds require 50 completed parking maneuvers within 10 cm, at least 48 passes, and zero contacts with the stopped coupe. These are isolated driver scenarios with map geometry. They exclude live background traffic, network delay and signal changes. Additional tests exercise responder queues, prediction loss, and shared police playback.

To compare revisions, run the same two scripts from `tools/traffic-lab.ts` and `tools/traffic-city.ts` in separate checkouts using identical Node versions. The scripts print metrics even when a threshold fails. Elapsed wall time is informational.
