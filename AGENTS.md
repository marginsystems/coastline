# Coastline

Open-source coastal open-world driving and third-person battle royale on Three.js, deterministic Rapier, and TypeScript. Combines Rainline's Malibu driving world with GG No Re No QQ's third-person movement, combat, bots, and authoritative multiplayer.

## Code comments

Do not write comments in code. No block comments, no line comments, no JSDoc, no docstrings used as comments, no TODO notes. Names, types, and tests carry the meaning. `test/rules.test.ts` enforces this.

## Types

All code is strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`). Do not add `.js` files. Do not use `any`, `@ts-ignore`, `@ts-expect-error`, or non-null `!`. Prefer discriminated unions over string tags with optional fields.

## Tests

Name every test file after the file it tests, in the same directory: `foo.ts` is tested by `foo.test.ts`. Everything in `sim/` is pure TypeScript with no Three.js, no DOM, no wall clock, and no `Math.random`, using `sim/dmath.ts` for determinism.

## Tuning values

Every tuning constant lives in a named `as const` object at the top of its file. Keep source files under 800 lines.

## Motion

User-visible HUD transitions animate with spring easings from `src/ui-spring.ts` (`--spring-snappy`, `--spring-smooth`, `--spring-bouncy`).

## Assets

This repository is MIT open source. Every file under `public/` must be CC0, CC BY 4.0 with credit, SIL OFL, or own work, and listed in `ASSETS.md`. `test/assets.test.ts` verifies this on every test run. Optional private audio overlays live in git-ignored `public/local/` via `src/local-assets.ts`.

## Character animation

Read [ANIMATION.md](ANIMATION.md) before changing any rig, clip, character controller, interaction or animation pipeline. Primary human movement must use real capture or professionally authored skeletal clips. Never generate locomotion cycles, redirect a forward clip's joints to fake other directions, or fill missing performances with procedural poses. Use code for selection, blending and limited secondary corrections. Preserve provenance and add tests that validate independent source performances. Playtest the actual game in installed Chrome, muted before launch, and review visual evidence before reporting animation quality.
