# Remix Coastline

Coastline is an open-world Malibu: the player drives a sports car through a living town, runs from the police, races and drifts, or presses `F` to step out, loot, shoot and build among armed locals. There is no final win: contracts, bounties and races pay cash and rank, and a player who is eliminated comes back at the hospital. It is built with strict TypeScript, Vite, Three.js and Rapier physics.

## Start here

Node 22.18 or newer. No key, no Blender and no other download is needed.

```bash
npm ci
npm run dev       # http://localhost:5190
npm test          # must stay green; 5 to 20 minutes, so run it in the background
npm run test:ci   # quick, but leaves out sim/ and most of src/: name those files yourself, node --test sim/bots.test.ts
npm run build     # type check, then the finished game in dist/
```

**Can a remix be hosted on the arcade? Yes, after five small edits and one extra packing step.** The multiplayer server belongs to the original and must run the same map and numbers, so a remix plays alone against the locals, the traffic and the police. The normal build is also too big for a first upload: 107 MB zipped, and the limit is 95 MB. The edits switch the network off and let every showroom car share the model of the Kaldera coupe, `public/models/car.glb`. The cars keep their own names, speed and handling. In a diff, replace the `-` line by the `+` lines, or add the `+` lines right after the line without a sign.

```diff
--- src/main.ts
-  }, (name, joined) => onFootHud.pushFeed(formatPeerChangeFeed(name, joined), 'feat'), propLayout(sim.world.malibu), !!lab);
+  }, (name, joined) => onFootHud.pushFeed(formatPeerChangeFeed(name, joined), 'feat'), propLayout(sim.world.malibu), true);
--- src/net-session.ts
-  solo: 'SOLO · CONNECT MULTIPLAYER',
+  solo: 'SOLO',
--- src/local-assets.ts
-  pending ??= fetchManifest();
+  pending ??= Promise.resolve(NO_LOCAL_ASSETS);
--- src/world/gltf-cache.ts
 export function loadSharedGltf(url: string): Promise<GLTF> {
+  if (url.startsWith('models/vehicles/')) url = 'models/car.glb';
--- src/world/car-model.ts
-  const gt4 = options?.url === 'models/vehicles/gt4rs.glb';
+  const gt4 = false;
```

Then pack every build like this. The zip lands next to the repository folder and has about 93 MB, so you have 2 MB for files of your own. **Upload the zip, not the folder**: the uploader does not compress models itself, and its `check` says "Looks good" up to 150 MB, so look at the size it prints. Need more room? Songs are the easiest thing to cut: delete the line in `RADIO_STATIONS` in `src/audio/radio.ts` and the file, and update `src/audio/radio.test.ts`, which counts them.

```bash
npm run build
rm -r dist/models/vehicles
cp LICENSE ASSETS.md dist/
rm -f ../coastline-remix.zip
(cd dist && zip -9 -q -r ../../coastline-remix.zip .)
```

To publish, follow `https://openwebarcade.com/games/coastline/remix.md`.

## Change the numbers

There is no single config file. Each value lives in a named constant at the top of its file. Change values, never delete keys. Speeds are metres a second. Some tests pin today's values: when one fails on exactly the number you changed, update that number in the test.

