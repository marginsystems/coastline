import { RELIEF_UNIFORM } from '../render/relief.ts';
import { PIXEL_STRIPE } from '../render/pixel-stripe.ts';
import { ROOF_DECK, ROOF_DECK_GLSL } from './roof-deck.ts';
import { WALL_WETNESS } from './open-world/wall-wetness.ts';
import * as THREE from 'three';
import { BUILDING_SUN_SHADER, buildingSunSource, buildingSunUniforms } from '../render/building-sun.ts';
import { towerFacadeStyle, TOWER_FACADES } from '../../sim/world/building-facade.ts';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';
import { locate, sampleAt, type Track } from '../../sim/track.ts';
import { boxes, type BoxPlacement } from './coast/ribbon.ts';
import { between, seededRandom, type Random } from './random.ts';
import { loadDecodedTexture, surfaceMaps, surfaceUrl, tiledTexture } from './surfaces.ts';
import { bannerTexture } from './textures.ts';
import { FAR_WINDOWS, FAR_WINDOW_GLSL } from './far-window-lights.ts';
import { WINDOW_ACTIVITY_GLSL } from './window-activity.ts';
import { TOWER_BALCONY } from './open-world/tower-balconies.ts';

export const SKYLINE = {
  contourCells: 8,
  towers: 230,
  centre: [-10, 70],
  innerRadius: 440,
  outerRadius: 900,
  trackClearance: 125,
  facadeTileMetres: 2.1,
  streetSpacing: 64,
  maxStreetBlocks: 36,
  streetSetback: [18, 52],
  streetWidth: [18, 30],
  streetDepth: [12, 20],
  streetHeight: [9, 26],
  streetPadding: 7,
  roofHousing: [5.2, 1.95, 4.4],
  canopySize: [6.4, 0.34, 2.34],
  canopyHeight: 3.4,
  roofTin: 0x686b68,
  litShare: 0.15,
  officeFloorBoost: 1.9,
  officeShare: 0.45,
  darkFloorShare: 0.42,
  litClustering: 0.6,
  coolOffice: [0.3, 0.72],
  wall: [0.013, 0.014, 0.018],
  wallSpread: 0.7,
  glass: [0.012, 0.017, 0.027],
  streetGlow: [0.06, 0.038, 0.018],
  streetGlowMetres: 30,
  windowGain: 1.05,
  crownGain: 1,
  crownMetres: 1.8,
  crownColours: [[0.5, 0.45, 0.36], [0.32, 0.36, 0.44], [0.6, 0.42, 0.22], [0.14, 0.14, 0.15], [0.14, 0.14, 0.15]],
  beaconColour: [3.2, 0.25, 0.2],
  beaconMetres: 3,
  spireMetres: 3,
  setbackShare: 0.72,
  topShare: 0.5,
  spireShare: 0.35,
  billboards: 12,
  billboardSize: [34, 13],
  billboardGain: 2.6,
  billboardWords: ['KALDERA', 'RAINLINE', 'NOVA', 'DRIFT 24H'],
} as const;

export interface TowerBox {
  readonly x: number;
  readonly z: number;
  readonly base: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly yaw: number;
  readonly seed: number;
  readonly facadeForm?: number;
  readonly finish?: number;
  readonly punched?: boolean;
  readonly occupied?: boolean;
  readonly crown: readonly [number, number, number];
}

export const PUNCHED_FACADE = { module: [3.4, 3.25], opening: [0.27, 0.3, 0.8, 0], pierEvery: 3, dropout: 0.12, sideDropout: 0.3 } as const;

interface TowerBake {
  readonly tile: number;
  readonly guard: number;
  readonly filename: string;
  readonly columns: number;
  readonly size: number;
}

