# Coastline

**[Play free in your browser](https://coastline.openwebarcade.com)** · [Open Web Arcade listing](https://openwebarcade.com/games/coastline)

Open-source Malibu open-world driving and third-person shooter/builder client built with Three.js, deterministic Rapier, and TypeScript.

Open Web Arcade features Coastline in its lists of [open-source games like GTA](https://openwebarcade.com/collections/games-like-gta) and [open-source racing games like Need for Speed](https://openwebarcade.com/collections/open-source-racing-games).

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

## Malibu terrain and startup

The [Santa Monica terrain guide](blender/malibu-ranges.md) covers the elevation survey, the Cycles lighting bake and how to rebuild the mountain data. The ridges sit beyond the playable area.

Chrome can prepare the road meshes and decode the 4K sky in background workers while the city loads. When a worker is unavailable the same work runs on the main thread. For startup comparisons, use a production build and record `document.body.dataset.shownAtMs` after `data-scene="shown"`. Keep the same viewport, device pixel ratio, render settings and time of day. Record fresh loads separately from repeat visits.

## Leaderboards

On Open Web Arcade your best single drift counts, and so does your best time on each Street Sprint course (press `J`). On [coastline.openwebarcade.com](https://coastline.openwebarcade.com) a player who is not signed in posts as a guest with a tag like "Guest 4821".

## Controls

Press `O` or click the minimap to open the Malibu map. Pick a destination from the list to see the whole route, or click the map to drop a pin. Drag to pan and scroll to zoom. **Show route** brings the trip back into view. While driving, the arrow shows your next turn and the street to take. The distance beside the pin is the full distance left. Right-click the map or choose **Clear GPS** to end guidance.

### On a phone or tablet

Touch screens get buttons on the screen. In the car: steer, **Gas**, **Brake**, **Drift** and **Nitro**, with the street race, reset, camera, phone and get-out buttons along the top. On foot: the left stick walks and sprints at its edge, dragging anywhere else looks around, and there are buttons to fire, aim, jump, reload, swap, heal and use. Tap the minimap for the map. Building, throwing, crouching and talking to residents still need a keyboard.

### Driving (Rainline)

Choose **Settings → Display → Speed units** to switch between km/h and mph. Your choice applies to the speedometer, speed traps, driving challenges and lobby records. Distances stay in metres.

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
| `Shift` + `J` | Cycle Street Sprint courses before starting |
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
| `N` / `Enter` | Open the phone with N and select a service with Enter. N closes the phone. |
| `Enter` | Talk to a nearby resident on foot in free roam. Enter sends the line and Esc cancels. |
| `F2` | Dictate a line when the microphone option is visible. Check the transcript before sending. |
| `Q` / `R` / `E` | Select **Stairs** / **Wall** / **Floor** in build mode |
| `T` | Rotate build piece 90° in build mode |
| `R` | Reload weapon outside build mode |
| `N` | Recover at the nearest hospital after death in freeroam |

### Talking to residents

Get within six metres and face someone you can see. Ask about their family, job, current task or dog. Ask for directions to a hospital, garage, the pier or the canyon to get a GPS pin. The replies come from the resident’s profile and current situation. People can move away or refuse to talk. Entering a stranger’s home can lead to a warning, a police call or a shove. If you entered the wrong house, a quick apology to the resident who warned you can buy five seconds to leave.

Typing is always available. On supported browsers the microphone records one short English phrase when you request it. Your browser may send audio to its speech service. Coastline keeps no recordings or transcript history. The direct game allows 20 microphone starts per browser per UTC day and can read replies aloud when sound is on. On the official Arcade game page, voice requires a signed-in account and the Arcade voice prompt. The Arcade handles the microphone, limits use to 20 lines a day and shares only the text you send. Embedded replies use subtitles.

### Free-roam consequences

A direct gunshot from a player kills a resident, an armed local or an officer on foot. Police can send a replacement crew. Battle royale and combat between players keep their normal health and shield rules.

Solo play saves fallen residents and armed locals in the current browser. Multiplayer uses a separate list of resident deaths for each room, including when another player takes over traffic. Rejoining an active room keeps that history. It clears when the room expires or the server restarts.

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
| `blender/` | Offline Blender 4.4 scripts for car build, coastal scans, [street lighting](blender/STREET_LIGHTING.md) and CC0 UAL2 animation retargeting. |
| `public/` | 100% open-source models, PBR textures, HDRI skies, and CC0/MIT audio (every file verified against [ASSETS.md](ASSETS.md)). Optional private audio overlays go in git-ignored `public/local/`. |
| `test/` | Static code rules (`rules.test.ts`) and 1:1 open-source asset licence gate (`assets.test.ts`). |

## Remix it

Make your own version: tell your agent "remix this game, but make the locals cats" and point it at [REMIX.md](REMIX.md). That guide names the files with the fun parts and shows how to build a version that runs without the multiplayer server. Publish it at [openwebarcade.com/games/coastline/remix](https://openwebarcade.com/games/coastline/remix).

## Licence

Code and project-authored assets are licensed under MIT ([LICENSE](LICENSE)). Third-party assets retain their own open-source licences listed in [ASSETS.md](ASSETS.md).

## Traffic regression scenarios

Run `npm run test:traffic` with Node 22.18 or newer. The command exits unsuccessfully if a synthetic car hits another vehicle, passes a moving lead, passes a blocked queue, crosses early into approaching traffic or fails to return to its lane after a clear pass. The 216 runs vary the timestep, approach speed, lateral placement and starting distance. Stopped time counts frames below 0.2 m/s. Each trial ends after a completed pass or 18 simulated seconds.

The city check samples the first 50 qualifying Malibu routes and 50 assigned curb approaches in registry order. It checks the parked handoff distance after the final physics step and reports missed passes separately from contacts. The thresholds require 50 completed parking maneuvers within 10 cm, at least 48 passes, and zero contacts with the stopped coupe. These are isolated driver scenarios with map geometry. They exclude live background traffic, network delay and signal changes. Additional tests exercise responder queues, prediction loss, and shared police playback.

To compare revisions, run the same two scripts from `tools/traffic-lab.ts` and `tools/traffic-city.ts` in separate checkouts using identical Node versions. The scripts print metrics even when a threshold fails. Elapsed wall time is informational.

## AI Lab

Press Esc and choose **Start AI Lab** or launch with `?aiLab=1`. This starts local Malibu free roam on Colony Road and leaves any multiplayer session. Hold the car still while the first commuters approach, then try different roadblocks around town. The numbered marker follows a nearby commuter, prioritizing active attempts.

Active civilian road drivers share one online neural network. Every simulation step it commands steering angle, throttle and brake. It starts with approximate steering and pedal gains. Its 30 inputs include target curvature, speed limits, speed error, stop and reverse cues, road geometry, traffic clearance, pedestrian risk, signals and mood. Every 160 ms or more per driver, it uses backpropagation to imitate the existing driver on states the learner actually visits. Training skips collision recovery. The game still plans routes, selects gear and checks passing corridors. Speed caps, minimum braking and mandatory stops can override the pedals. The HUD shows the applied commands and flags safety limits.

A shared actor and critic learn from what the cars actually do. Roughly every 0.55 seconds the actor tries small steering, throttle and brake changes. The critic estimates future reward. Progress earns credit, while deviation, lateral acceleration and avoidable stalls cost reward. An impact ends a pending action with a penalty. Decaying traces carry feedback to earlier actions by that driver. Mandatory stops suspend exploration.

For player roadblocks the lab samples continuous entry and passing offsets and a target pace for each direction. A completed merge rewards fast passes with clearance. Contact and timeout lower the value of the attempted direction and push the path policy away from the sampled action. Moving the blocker more than two metres cancels the pass trial. The last eight successful paths are available for reuse in similar situations. All proposals go through the same road and traffic checks. This lets drivers discover paths within a bounded passing maneuver. Routes, reverse setup and merging rules still come from the planner.

**RL steps** and **Avg reward** track the shared driving updates and recent reward. **Samples** and **Teacher error** measure the separate imitation network before reward adjustments and safety limits. Trials and contacts count player passes only. Run `node tools/replay-rewards.ts` for a CSV comparing frozen drivers before and after each training commute at 18, 30 and 60 simulation steps per second. The car sits crosswise on Colony Road and each replay lasts 25 seconds. The script counts a merge after the driver clears the blocker by six metres and returns within 0.9 metres of the lane center without overlapping the blocker.

In Settings, **Pause learning** runs the current policy without exploration or updates. **Repeat drive** restarts the commute with the learned weights and totals saved for this tab. **Reset learning** clears them after confirmation. **Leave AI Lab** returns to normal play. Parking maneuvers, police, emergency drivers and online traffic keep their normal controllers.

Run `npm run test:traffic` to check the in-game commute, interruption and collision feedback, model storage and multiplayer isolation. The frozen replay compares applied commands from fresh and trained networks on identical observations with the roadblock moved five metres.

### Training and checking traffic interactions

The live driver uses the existing 24-input controller plus four learned decisions in `traffic-network.ts`. Each new network has four inputs and two 16-unit ReLU layers. The inputs describe junction approaches, a car's intended parking space, traffic around a stopped vehicle, or space to resume moving. The game still supplies routes, checks candidate paths, protects pedestrians and integrates the car physics. The online server runs frozen weights. AI Lab keeps its own local learning state.

Run `uv run --python 3.12 --with torch==2.16.0 python tools/train-traffic.py` from the repository root to regenerate `sim/world/traffic-weights.ts`. The trainer uses a fixed seed and CPU. Each network imitates 120,000 synthetic examples labeled by the offline teacher and reports classification errors on 30,000 separate examples. Measure game outcomes separately since reproducing the teacher's answers can also reproduce its mistakes.

Run `npm run test:traffic` for isolated blockers, queues, oncoming traffic, parking and the AI Lab. Run `npm run test:commute` for a stationary player on Surfrider Street from Monday 07:10 through Tuesday 02:10 at 20 simulation steps per second. Use `npm run test:commute -- --zero-weights` for the same replay with just the four interaction networks zeroed. This leaves routing, the base controller and collision checks active. Waits are sampled once per second in a 240 m section. Contact pairs count distinct moving-simulation vehicles or the player whose boxes overlap before collision resolution, excluding parked props. The number of drivers seen can vary because upstream decisions affect who reaches the street.

In the local AI Lab, a completed pass uses a full normalized imitation step to retain the demonstrated path. Its graded reward still ranks the example and updates the choice score. Failed attempts scale the path correction by prediction confidence.

### Direct driving experiment

Open Settings and select **Drive with RL policy** or load `?aiLab=1&policy=direct`. This local experiment uses a frozen policy. The HUD shows the nearest commuter's raw commands and remaining patience. Brake requests up to 5% fall in the vehicle physics dead zone. The regular AI Lab keeps its own session memory.

Run `npm run train:direct` to reproduce the checkpoint. Seeded cross-entropy policy search scores 32 policies per generation and updates the sampling distribution from the seven highest returns. The first 128 generations learn route driving, obstacle handling and signals. Another 48 generations at 20 Hz include close starts behind a stationary ambulance and add elapsed waiting time to the observations. A final 48 generations use stronger penalties for collisions, road departures and missed signals. The first two stages use 12 shared episodes per generation and the final stage uses 24. Training uses progress and completion rewards with penalties for elapsed time, lateral deviation, roughness, speeding, conflicting pedals, collisions, signal violations and departures. No steering examples or pass templates enter this search.

The 33 coefficients map engineered route and occupancy features to three continuous controls. GPS still supplies the route. Parking, reservations and collision resolution remain external. The policy only drives forward and does not train in the browser. The multiplayer driver retains its own maneuver planner and separately trained interaction networks. The multiplayer overtake model now considers stationary responders and examples of longer waits in queues. Before leaving the lane, the planner checks for an available merge point beyond the obstruction.

Run `npm run test:direct` for 400 held-out episodes covering open roads, a stationary coupe, a temporary red light, a moving lead vehicle and a stationary ambulance (modes 0 through 4). Every fifth eligible route is reserved for evaluation. Different routes can share streets. Each evaluation trial allows 26 seconds to cover 75 metres at 20 Hz. Timeout includes deliberate following and waiting. This short horizon favors fast progress. Evaluate contacts and departures alongside completion. The fixtures use the game vehicle integrator with sampled pavement checks and scripted road users. They omit full city contact resolution, parking transitions and multiplayer delays.