| Value | File | What a player notices | Range |
| --- | --- | --- | --- |
| `VEHICLES.gt4rs.topSpeed`, `VEHICLES.gt4rs.boostTopSpeed` | `sim/world/vehicle-contact.ts` | Top speed of the first car, without and with nitro. One row for each vehicle | 20 to 110 |
| `CAR.engineAccel`, `CAR.boostDrain` | `sim/car.ts` | How hard every car pulls at speed, how fast nitro runs out | 6 to 24, 0.05 to 1 |
| `MOVE.walkSpeed`, `MOVE.sprintSpeed` | `sim/player.ts` | Speed on foot, also of the locals | 2 to 9, 4 to 12 |
| `MOVE.jumpSpeed`, `MOVE.gravity`, `MOVE.maxHp` | `sim/player.ts` | Height and float of a jump, health | 5 to 14, 8 to 30, 50 to 300 |
| `WEAPONS.ar.damage`, `WEAPONS.ar.interval`, `WEAPONS.ar.mag` | `sim/weapons.ts` | Damage, seconds between shots, magazine. Also `smg`, `shotgun`, `sniper` | 5 to 100, 0.05 to 1.5, 1 to 100 |
| `THROWABLE_DEFS.frag.blastRadius`, `THROWABLE_DEFS.frag.fuse` | `sim/throwables.ts` | Size of the blast in metres, seconds until it goes off | 4 to 25, 1 to 5 |
| `SIM_RULES.cityBotCount`, `SIM_RULES.killReward` | `sim/game-actors.ts` | How many armed locals there are, dollars for each | 0 to 60, 0 to 1000 |
| `CITY_LOCAL_TUNE.gunshotProvokeRange`, `CITY_LOCAL_TUNE.provokedDurationSeconds` | `sim/city-locals.ts` | How far away a shot makes them angry, and for how long | 10 to 150, 5 to 120 |
| `BOT_TUNE.aimJitter`, `BOT_TUNE.sightRange` | `sim/bots.ts` | How badly they aim, how far they see | 0.02 to 0.3, 30 to 150 |
| `POLICE.thresholds`, `POLICE.chaseSpeeds`, `POLICE.maxChasers` | `sim/world/police.ts` | Points for each wanted star, speed and number of police cars at each star | rising lists, same length |
| `PURSUIT_TACTICS.roadblockMinHeat`, `PURSUIT_TACTICS.chopperMinHeat` | `sim/world/pursuit-tactics.ts` | Stars at which roadblocks and the helicopter come | 1 to 5 |
| `TOWNSFOLK.metresPerWalker` | `sim/world/townsfolk.ts` | Metres of pavement for each walker: less is a bigger crowd | 15 to 200 |
| `WORLD_CLOCK.defaultScale`, `WORLD_CLOCK.defaultStartMinutes` | `sim/world/world-clock.ts` | Game seconds for each real second, minute of the day at the start | 1 to 600, 0 to 1439 |
| `DEFAULT_SETTINGS.lighting`, `DEFAULT_SETTINGS.weather` | `src/hud/game-settings.ts` | `cycle`, `afternoon`, `sunset` or `night`; `dynamic`, `clear` or `rain` | one of these |
| `SPRINT_RULES.finishReward`, `BOUNTY_RULES.reward` | `sim/sprint.ts`, `sim/bounties.ts` | Dollars for a race and a bounty | 0 to 5000 |

## Change what things are

One unit is a metre, y is up, everything faces +z, and y = 0 is the ground under it.

| Thing | Look | Names and texts | Sound |
| --- | --- | --- | --- |
| Armed locals, police on foot, the player | One body: `public/models/character.glb`, dressed by `dressPlayer` in `src/character/appearance.ts`, moved by `CharacterRig` in `src/character/character-view.ts`. Uniform: `applyPatrolUniform` in `src/world/open-world/emergency.ts` | `BOT_NAMES` in `sim/city-locals.ts`, `BOT_ARCHETYPES` in `sim/bot-tactics.ts` | `playHit` in `src/audio/combat-sfx.ts`, for every target |
| Walkers and drivers | Near: `public/models/civilians.glb` with `src/world/open-world/civilian.ts`. Far: `src/world/open-world/pedestrian-mesh.ts`. Clothes: `LOOKS` in `src/world/open-world/citizen-looks.ts` | `LINES` in `src/audio/citizen-lines.ts` | `public/audio/npc/` |
| Dogs on a leash | `DOG_SHAPES` in `src/world/open-world/dog-mesh.ts`: size, ears, tail and colors | same `LINES` | `dog-greet-1.ogg` and others in `public/audio/npc/` |
| The player's car | `public/models/car.glb` | `PLAYER_VEHICLES` in `sim/vehicle-catalog.ts` | `engine-*.ogg` in `public/audio/` |
| Jet, UFO, duck, banana, couch, cart | Built in code in `src/world/special-vehicles.ts` | `SPECIAL_VEHICLES` in `sim/vehicle-catalog.ts` | same engine |
| Traffic, police car, ambulance | `public/models/traffic/` | none | `public/audio/police-siren-loop.ogg` |
| Guns, heals, chests | `public/models/weapons.glb`, `public/models/items.glb`, `public/models/chest.glb` | `WEAPONS` in `sim/weapons.ts`, `HEALS` in `sim/inventory.ts` | `playShot` in `src/audio/combat-sfx.ts` |

