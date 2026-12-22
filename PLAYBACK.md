# Multiplayer motion

Run `npm run test:playback` with the project Node version. It exercises the client clock, compressed wire format, movement and impact ordering before replaying two synthetic traces and a sample from the Malibu citizen simulation. CI runs the same command.

## Repeat a comparison

```sh
node tools/playback-lab.ts --record scenarios.json
node tools/playback-lab.ts --city malibu.json
node tools/playback-lab.ts --replay scenarios.json
node tools/playback-lab.ts --replay malibu.json
```

The seeded generator uses 20 Hz snapshots and 18 FPS rendering for 20 seconds. Delivery takes 125 ms each way in the symmetric RTT model. Downstream jitter is uniform over ±40 ms before enforcing ordered delivery. A separate run holds one frame for another 450 ms and releases later packets in order. The first two seconds warm up the measurement. The scripted mix is 54 cars and 36 walkers on curved paths. The city sample selects 90 continuous outdoor tracks across 96 observation points. It is a stress test of movement from across town. A single player does not normally receive all these actors.

Legacy runs the existing prediction path without timestamps. Full buffers complete snapshots. Sparse adds the production change scheduler and packed wire encoder. The fixture derives aim hints from current velocity. The server uses real route and walk targets. Bytes include serialized citizen payloads before transport. The lab does not simulate GPU load, local player inputs, geometry correction, police or ambulance payloads. Contact timing and responder poses have separate tests.

All movement metrics report p95. Delta velocity is the magnitude of change between consecutive frame velocities in m/s. Sideways is the absolute component of velocity across the current heading in m/s. Error is distance in metres from the trajectory at playback time. The legacy clock is estimated as latest sample plus one frame. Live measures distance to the undelayed simulation. Curved fixtures have an analytic reference and Malibu uses linear interpolation between original ticks. Age is the difference between render and playback time. Underruns count frames beyond the latest received snapshot on buffered paths.

## Capture a session

Use `?motionDebug=1` in a local multiplayer build to enable the monitor. Save motion replay downloads up to 320 decoded packets including nearby movement and pursuit details. Keep captures private. The rolling buffer is discarded on disconnect. Reconstruct citizen and ambulance poses at a chosen FPS with the following command.

```sh
node tools/replay-capture.ts coastline-motion.json positions.json 18
```

The export starts at a full frame and stops at the last arrival. It cannot recreate AI state or compute server ground truth for missing data.

## Wire compatibility

A client advertises `motion: '1'` at join. The server sends a complete keyframe every 20 ticks. Between keyframes omitted rows retain their last sample and removals delete actors. Updates include simulation time in milliseconds and an increasing tick. Each optional intent row carries citizen ID, target X and Z, and route ID or -1 for walking. Packed rows use observer-relative centimetres and fixed-width binary values inside a base64 JSON field. Unrepresentable batches retain numeric lists. Legacy clients still receive complete lists. Old servers providing pursuit sequences use their 50 ms sequence clock, and other untimed packets use legacy handling.

## Inspect one citizen

Join multiplayer with `?motionDebug=1`. Select a citizen by ID. The server column is the most recent received X/Z in metres. Rendered is the remote actor after local movement and geometry adjustments. Gap includes intentional interpolation delay. A dash means no recent render sample. A speed below 0.15 m/s is classified as stopped. More than 1.2 seconds since that citizen's last row is stale, even if other actors are updating. Neither label diagnoses why a driver stopped.

Prediction error compares the previous sample extrapolated to the incoming simulation timestamp against the incoming position. It skips gaps beyond the controller's coast horizon. The counter shows misses of at least 0.5 m versus eligible predictions during this actor's presence. It measures forecast quality, not visible snaps. City data counts accepted raw citizen JSON over the last second before transport compression. The selected citizen's row bytes are decoded JSON, excluding hints and framing. Replay entries include packet bytes and periodic display samples with local time, playback cursor and [id, x, z] rows. No debug messages are sent upstream.

## Movement execution

The room and offline simulation use the same synchronous `CitizenMotion` interface. The schedule owns phase changes and the planner owns maneuver choice, safety constraints and targets. The executor receives a route or parking plan, or a walk or stroll plan, and advances the body in place. Panic movement has priority over scheduled walking. Context and observation buffers belong to the current step and must not be retained. The optional agent hooks allow benchmarking outside the deterministic simulation. Shared rooms continue to consume snapshots. A solo grant selects the local simulation independently of this interface.

### Returning from a local collision

The driver predicts a shove while the room resolves the pileup. A matching receipt acknowledges the impulse. All cars in a connected collision keep their local motion together through the 650 ms prediction window. The return starts with their displayed velocity and limits correction acceleration. Returning cars carry the difference between the last displayed pose and the buffered pose and reduce it over subsequent frames. A second impact starts from the visible pose. Teleports reset the correction. Parked cars and ambulances use the same return calculation. Room police still resolve on the server, with velocity applied immediately and position correction swept against solids over several frames.

Rooms advertising contactVersion 1 accept two extra state entries for horizontal velocity. Older rooms continue receiving fourteen entries. The room checks speed consistency and resolves secondary contacts itself.

### Solo online rooms

A compatible client advertises cityOwner 1. A fresh room with one such player can send a private citizens packet with a positive lease epoch. Until this arrives the normal room protocol applies. During a grant the player runs local citizens, responders, parking and police. The room still owns the clock, shared props and admission. City checkpoints include active routes, transition progress, motion, damage, mood, patrols, ambulances and displaced parking. Each checkpoint has a sequence number and up to ten numeric JSON fragments. The sender targets 10 Hz and slows down for larger cities.

A second player, owner departure or checkpoint timeout ends the grant. The room resumes simulation from the last complete accepted checkpoint. When a shared room drops to one compatible client, the next grant carries a fresh epoch and a one-time seed with the live room state. Timeout and voluntary release alone never trigger an immediate re-grant. Joining during a collision can still require a correction up to the checkpoint age plus network latency.

### Multiplayer driver contacts

Clients advertise contacts 1. Only a room confirming localContacts enables driver reports. The driver solves connected impacts at the simulation step. Other human cars constrain the pileup, with direct player bumps handled by the existing ram code. A report carries the latest solved motion per vehicle as [kind, id, x, z, yaw, vx, vz, yawRate]. Kinds 0, 2, 3 and 4 identify moving citizens, cruisers, ambulances and parking respectively. Each report carries at most 24 bodies. Unsent results expire after 350 ms.

The room validates the sequence, driver state, range, chain proximity and vehicle identity. The first accepted writer gets 300 ms per vehicle to avoid simultaneous corrections. The room continues ordinary NPC motion and secondary collisions, omitting duplicate player solves. Other players see the results on their existing playback clock. The local driver may still need to reconcile competing hits. Older rooms use the previous protocol.
