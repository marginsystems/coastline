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