- **A person**: the animation needs the skeleton (`DEF-hips`, `DEF-head`, `DEF-hand.L` and so on) and its clips. Keep the body and hang things on its bones, as in the example.
- **A car model of your own**: overwrite `public/models/car.glb`. About 4.5 m long and 2 m wide, the middle of the car at x = z = 0, wheels on the ground. Name the nodes `Body`, `WheelFL`, `WheelFR`, `WheelRL`, `WheelRR`, `DriverDoor` in `DriverDoorPivot`, and the materials `Paint` and `Glass`.
- **A gun of your own**: keep the node names in `weapons.glb`: `ar`, and `ar_grip_R`, `ar_support_L`, `ar_muzzle`, `ar_mag` in it, where the hands and the flash go.
- Give each new file in `public/` a row in `ASSETS.md`: a test checks it. Watch the size of the zip: 2 MB is all the room there is.

### Example: turn the armed locals into cats

They keep the body, the walk and the guns, and get a cat's head, paws and tail. All parts are simple shapes, so no model file is needed. Do the five edits above too.

1. Make the new file `src/character/cat.ts`:

```ts
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const COATS = [0xe0873a, 0x8d9099, 0x35313a, 0xf0e2c8, 0x7a5a42];
const WHITE = 0xfff8ee, PINK = 0xf08a9a, IRIS = 0x9be04f, PUPIL = 0x101010;
const FUR = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
const built = new Map<number, { readonly head: THREE.BufferGeometry; readonly tail: THREE.BufferGeometry }>();

const ball = (radius: number) => new THREE.SphereGeometry(radius, 18, 12);

function part(geometry: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const plain = geometry.toNonIndexed().translate(x, y, z), { r, g, b } = new THREE.Color(color);
  const colors = Array.from({ length: plain.getAttribute('position').count }, () => [r, g, b]).flat();
  return plain.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}

function build(coat: number) {
  const head = [
    part(new THREE.CylinderGeometry(0.075, 0.1, 0.18, 14), coat, 0, -0.03, -0.01),
    part(ball(0.165).scale(1.08, 0.95, 0.95), coat, 0, 0.13, 0.02),
    part(ball(0.022), PINK, 0, 0.11, 0.2),
  ];
  for (const side of [-1, 1]) {
    head.push(
      part(ball(0.055), WHITE, side * 0.045, 0.075, 0.155),
      part(new THREE.ConeGeometry(0.07, 0.15, 4).rotateZ(-side * 0.3), coat, side * 0.11, 0.3, 0.01),
      part(new THREE.ConeGeometry(0.042, 0.1, 4).rotateZ(-side * 0.3), PINK, side * 0.107, 0.292, 0.042),
      part(ball(0.036), IRIS, side * 0.075, 0.165, 0.152),
      part(ball(0.02).scale(0.5, 1.2, 1), PUPIL, side * 0.08, 0.166, 0.176),
    );
    for (const row of [-1, 0, 1]) {
      const whisker = new THREE.CylinderGeometry(0.002, 0.002, 0.17, 4).rotateZ(Math.PI / 2 + side * row * 0.2);
      head.push(part(whisker, WHITE, side * 0.15, 0.085 + row * 0.02, 0.17));
    }
  }
  const bend = [[0.02, -0.1], [0, -0.3], [0.2, -0.48], [0.45, -0.45], [0.58, -0.36]].map(([y, z]) => new THREE.Vector3(0, y, z));
  const tail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bend), 20, 0.035, 8);
  return { head: mergeGeometries(head), tail: mergeGeometries([part(tail, coat), part(ball(0.045), WHITE, 0, 0.58, -0.36)]) };
}

function hang(model: THREE.Object3D, boneName: string, geometry: THREE.BufferGeometry): void {
  const bone = model.getObjectByName(boneName);
  if (!bone) return;
  model.updateWorldMatrix(true, true);
  const mesh = new THREE.Mesh(geometry, FUR);
  mesh.quaternion.copy(bone.getWorldQuaternion(new THREE.Quaternion())).invert().multiply(model.getWorldQuaternion(new THREE.Quaternion()));
  mesh.scale.setScalar(1 / bone.getWorldScale(new THREE.Vector3()).y);
  mesh.castShadow = true;
  bone.add(mesh);
}

export function dressAsCat(model: THREE.Object3D, seed: number): void {
  const coat = COATS[seed % COATS.length] ?? WHITE;
  const cat = built.get(coat) ?? build(coat);
  built.set(coat, cat);
  model.traverse((node) => {
    if (!(node instanceof THREE.SkinnedMesh)) return;
    if (/^(Head|Eyes|Eyebrows|Hair_)/.test(node.name)) node.visible = false;
    if (node.name !== 'Hands' || !(node.material instanceof THREE.MeshStandardMaterial)) return;
    node.material.map = null;
    node.material.color.setHex(coat);
  });
  hang(model, 'DEF-head', cat.head);
  hang(model, 'DEF-hips', cat.tail);
}
```