const TOWER_VERTEX = `#include <common>
#include <fog_pars_vertex>
attribute float aSeed; attribute vec3 aCrown; attribute float aStreet; attribute float aStyle; attribute vec2 aWindowModule; attribute vec4 aOpening; attribute float aPunched;
varying vec2 vWindow; flat varying float vSeed; varying float vRoof; varying float vRise; varying float vBelowTop; varying float vAboveBase; varying vec3 vCrown;
varying vec2 vCladding; varying float vStreet; varying float vFaceLight;
varying vec4 vOpening; flat varying float vFacadeStyle;
varying float vPunched; varying float vSide; varying vec3 vToCamera; varying vec3 vNormalWorld; varying vec4 vDeck;
#ifdef MALIBU_TOWERS
attribute vec2 aBuilding;
varying vec2 vTowerBake; flat varying vec2 vTowerCells; flat varying vec2 vBuilding; varying vec3 vTowerWorld; flat varying vec3 vTowerBalcony;
uniform vec4 uTowerGrid;
#endif
void main(){
  vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vec2 face = abs(normal.x) > 0.5 ? size.zy : size.xy;
  vec2 cells = max(vec2(1.0), floor(0.5 + face / aWindowModule));
  vWindow = uv * cells;
  #ifdef MALIBU_TOWERS
    float faceIndex = abs(normal.x) > 0.5 ? step(normal.x, 0.0)
      : abs(normal.y) > 0.5 ? 2.0 + step(normal.y, 0.0) : 4.0 + step(normal.z, 0.0);
    float tile = float(gl_InstanceID) * 6.0 + faceIndex;
    vec2 corner = vec2(mod(tile, uTowerGrid.x), floor(tile / uTowerGrid.x)) * uTowerGrid.y;
    vTowerBake = (corner + uTowerGrid.z + uv * (uTowerGrid.y - 2.0 * uTowerGrid.z)) / uTowerGrid.w;
    vTowerCells = cells;
    vBuilding = aBuilding;
    float residential = max(1.0 - step(0.5, aStyle), step(1.5, aStyle) * (1.0 - step(2.5, aStyle)));
    float balconyOffset = mix(-${TOWER_BALCONY.offset}, ${TOWER_BALCONY.offset}, step(1.5, aStyle));
    float balconySpacing = max(${TOWER_BALCONY.minFloorSpacing.toFixed(1)}, ceil((cells.y - 1.0) / ${TOWER_BALCONY.maxRows.toFixed(1)}));
    float balconyFace = residential * step(0.5, normal.x + normal.z) * step(${TOWER_BALCONY.minHeight.toFixed(1)}, size.y);
    vTowerBalcony = vec3(0.5 + balconyOffset, balconySpacing, balconyFace);
    vTowerWorld = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
  #endif
  vOpening = aOpening;
  vPunched = aPunched;
  vSide = step(0.5, abs(normal.x));
  vFacadeStyle = aStyle;
  vCladding = uv * face / ${SKYLINE.facadeTileMetres.toFixed(2)};
  vStreet = aStreet;
  vec3 faceNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vNormalWorld = faceNormal;
  vToCamera = cameraPosition - (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
  vFaceLight = 0.76 + 0.24 * max(dot(faceNormal, vec3(-0.48, 0.79, 0.38)), 0.0);
  vRoof = abs(normal.y);
  vDeck = vec4((position.xz + 0.5) * size.xz, size.xz);
  vRise = uv.y;
  vBelowTop = (1.0 - uv.y) * size.y;
  vAboveBase = (instanceMatrix * vec4(position, 1.0)).y;
  vSeed = aSeed;
  vCrown = aCrown;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  mvPosition.xyz += viewMatrix[1].xyz * reliefLift((modelMatrix * instanceMatrix * vec4(position, 1.0)).xz);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const WARM_DIM = 'vec3(1.0, 0.6, 0.28)';
const WARM_BRIGHT = 'vec3(1.0, 0.85, 0.64)';
const COOL_OFFICE = 'vec3(0.74, 0.87, 1.0)';
const ELEVATION = {
  punched: [0.15, 0.24, 0.86, 0.68],
  terrace: [0.11, 0.16, 0.87, 0.86],
  gallery: [0.12, 0.14, 0.92, 0.68],
  ceramic: [0.19, 0.42, 0.49],
  clay: [0.68, 0.34, 0.22],
  bronze: [0.23, 0.18, 0.16],
  coreRadius: 0.41,
  lintel: 0.08,
  slab: 0.045,
  pier: 0.068,
} as const;

const SUN_SCREEN = {
  filter: [0.29, 0.78],
  column: 0.032,
  head: 0.051,
  cap: 0.025,
  gap: 0.013,
  blind: 0.36,
  glazing: 0.75,
} as const;

const SKYLINE_WINDOW_FILTER = { cellFootprint: [0.09, 0.3] } as const;
const SKYLINE_REVEAL = { frameShade: 0.45, headShadow: 0.16, headShadowDepth: 0.5, sillLight: 1.35 } as const;

const TOWER_ROOM_GLSL = `
vec4 towerRoom(vec2 cell, float office) {
  float floorSeed = towerHash(vec2(cell.y * 3.1, vSeed * 13.0));
  float wing = floor((cell.x + floor(vSeed * 7.0)) / mix(2.0, 4.0, step(1.5, vFacadeStyle)));
  float wingSeed = towerHash(vec2(wing + vSeed * 31.0, cell.y * 1.37));
  float roomSeed = towerHash(cell + vSeed * 31.0);
  float clustered = step(towerHash(vec2(wing + vSeed * 71.0, cell.y * 2.3)), max(office, ${SKYLINE.litClustering.toFixed(2)}));
  return vec4(floorSeed, wingSeed, roomSeed, mix(roomSeed, wingSeed, clustered));
}
float towerRoomLit(vec4 room, float office) {
  float share = uLit * mix(1.0, uOfficeBoost, office * step(0.48, room.x));
  return step(1.0 - share, room.w) * step(uDarkFloors, room.x);
}
vec3 towerRoomTint(vec4 room, float office) {
  vec3 warm = mix(${WARM_DIM}, ${WARM_BRIGHT}, mix(room.z, room.y, office));
  return mix(warm, ${COOL_OFFICE}, office * mix(${SKYLINE.coolOffice[0].toFixed(2)}, ${SKYLINE.coolOffice[1].toFixed(2)}, room.x));
}`;

const TOWER_BAY_GLSL = `
struct TowerBay { float utility; float blank; float service; float utilityFloor; float screen; float door; float visited; };
#ifdef MALIBU_TOWERS
float towerBayGroup() { return 3.0 + floor(vBuilding.y * 3.0); }
float towerApartment() { return 1.0 - step(0.5, mod(vFacadeStyle, 2.0)); }
float towerRibbon() { return step(0.48, fract(vBuilding.y * 3.0 + vFacadeStyle * 0.31)); }
#endif
TowerBay towerBay(vec2 cell, float office) {
  TowerBay bay;
  bay.utilityFloor = (1.0 - step(0.5, mod(cell.y + floor(vSeed * 7.0), 7.0))) * step(5.0, cell.y);
  #ifdef MALIBU_TOWERS
    float column = cell.x + floor(vBuilding.y * 5.0), ribbon = towerRibbon();
    float core = 1.0 - step(0.5, mod(column, towerBayGroup()));
    bay.service = 1.0 - step(0.5, mod(column, 6.0));
    bay.screen = mix(core, bay.service, ribbon);
    float doorRow = step(vTowerBalcony.y, cell.y) * (1.0 - step(0.5, mod(cell.y, vTowerBalcony.y)));
    float doorSpan = abs((cell.x + 0.5) / vTowerCells.x - vTowerBalcony.x);
    float doorClearance = max(0.0, ${TOWER_BALCONY.widthShare / 2} - 0.5 / vTowerCells.x);
    bay.door = vTowerBalcony.z * doorRow * step(doorSpan, doorClearance);
    vec2 activeRoom = floor(vTowerCells * vec2(0.28 + 0.38 * vSeed, 0.39 + 0.28 * vSeed));
    vec2 activeDistance = abs(cell - activeRoom);
    bay.visited = vBuilding.x * (1.0 - step(0.5, max(activeDistance.x, activeDistance.y)));
    float open = 1.0 - max(bay.visited, bay.door);
    bay.utility = max(bay.utilityFloor * (1.0 - towerApartment()), bay.service * (1.0 - ribbon)) * (1.0 - vPunched) * open;
    bay.blank = vPunched * bay.screen * open;
  #else
    bay.service = 1.0 - step(0.5, mod(cell.x + floor(vSeed * 12.0), mix(7.0, 5.0, step(1.5, vFacadeStyle))));
    bay.screen = 0.0;
    bay.door = 0.0;
    bay.visited = 0.0;
    float column = cell.x + floor(vSeed * 5.0);
    float pier = step(${(PUNCHED_FACADE.pierEvery - 1).toFixed(1)} - 0.5, mod(column, ${PUNCHED_FACADE.pierEvery.toFixed(1)}));
    float sideGap = vSide * step(0.5, mod(column, 2.0));
    float dropped = step(1.0 - mix(${PUNCHED_FACADE.dropout}, ${PUNCHED_FACADE.sideDropout}, vSide), towerHash(cell * 1.7 + vSeed * 53.0));
    bay.utility = max(bay.utilityFloor, bay.service * mix(0.4, 1.0, office)) * (1.0 - vPunched);
    bay.blank = vPunched * max(max(mix(pier, 0.0, vSide), sideGap), dropped);
  #endif
  return bay;
}`;

const TOWER_FRAGMENT = `#include <common>
#include <fog_pars_fragment>
uniform vec3 uWall; uniform vec3 uGlass; uniform vec3 uStreetGlow; uniform float uStreetGlowMetres; uniform float uWallSpread;
uniform float uLit; uniform float uOfficeBoost; uniform float uOfficeShare; uniform float uDarkFloors; uniform float uGain; uniform float uCrownGain; uniform float uCrownMetres;
uniform sampler2D uCladding; uniform float uDaylight; uniform float uWallWet;
varying vec2 vWindow; flat varying float vSeed; varying float vRoof; varying float vRise; varying float vBelowTop; varying float vAboveBase; varying vec3 vCrown;
varying vec2 vCladding; varying float vStreet; varying float vFaceLight;
varying vec4 vOpening; flat varying float vFacadeStyle;
varying float vPunched; varying float vSide; varying vec3 vToCamera; varying vec3 vNormalWorld; varying vec4 vDeck;
#ifdef MALIBU_TOWERS
uniform sampler2D uTowerLight; uniform float uTowerLightReady; uniform float uTowerSeconds; uniform float uTowerClouds;
varying vec2 vTowerBake; flat varying vec2 vTowerCells; flat varying vec2 vBuilding; varying vec3 vTowerWorld; flat varying vec3 vTowerBalcony;
${BUILDING_SUN_SHADER}
${WINDOW_ACTIVITY_GLSL}
#endif
${PIXEL_STRIPE}
${ROOF_DECK_GLSL}
float towerHash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
${TOWER_ROOM_GLSL}
${TOWER_BAY_GLSL}
${FAR_WINDOW_GLSL}
void main(){
  vec2 cell = floor(vWindow), f = fract(vWindow);
  vec2 soft = max(fwidth(vWindow) * 1.2, vec2(0.0001));
  float officeMix = step(1.0 - uOfficeShare, towerHash(vec2(vSeed * 91.0, 3.0)));
  float office = max(officeMix * 0.65, step(0.24, vOpening.w));
  vec4 room = towerRoom(cell, office);
  float floorSeed = room.x, wingSeed = room.y, roomSeed = room.z, occupancy = room.w;
  TowerBay bay = towerBay(cell, office);
  float door = bay.door, utility = bay.utility, blank = bay.blank;
  #ifdef MALIBU_TOWERS
    float finish = vBuilding.y, apartment = towerApartment(), horizontal = towerRibbon();
  #endif
  float lit = towerRoomLit(room, office) * (1.0 - utility) * (1.0 - blank);
  vec4 opening = vOpening;
  #ifdef MALIBU_TOWERS
    if (vPunched > 0.5) opening = vec4(${ELEVATION.punched.join(', ')});
    else if (apartment > 0.5) opening = mix(vec4(${ELEVATION.terrace.join(', ')}), vec4(${ELEVATION.gallery.join(', ')}), step(1.5, vFacadeStyle));
  #endif
  float jamb = mix(opening.x, ${TOWER_BALCONY.doorJamb}, door);
  float sill = mix(opening.y, ${TOWER_BALCONY.doorSill}, door);
  float head = mix(opening.z, ${TOWER_BALCONY.doorHead}, door);
  float across = smoothstep(jamb - soft.x, jamb + soft.x, f.x) * (1.0 - smoothstep(1.0 - jamb - soft.x, 1.0 - jamb + soft.x, f.x));
  float up = smoothstep(sill - soft.y, sill + soft.y, f.y) * (1.0 - smoothstep(head - soft.y, head + soft.y, f.y));
  float inset = mix(0.085, 0.037, step(2.5, vFacadeStyle));
  float sideReveal = min(f.x, 1.0 - f.x) - jamb;
  float sillReveal = f.y - sill;
  float headReveal = head - f.y;
  float glassEdge = smoothstep(inset - soft.x, inset + soft.x, sideReveal)
    * smoothstep(inset * 0.58 - soft.y, inset * 0.58 + soft.y, min(sillReveal, headReveal));
  float pane = across * up * (1.0 - utility) * (1.0 - blank);
  float glaze = pane * glassEdge;
  float frameBand = pane * (1.0 - glassEdge) * vPunched;
  float sillLip = frameBand * (1.0 - smoothstep(inset * 0.58 - soft.y, inset * 0.58 + soft.y, sillReveal)) * vPunched;
  float headShadow = vPunched * (1.0 - smoothstep(${SKYLINE_REVEAL.headShadow.toFixed(3)} - soft.y, ${SKYLINE_REVEAL.headShadow.toFixed(3)} + soft.y, headReveal));
  float lintel = mix(1.0, ${SKYLINE_REVEAL.headShadowDepth.toFixed(2)}, headShadow);
  vec3 tint = towerRoomTint(room, office);
  float level = 0.21 + 0.92 * occupancy;
  float blindHeight = mix(0.28, 0.93, roomSeed);
  float blind = step(0.31, roomSeed) * smoothstep(blindHeight - soft.y, blindHeight + soft.y, f.y);
  float blade = 0.9 + cos(f.y * 90.0) * 0.1 * (1.0 - smoothstep(0.012, 0.048, soft.y));
  float mullion = 1.0 - stripeCoverage(abs(f.x - 0.5), 0.032, soft.x) * max(opening.w, door);
  vec3 panes = tint * lit * glaze * level * mix(1.0, 0.36 * blade, blind) * mullion * mix(0.73, 1.0, f.y) * lintel;
  float detail = 1.0 - smoothstep(${SKYLINE_WINDOW_FILTER.cellFootprint.join(', ')}, max(soft.x, soft.y));
  float facade = detail * (1.0 - vRoof);
  float lampDetail = 1.0 - smoothstep(${FAR_WINDOWS.hold.join(', ')}, max(soft.x, soft.y));
  vec3 farLight = vec3(0.0);
  if (uDaylight < 1.0 && lampDetail < 1.0) farLight = farWindows(vWindow, soft, office);
  vec3 skin = vec3(1.26, 1.12, 0.91);
  if (vFacadeStyle > 0.5) skin = vec3(0.99, 1.08, 1.12);
  if (vFacadeStyle > 1.5) skin = vec3(1.12, 1.10, 1.03);
  if (vFacadeStyle > 2.5) skin = vec3(0.82, 0.99, 1.14);
  vec3 wall = uWall * skin * (1.0 + uWallSpread * (towerHash(vec2(vSeed * 17.0, 9.0)) - 0.5)) * (1.25 - 0.5 * vRise);
  vec3 cladding = texture2D(uCladding, vCladding).rgb;
  wall *= mix(vec3(1.0), 0.48 + cladding * 1.23, mix(0.44, 0.86, vStreet)) * vFaceLight * mix(1.0, 1.8, vStreet);
  wall += uStreetGlow * exp(-max(vAboveBase, 0.0) / uStreetGlowMetres) * (1.0 - vRoof);
  float spandrel = (1.0 - smoothstep(sill - soft.y, sill + soft.y, f.y)) * (1.0 - vPunched);
  float metalPanel = max(bay.service * 0.7, bay.utilityFloor);
  float wallTone = mix(1.04, 0.56, max(spandrel * mix(0.35, 0.8, step(0.5, vFacadeStyle)), metalPanel));
  wall *= mix(1.0, wallTone, facade);
  wall *= mix(1.0, ${SKYLINE_REVEAL.frameShade.toFixed(2)}, (frameBand - sillLip) * facade);
  wall *= mix(1.0, ${SKYLINE_REVEAL.sillLight.toFixed(2)}, sillLip * facade);
  vec3 glass = uGlass * skin * (0.45 + vRise + 0.17 * floorSeed) * (1.0 - lit * 0.65) * mullion;
  glass *= mix(1.0, 0.55, blind) * lintel;
  vec3 colour = mix(wall, glass, glaze * facade) + mix(farLight, panes, lampDetail) * uGain * (1.0 - vRoof);
  float crown = (1.0 - smoothstep(uCrownMetres - 0.2, uCrownMetres + 0.2, vBelowTop)) * (1.0 - vRoof);
  colour += vCrown * uCrownGain * crown;
  if(uDaylight > 0.0) {
    vec3 stoneTint = mix(vec3(0.21, 0.23, 0.24), vec3(0.34, 0.31, 0.27), towerHash(vec2(vSeed * 19.0, 5.0)));
    float daylightFace = vFaceLight;
    #ifdef MALIBU_TOWERS
      daylightFace = 1.0;
    #endif
    vec3 dayWall = (stoneTint + cladding * 0.3) * skin * daylightFace * mix(0.84, 1.06, vRise);
    dayWall *= mix(1.0, wallTone, facade);
    dayWall *= mix(1.0, ${SKYLINE_REVEAL.frameShade.toFixed(2)}, (frameBand - sillLip) * facade);
    dayWall *= mix(1.0, ${SKYLINE_REVEAL.sillLight.toFixed(2)}, sillLip * facade);
    vec3 revealTint = dayWall * mix(0.31, 0.83, smoothstep(0.0, inset, sillReveal)) * lintel;
    vec3 sight = normalize(vToCamera);
    vec3 nWorld = normalize(vNormalWorld);
    vec3 refUp = abs(nWorld.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 faceRight = normalize(cross(refUp, nWorld));
    vec2 paneUv = clamp(vec2((f.x - jamb) / max(1.0 - 2.0 * jamb, 0.1), (f.y - sill) / max(head - sill, 0.1)), 0.0, 1.0);
    vec2 paneTilt = (paneUv - 0.5) * 0.026 + vec2(roomSeed - 0.5, floorSeed - 0.5) * 0.038;
    vec3 glassNorm = normalize(nWorld + faceRight * paneTilt.x + vec3(0.0, 1.0, 0.0) * paneTilt.y);
    vec3 reflected = reflect(-sight, glassNorm);
    float ndotv = clamp(dot(glassNorm, sight), 0.0, 1.0);
    float fresnel = 0.06 + 0.94 * pow(max(1.0 - ndotv, 0.0), 3.8);
    float reflUp = clamp(reflected.y, 0.0, 1.0);
    vec3 skyReflect = mix(vec3(0.32, 0.44, 0.56), vec3(0.06, 0.19, 0.46), pow(max(reflUp, 0.0), 0.55));
    float reflCloud = sin(dot(reflected.xz / max(reflected.y + 0.32, 0.08), vec2(2.6, 1.9)) + vSeed * 9.0) * 0.5 + 0.5;
    skyReflect = mix(skyReflect, vec3(0.72, 0.70, 0.66), smoothstep(0.55, 0.88, reflCloud) * smoothstep(0.03, 0.34, reflected.y) * 0.46);
    float reflSun = max(dot(reflected, vec3(${TOWN_SUN.map((component) => component.toFixed(6)).join(', ')})), 0.0);
    skyReflect += vec3(1.0, 0.84, 0.56) * (pow(max(reflSun, 0.0), 26.0) * 0.95 + pow(max(reflSun, 0.0), 6.0) * 0.16);
    float oppBand = smoothstep(-0.28, 0.02, reflected.y);
    float oppRun = 0.80 + 0.20 * sin(dot(reflected.xz, vec2(7.4, 5.1)) + vSeed * 12.0);
    vec3 surroundings = mix(vec3(0.04, 0.046, 0.054), vec3(0.22, 0.19, 0.15) * oppRun, oppBand);
    vec3 reflectedSky = mix(surroundings, skyReflect, smoothstep(-0.04, 0.08, reflected.y));
    vec3 interior = vec3(0.045, 0.052, 0.060) * mix(0.78, 1.22, roomSeed);
    if (abs(nWorld.y) < 0.5 && detail > 0.05) {
      vec3 ray = vec3(-dot(sight, faceRight), -sight.y, max(dot(sight, nWorld), 0.12));
      float rDepth = mix(0.95, 1.55, fract(roomSeed * 9.3));
      float rtx = abs(ray.x) > 0.0001 ? ((ray.x > 0.0 ? 1.0 : 0.0) - paneUv.x) / ray.x : 99.0;
      float rty = abs(ray.y) > 0.0001 ? ((ray.y > 0.0 ? 1.0 : 0.0) - paneUv.y) / ray.y : 99.0;
      float rtz = rDepth / ray.z;
      float rt = min(min(rtx, rty), rtz);
      vec2 rHit = clamp(paneUv + ray.xy * rt, 0.0, 1.0);
      float rZ = clamp(ray.z * rt / max(rDepth, 0.01), 0.0, 1.0);
      float rFall = mix(1.06, 0.24, pow(max(rZ, 0.0), 0.72));
      vec3 rWall = mix(vec3(0.16, 0.15, 0.13), vec3(0.11, 0.135, 0.15), office);
      if (rty <= rtx && rty <= rtz) {
        if (ray.y > 0.0) {
          vec3 ceilBase = mix(vec3(0.22, 0.21, 0.19), vec3(0.18, 0.20, 0.22), office) * rFall;
          float stripX = 1.0 - smoothstep(0.15, 0.23, abs(rHit.x - 0.5));
          float stripZ = smoothstep(0.18, 0.24, rZ) * (1.0 - smoothstep(0.72, 0.78, rZ));
          vec3 ceilLamp = mix(vec3(1.0, 0.80, 0.50), vec3(0.84, 0.92, 1.0), office);
          interior = ceilBase + ceilLamp * stripX * stripZ * mix(0.24, 0.65, max(office * 0.72, lit)) * (0.40 + 0.60 * occupancy);
        } else {
          float sunFloor = 1.0 - smoothstep(0.04, 0.45, rZ);
          interior = mix(vec3(0.09, 0.072, 0.055), vec3(0.11, 0.12, 0.13), office) * (rFall * 0.74 + sunFloor * 0.42);
        }
      } else if (rtx <= rtz) {
        interior = rWall * mix(0.70, 1.14, ray.x > 0.0 ? 1.0 : 0.0) * rFall;
      } else {
        float backArt = smoothstep(0.22, 0.26, rHit.x) * (1.0 - smoothstep(0.74, 0.78, rHit.x)) * smoothstep(0.44, 0.48, rHit.y) * (1.0 - smoothstep(0.78, 0.82, rHit.y));
        interior = rWall * rFall * 0.74;
        interior = mix(interior, vec3(0.08, 0.095, 0.115) * rFall, backArt * 0.65);
      }
      interior = mix(vec3(0.055, 0.062, 0.070), interior, detail);
    }
    vec3 blindTint = mix(vec3(0.18, 0.175, 0.16), vec3(0.24, 0.22, 0.19), floorSeed);
    interior = mix(interior, blindTint * blade * daylightFace, blind * 0.76);
    vec3 glassTint = mix(vec3(0.84, 0.92, 1.0), skin, 0.14);
    vec3 glassTone = mix(interior, reflectedSky * glassTint, clamp(0.16 + fresnel * 0.76, 0.0, 0.90));
    glassTone *= (0.76 + 0.24 * mullion) * lintel;
    vec2 footprint = soft / 1.2;
    float resolution = 1.0 - smoothstep(${SUN_SCREEN.filter.join(', ')}, max(footprint.x, footprint.y));
    float windowHalf = max(0.0, 0.5 - jamb);
    float glassHalf = max(0.0, windowHalf - inset * 0.6);
    float centreY = (head + sill) * 0.5, halfY = (head - sill) * 0.5;
    float cut = stripeCoverage(abs(f.x - 0.5), windowHalf, footprint.x)
      * stripeCoverage(abs(f.y - centreY), halfY, footprint.y);
    float faceGlass = stripeCoverage(abs(f.x - 0.5), glassHalf, footprint.x)
      * stripeCoverage(abs(f.y - centreY), halfY - inset * 0.32, footprint.y);
    float aperture = (1.0 - blank) * (1.0 - utility);
    float faceDetail = resolution * (1.0 - vRoof);
    float soffit = stripeCoverage(abs(f.y - head), ${SUN_SCREEN.head}, footprint.y);
    float sillCap = stripeCoverage(abs(f.y - sill + 0.014), ${SUN_SCREEN.cap}, footprint.y);
    float course = stripeCoverage(abs(f.y - 0.067), ${SUN_SCREEN.gap}, footprint.y);
    float jambShade = stripeCoverage(abs(f.x - jamb), ${SUN_SCREEN.column}, footprint.x);
    float joint = stripeCoverage(abs(f.x - 0.5), 0.019, footprint.x);
    float strip = stripeCoverage(abs(f.y - head + 0.14), 0.011, footprint.y);
    float ribs = max(joint * step(0.24, windowHalf), strip * step(1.5, vFacadeStyle));
    float fin = stripeCoverage(abs(f.x - 0.06), 0.044, footprint.x) * step(0.5, vFacadeStyle);
    vec3 bronze = mix(vec3(0.11, 0.085, 0.068), vec3(0.067, 0.094, 0.113), floorSeed);
    vec3 coolGlass = mix(glassTone, reflectedSky * vec3(0.17, 0.26, 0.32), ${SUN_SCREEN.blind} * (1.0 - blind * 0.65));
    coolGlass *= mix(0.70, 1.12, smoothstep(0.16, 0.94, f.y)) * mix(0.84, 1.0, roomSeed);
    float averagePane = clamp((1.0 - opening.x * 2.0) * (opening.z - opening.y) * mix(0.84, 0.51, vPunched), 0.0, 1.0);
    vec3 uniformWall = mix(dayWall, vec3(0.075, 0.098, 0.118), averagePane * (1.0 - vRoof));
    vec3 formed = dayWall * (1.0 - 0.24 * course - 0.27 * fin) * mix(0.93, 1.02, wingSeed);
    formed *= 1.0 - aperture * (soffit * 0.26 + 0.23 * jambShade * up);
    formed += sillCap * across * aperture * dayWall * 0.41;
    vec3 casing = mix(revealTint, bronze, ${SUN_SCREEN.glazing});
    #ifdef MALIBU_TOWERS
      float frame = stripeCoverage(abs(f.y - 0.5), 0.5 - ${ELEVATION.slab}, footprint.y);
      float slip = stripeCoverage(abs(f.y - head + 0.053), ${ELEVATION.lintel}, footprint.y);
      float gap = abs(f.x - 0.5);
      float column = 1.0 - stripeCoverage(gap, 0.5 - ${ELEVATION.pier}, footprint.x);
      float insetPanel = stripeCoverage(gap, ${ELEVATION.coreRadius}, footprint.x);
      float sideScreen = bay.screen * insetPanel;
      float fascia = stripeCoverage(abs(f.y - centreY), halfY + 0.054, footprint.y);
      vec3 trim = mix(vec3(${ELEVATION.ceramic.join(', ')}), vec3(${ELEVATION.clay.join(', ')}), step(0.33, finish));
      trim = mix(trim, vec3(${ELEVATION.bronze.join(', ')}), step(0.66, finish));
      float ribbon = max(horizontal, 1.0 - max(apartment, vPunched));
      float panel = mix(sideScreen, fascia * (1.0 - column * 0.27), ribbon);
      float screen = max(0.0, panel - door * 0.47);
      vec3 plaster = mix(vec3(1.17, 1.12, 0.98), vec3(0.97, 1.05, 1.12), finish);
      vec3 concrete = (vec3(0.285) + 0.35 * cladding) * plaster;
      float edge = max(column * (1.0 - ribbon), (1.0 - frame) * mix(0.26, 1.0, ribbon));
      float rebate = 1.0 - aperture * (0.49 * slip + 0.17 * jambShade * fascia);
      vec3 field = concrete * mix(vec3(1.0), trim, screen);
      field *= mix(0.95, 1.03, wingSeed) * rebate * (1.0 - 0.32 * course);
      field = mix(field, concrete * 1.13, edge * (1.0 - 0.73 * sideScreen * (1.0 - ribbon)));
      float flute = stripeCoverage(abs(fract(f.x * 8.0) - 0.5), 0.21, 8.0 * footprint.x);
      field *= 1.0 - sideScreen * (1.0 - ribbon) * (0.12 + 0.34 * mix(0.42, flute, detail));
      field += sillCap * across * aperture * concrete * 0.47;
      formed = mix(field, formed, vRoof);
      coolGlass *= mix(vec3(0.65, 0.91, 1.04), vec3(1.04, 0.97, 0.87), finish);
      coolGlass *= (1.0 - slip * 0.47) * mix(0.78, 1.04, smoothstep(0.0, 0.18, sideReveal));
      coolGlass += vec3(0.069, 0.063, 0.052) * blind * (1.0 - fresnel);
      uniformWall = mix(uniformWall, concrete * mix(vec3(1.0), trim, mix(1.0 / towerBayGroup(), 0.51, ribbon)), (1.0 - vRoof) * (1.0 - averagePane));
    #endif
    vec3 elevation = mix(formed, casing, cut * aperture);
    elevation = mix(elevation, mix(coolGlass, bronze * 0.55, ribs), faceGlass * aperture);
    vec3 dayFacade = mix(uniformWall, elevation, faceDetail);
    vec2 deckPixel = fwidth(vDeck.xy);
    if (vNormalWorld.y > 0.5) dayFacade = roofDeck(vDeck.xy, vDeck.zw, fract(vSeed), deckPixel) * mix(1.0, ${ROOF_DECK.wetShade}, uWallWet);
    #ifdef MALIBU_TOWERS
      float direct = max(dot(vNormalWorld, vec3(${TOWN_SUN.map((component) => component.toFixed(6)).join(', ')})), 0.0);
      float fallback = 0.23 + direct * 0.8;
      float light = mix(fallback, texture2D(uTowerLight, vTowerBake).r, uTowerLightReady);
      float visibility = buildingSunVisibility(vTowerWorld, vNormalWorld);
      light = mix(light, min(light, 0.23 + direct * 0.15), 1.0 - visibility);
      float contrast = mix(light, 0.55, 0.58 * uTowerClouds * uTowerClouds);
      dayFacade *= clamp(0.29 + 1.04 * contrast, 0.42, 1.33);
      if (bay.visited > 0.5) dayFacade += windowActivity(uTowerSeconds, fract(vSeed)) * glaze * facade * mix(0.35, 0.82, blind);
    #endif
    colour = mix(colour, dayFacade, uDaylight);
  }
  gl_FragColor = vec4(colour, 1.0);
  #include <fog_fragment>
}`;

export function stack(random: Random, x: number, z: number, yaw: number, height: number, width: number, depth: number): TowerBox[] {
  const seed = random();
  const crown = SKYLINE.crownColours[Math.floor(random() * SKYLINE.crownColours.length)] ?? SKYLINE.crownColours[0];
  const dark: readonly [number, number, number] = [0, 0, 0];
  const setback = random() < SKYLINE.setbackShare, top = setback && random() < SKYLINE.topShare;
  const first = setback ? height * between(random, 0.5, 0.74) : height;
  const second = top ? height * between(random, 0.82, 0.93) : height;
  const boxes: TowerBox[] = [{ x, z, base: 0, width, depth, height: first, yaw, seed, crown: setback ? crown : dark }];
  if (setback) boxes.push({ x, z, base: first, width: width * 0.78, depth: depth * 0.78, height: second - first, yaw, seed: seed + 0.37, crown: top ? dark : crown });
  if (top) boxes.push({ x, z, base: second, width: width * 0.5, depth: depth * 0.5, height: height - second, yaw, seed: seed + 0.71, crown });
  return boxes;
}

export interface SkylinePlan {
  readonly boxes: TowerBox[];
  readonly streetBlocks: TowerBox[];
  readonly spires: { x: number; z: number; base: number; height: number }[];
  readonly billboards: { x: number; z: number; y: number; yaw: number }[];
}

function planStreetBlocks(track: Track): TowerBox[] {
  const random = seededRandom(173);
  const blocks: TowerBox[] = [];
  const stride = Math.max(1, Math.round(SKYLINE.streetSpacing / track.spacing));
  for (let index = Math.floor(stride / 2); index < track.samples.length && blocks.length < SKYLINE.maxStreetBlocks; index += stride) {
    const sample = sampleAt(track, index);
    const side = random() < 0.5 ? -1 : 1;
    const lateral = side * (track.wallOffset + between(random, ...SKYLINE.streetSetback));
    const x = sample.x + sample.nx * lateral, z = sample.z + sample.nz * lateral;
    const width = between(random, ...SKYLINE.streetWidth), depth = between(random, ...SKYLINE.streetDepth);
    const radius = Math.hypot(width, depth) / 2;
    if (Math.abs(locate(track, x, z, null).lateral) < track.wallOffset + radius) continue;
    if (blocks.some((block) => Math.hypot(block.x - x, block.z - z) < Math.hypot(block.width, block.depth) / 2 + radius + SKYLINE.streetPadding)) continue;
    const yaw = Math.atan2(-side * sample.nx, -side * sample.nz);
    const height = between(random, ...SKYLINE.streetHeight);
    blocks.push({ x, z, width, depth, yaw, height, base: 0, seed: random(), crown: [0, 0, 0] });
  }
  return blocks;
}

export function streetBuildingOccupies(blocks: readonly TowerBox[], x: number, z: number): boolean {
  return blocks.some((block) => {
    const dx = x - block.x, dz = z - block.z;
    const cos = Math.cos(block.yaw), sin = Math.sin(block.yaw);
    return Math.abs(dx * cos - dz * sin) < block.width / 2 + SKYLINE.streetPadding
      && Math.abs(dx * sin + dz * cos) < block.depth / 2 + SKYLINE.streetPadding;
  });
}

export function planSkyline(track: Track): SkylinePlan {
  const random = seededRandom(97);
  const plan: SkylinePlan = { boxes: [], streetBlocks: planStreetBlocks(track), spires: [], billboards: [] };
  let towers = 0;
  for (let attempt = 0; attempt < SKYLINE.towers * 8 && towers < SKYLINE.towers; attempt++) {
    const angle = random() * Math.PI * 2;
    const far = random();
    const radius = SKYLINE.innerRadius + (SKYLINE.outerRadius - SKYLINE.innerRadius) * far;
    const x = SKYLINE.centre[0] + Math.cos(angle) * radius, z = SKYLINE.centre[1] + Math.sin(angle) * radius;
    if (Math.abs(locate(track, x, z, null).lateral) < SKYLINE.trackClearance) continue;
    const height = between(random, 45, 115) + far * between(random, 20, 200);
    const width = between(random, 24, 48), depth = between(random, 24, 48);
    const signed = far < 0.25 && plan.billboards.length < SKYLINE.billboards;
    const facing = Math.atan2(SKYLINE.centre[0] - x, SKYLINE.centre[1] - z);
    const yaw = signed ? facing : random() * Math.PI;
    plan.boxes.push(...stack(random, x, z, yaw, height, width, depth));
    if (signed) plan.billboards.push({ x: x + Math.sin(facing) * (depth / 2 + 0.8), z: z + Math.cos(facing) * (depth / 2 + 0.8), y: Math.min(height * 0.5, 46), yaw: facing });
    if (height > 150 && random() < SKYLINE.spireShare) plan.spires.push({ x, z, base: height, height: between(random, 18, 44) });
    towers++;
  }
  return plan;
}

export function buildSkyline(plan: SkylinePlan, bake?: TowerBake): THREE.Group {
  const group = new THREE.Group();
  const lightReady = { value: 0 };
  const light = bake ? loadDecodedTexture(bake.filename, () => { lightReady.value = 1; }) : null;
  if (light) light.anisotropy = 4;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uRelief: RELIEF_UNIFORM,
      uWall: { value: new THREE.Vector3(...SKYLINE.wall) }, uLit: { value: SKYLINE.litShare }, uDarkFloors: { value: SKYLINE.darkFloorShare },
      uGain: { value: SKYLINE.windowGain }, uCrownGain: { value: SKYLINE.crownGain }, uCrownMetres: { value: SKYLINE.crownMetres },
      uGlass: { value: new THREE.Vector3(...SKYLINE.glass) }, uStreetGlow: { value: new THREE.Vector3(...SKYLINE.streetGlow) }, uStreetGlowMetres: { value: SKYLINE.streetGlowMetres },
      uWallSpread: { value: SKYLINE.wallSpread }, uOfficeBoost: { value: SKYLINE.officeFloorBoost }, uOfficeShare: { value: SKYLINE.officeShare },
      uCladding: { value: tiledTexture(surfaceUrl('facade', 'diff'), true, 1, 1) },
      uDaylight: { value: bake ? 1 : 0 }, uWallWet: WALL_WETNESS,
      ...(bake ? {
        ...buildingSunUniforms,
        uTowerGrid: { value: new THREE.Vector4(bake.columns, bake.tile, bake.guard, bake.size) },
        uTowerLight: { value: light }, uTowerLightReady: lightReady,
        uTowerSeconds: { value: 0 }, uTowerClouds: { value: 0 },
      } : {}),
    },
    defines: bake ? { MALIBU_TOWERS: 1 } : {},
    vertexShader: TOWER_VERTEX,
    fragmentShader: TOWER_FRAGMENT,
    fog: true,
  });
  const geometry = new THREE.BoxGeometry(1, 1, 1, SKYLINE.contourCells, 1, SKYLINE.contourCells);
  const buildings = [...plan.boxes, ...plan.streetBlocks];
  const seeds = new Float32Array(buildings.length), crowns = new Float32Array(buildings.length * 3), street = new Float32Array(buildings.length);
  const styles = new Float32Array(buildings.length), modules = new Float32Array(buildings.length * 2), openings = new Float32Array(buildings.length * 4);
  const punched = new Float32Array(buildings.length), identity = bake ? new Float32Array(buildings.length * 2) : null;
  const towers = new THREE.InstancedMesh(geometry, material, buildings.length);
  towers.name = 'Skyline facades';
  towers.castShadow = Boolean(bake);
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  buildings.forEach((box, i) => {
    rotation.setFromAxisAngle(up, box.yaw);
    towers.setMatrixAt(i, matrix.compose(position.set(box.x, box.base + box.height / 2, box.z), rotation, scale.set(box.width, box.height, box.depth)));
    seeds[i] = box.seed;
    crowns.set(box.crown, i * 3);
    street[i] = Number(i >= plan.boxes.length);
    const style = box.facadeForm ?? towerFacadeStyle(box.x, box.z);
    const facade = TOWER_FACADES[style] ?? TOWER_FACADES[0];
    styles[i] = style;
    modules.set(box.punched ? PUNCHED_FACADE.module : facade.module, i * 2);
    openings.set(box.punched ? PUNCHED_FACADE.opening : facade.opening, i * 4);
    punched[i] = Number(box.punched === true);
    if (identity) identity.set([Number(box.occupied === true), box.finish ?? 0], i * 2);
  });
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  geometry.setAttribute('aCrown', new THREE.InstancedBufferAttribute(crowns, 3));
  geometry.setAttribute('aStreet', new THREE.InstancedBufferAttribute(street, 1));
  geometry.setAttribute('aStyle', new THREE.InstancedBufferAttribute(styles, 1));
  geometry.setAttribute('aWindowModule', new THREE.InstancedBufferAttribute(modules, 2));
  geometry.setAttribute('aOpening', new THREE.InstancedBufferAttribute(openings, 4));
  geometry.setAttribute('aPunched', new THREE.InstancedBufferAttribute(punched, 1));
  if (identity) geometry.setAttribute('aBuilding', new THREE.InstancedBufferAttribute(identity, 2));
  towers.instanceMatrix.needsUpdate = true;
  towers.frustumCulled = false;

  const metal = new THREE.MeshBasicMaterial({ color: 0x06070c });
  const spires = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), metal, plan.spires.length);
  const beacons = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...SKYLINE.beaconColour) }), plan.spires.length);
  rotation.identity();
  plan.spires.forEach((spire, i) => {
    spires.setMatrixAt(i, matrix.compose(position.set(spire.x, spire.base + spire.height / 2, spire.z), rotation, scale.set(SKYLINE.spireMetres, spire.height, SKYLINE.spireMetres)));
    beacons.setMatrixAt(i, matrix.compose(position.set(spire.x, spire.base + spire.height + SKYLINE.beaconMetres / 2, spire.z), rotation, scale.setScalar(SKYLINE.beaconMetres)));
  });
  spires.frustumCulled = false;
  beacons.frustumCulled = false;
  group.add(bake ? buildingSunSource(towers) : towers, spires, beacons);

  const buildingDetails: BoxPlacement[] = [];
  for (const block of plan.streetBlocks) {
    const reach = block.depth / 2 + SKYLINE.canopySize[2] / 3;
    buildingDetails.push(
      { x: block.x, z: block.z, y: block.height + SKYLINE.roofHousing[1] / 2, yaw: block.yaw, size: SKYLINE.roofHousing },
      { x: block.x + Math.sin(block.yaw) * reach, z: block.z + Math.cos(block.yaw) * reach, y: SKYLINE.canopyHeight, yaw: block.yaw, size: SKYLINE.canopySize },
    );
  }
  const fittings = boxes(buildingDetails, new THREE.MeshStandardMaterial({ ...surfaceMaps('facade'), color: SKYLINE.roofTin, roughness: 0.92 }));
  fittings.receiveShadow = true;
  group.add(fittings);

  const board = new THREE.PlaneGeometry(...SKYLINE.billboardSize);
  const tints: readonly (readonly [number, number, number])[] = SKYLINE.crownColours;
  plan.billboards.forEach((billboard, i) => {
    const tint = tints[i % tints.length] ?? tints[0];
    const word = SKYLINE.billboardWords[i % SKYLINE.billboardWords.length] ?? 'RAINLINE';
    const sign = new THREE.Mesh(board, new THREE.MeshBasicMaterial({ map: bannerTexture(word), color: new THREE.Color().setRGB((tint?.[0] ?? 1) * SKYLINE.billboardGain * 0.5, (tint?.[1] ?? 1) * SKYLINE.billboardGain * 0.5, (tint?.[2] ?? 1) * SKYLINE.billboardGain * 0.5) }));
    sign.position.set(billboard.x, billboard.y, billboard.z);
    sign.rotation.y = billboard.yaw;
    group.add(sign);
  });
  return group;
}