2. Use it, and let them meow when they are hit. The locals have the ids 100 and up. The player is `seed === 1`: write `seed === 1 || (seed >= 100 && seed < 200)` to be a cat too.

```diff
--- src/character/character-view.ts
 import { dressPlayer } from './appearance.ts';
+import { dressAsCat } from './cat.ts';
     dressPlayer(this.model, seed, tintHex);
+    if (seed >= 100 && seed < 200) dressAsCat(this.model, seed);
--- src/audio/combat-sfx.ts
   playShieldBreak(): void;
+  playMeow?(): void;
--- src/audio/combat-sfx.ts
-    playShieldBreak() {
+    playMeow() {
+      tone(520, 920, 0.12, 0.16, 'sawtooth');
+      tone(920, 380, 0.28, 0.16, 'sawtooth', 0.12);
+    },
+    playShieldBreak() {
--- src/sim-events.ts
       if (!evt.kill) s.combatSfx.playHit(evt.headshot, false);
+      if (evt.targetId >= 100 && evt.targetId < 200) s.combatSfx.playMeow?.();
```

3. Change the words: replace all 24 names in `BOT_NAMES` in `sim/city-locals.ts`, for example with `'Whiskers', 'Mittens', 'Biscuit', 'Captain Paws'`. A shorter list works too: names then repeat. They show up in the bounty line and when someone is eliminated.

## Change the look, the sound and the levels

- **Colors**: car paints are `STOCK_PAINTS` and `CUSTOM_PAINTS` in `sim/garage-cosmetics.ts`, shirts of the locals `botTints` in `src/world/actor-rigs-frame.ts`, the sea `OCEAN` in `src/world/ocean.ts`, the night `NIGHT` in `src/render/night-sky.ts`. Many other colors sit in shaders next to the thing they paint.
- **Shops**: names, signs and awnings are `SHOP_CATALOG` in `sim/world/shop-catalog.ts`. No real brands: a test checks it.
- **Ground, walls and sky pictures**: `public/textures/` and `public/hdr/`, same name and format.
- **Radio**: `RADIO_STATIONS` in `src/audio/radio.ts`. Replace a song under the same file name, or change its line. Every other sound is a file in `public/audio/` (`src/audio/sounds.ts`) or made in code in `src/audio/combat-sfx.ts`.
- **The map**: `MALIBU` in `sim/world/malibu.ts` has the roads, garages, ramps, hills and police posts. Moving a ramp or a hill is easy. Moving a road moves everything built along it, so look at the whole street afterwards. Baked shadows of buildings (`public/models/scenery/malibu-building-sun.atlas`) stay where they are.
- **Races and jobs**: `SPRINT_COURSES` in `sim/sprint.ts`, `STREET_CONTRACTS` in `sim/street-contracts.ts`, `DRIFT_ZONES` in `sim/drift-zones.ts`, `SPEED_TRAPS` in `sim/speed-traps.ts`.
- **Title**: `index.html` (`<title>`, `.boot-title`, the `meta` lines). The descriptions there promise live multiplayer and the `og:` and `twitter:` lines point at the original's address and picture: change the words, and remove those lines or fill in your own. The look of the panels: `src/styles/`.

## How the code is laid out

`sim/` is the whole game without pictures: a fixed step of 1/120 second, no `Math.random`, no Three.js. `src/main.ts` loads and wires everything, `src/frame-loop.ts` runs each frame, `src/sim-events.ts` turns what happened into sound, sparks and texts. `src/world/` draws the town and the cars, `src/character/` the people, `src/hud/` the panels, `src/render/` light and weather. `net/` is the multiplayer client. `AGENTS.md` has the house rules, and `test/rules.test.ts` enforces them: no comments in code, no `any`, no `!`, at most 800 lines a file.

## Keep it working

- **Paths stay relative** (`models/...`, never `/models/...`): the game runs from a subfolder. No requests to other servers.
- **No multiplayer server and no camera in a remix.** Without the five edits the game still starts, but waits for a server it does not get and asks another address for extra files.
- **No storage** on the arcade: use `readStorage` and `writeStorage` from `src/page.ts`, which fail quietly. Cash and rank start fresh with each visit.
- **Phones**: the game needs a keyboard and a mouse and has no touch controls. Say so in your listing.
- **Looks unused, is needed**: `src/qa-bridge.ts` (test hooks), `licenses/` and `public/fonts/`.

## Check your remix

1. `npm test` and `npm run build` pass. `test/remix.test.ts` checks that this guide still fits the code. If you rebuild much more than it describes, delete that test.
2. `npm run preview`, open the page with the sound off. After loading you sit in the car on Main Street. Drive with `W A S D`, press `F` to step out, click once to catch the mouse, then click to shoot. A shot makes the armed locals near you angry. Fight until you are eliminated and come back. The pill at the top says SOLO, and the browser console shows no errors.
3. For a script, start Chromium with `--mute-audio` and open the page with `?qa=1`. The game is ready when `document.body.dataset.scene` is `shown`. Then `__coastlineQA.placePlayerOnFoot(9.5, 0.1, 146)` puts you next to a local on Main Street, near x = 13.5, z = 150. `__coastlineQA.setCamera({ x: 11.5, y: 1.6, z: 153.5 }, { x: 13.5, y: 1.3, z: 150.4 })` looks at them and `__coastlineQA.clearCamera()` ends that. Without a graphics card loading takes one to three minutes and WebGL warnings about a sampler type are normal. The game runs in slow motion, so wait for things to happen instead of counting seconds.
4. Get the uploader outside the repository and let it check the zip:

```bash
curl -o ../openwebarcade.mjs https://openwebarcade.com/cli/openwebarcade.mjs
node ../openwebarcade.mjs check ../coastline-remix.zip
```

## Credit

`LICENSE` (MIT) and every copyright line stay as they are. `ASSETS.md` names the authors of the models, pictures and sounds, some under licences that ask for credit, so both files go into the build (the `cp` line above). Add your own name next to them, for example as a new line in `README.md`, not in their place.
