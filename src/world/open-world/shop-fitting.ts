import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const HARDWARE = {
  brass: 0xd7ad66, black: 0x282829, rubber: 0x27272a, chrome: 0xc3c2b8, frame: 0x67bbb6,
  leather: 0x9f552d, oak: 0x67402b, tread: 0x8d8175,
  spokeCount: 16, radius: 0.342, wheelbase: 1.06, hub: 0.22, base: 0.139, spokes: 0x96968e, sidewall: 0xe6cea1, wicker: 0xc38c52, cane: 0x764126,
  pull: 0.078, rail: 0.147, plate: 0.136,
  tubeSides: 6, detailSides: 4,
  threshold: { size: [1, 0.026, 0.19], at: [0, 0.068, 0.208], ribs: 4, tread: [0.975, 0.006, 0.018], y: 0.083, start: 0.168, step: 0.036 },
  hinge: { centres: [0.406, 1.08, 1.96], centre: -0.469, half: 0.057, radius: 0.014, tabs: [-0.492, -0.444], size: [0.032, 0.087, 0.012] },
  handle: { size: [0.058, 0.58, 0.018], x: 0.461, y: 1.08, mounts: [0.86, 1.3], spacer: 0.013, depth: 0.018, collar: 0.026, low: 0.807, high: 1.353, radius: 0.019, sides: 10 },
  key: { x: 0.46, y: 0.692, depth: 0.009, radius: 0.023, slot: [0.006, 0.018, 0.004], offset: 0.010 },
  plinth: { base: [1.92, 0.13, 0.45], cap: [1.92, 0.009, 0.46] },
  wheel: { segments: 32, tyre: 0.022, stripe: 0.015, tan: 0.316, bead: 0.009, rim: 0.301, axle: 0.054, barrel: 0.023,
    flange: 0.019, spokeEnd: 0.303, wire: 0.0025, wireSides: 3, shadow: [0.096, 0.002, 0.051], contactSegments: 10 },
  guard: { rear: [3.27, 0.22], front: [2.59, 0.84], radius: 0.363, edge: 0.011, segments: 24, stretch: 2.7,
    axle: 0.035, end: [0.357, 0.057, 0.015], stay: 0.005 },
  tubing: { crank: [-0.105, -0.052], seat: [-0.235, 0.464], head: [0.363, 0.478], crown: [0.417, 0.33],
    stem: 0.023, top: 0.022, diagonal: 0.028, neck: 0.029, badge: [-0.175, -0.075, 0.002],
    rear: 0.043, stay: 0.012, bottom: 0.014, front: 0.042, fork: 0.015, stand: [0.05, 0.06, 0.118, 0.011] },
  drive: { throw: [0.121, 0.099, 0.087], arm: 0.013, pedal: [0.077, 0.018, 0.071], offset: 0.066,
    chainFront: 0.089, chainRear: 0.044, link: 0.005, shaft: 0.09, radius: 0.023, chainring: [0.088, 0.012, 22], cog: [0.045, 0.01, 14] },
  rack: { axle: 0.048, strut: [-0.679, 0.402, 0.052], brace: 0.008, end: -0.739, clamp: [-0.219, 0.395, 0.021], rail: 0.009,
    deck: [0.38, 0.019, 0.126], centre: [-0.54, 0.409], light: [0.025, 0.036, 0.064], tail: [-0.738, 0.396], reflector: 0xc83823 },
  basket: { axle: 0.049, support: [0.644, 0.401, 0.065], wire: 0.006, strap: [0.454, 0.529, 0.054], tie: [0.579, 0.529, 0.074], band: 0.012,
    x: 0.627, y: 0.407, rows: 9, radius: 0.128, flare: 0.005, pitch: 0.022, sides: 12, aspect: 0.83,
    floor: [0.121, 0.009, 0.398], rim: [0.166, 0.011, 0.591], segments: 16 },
  saddle: { post: -0.26, lift: 0.115, stem: 0.016, seat: [0.13, 0.032, 0.075], x: -0.245, sides: 12 },
  bars: { base: 0.324, height: 0.58, stem: 0.015, x: 0.449, neck: 0.017, half: 0.145,
    end: [0.369, 0.616, 0.216], grip: 0.021, curve: [0.575, 0.521, 0.068], length: 7, cable: 0.003 },
  price: { size: [0.194, 0.108, 0.019], at: [0.675, 0.193, 0.421], stock: 0xf4e3bf,
    text: [[0.184, 0.086], [0.198, 0.086], [0.227, 0.132]], stroke: 0.007, depth: 0.002, z: 0.431 },
} as const;

type Point = readonly [number, number, number];

function pieces() {
  const parts: THREE.BufferGeometry[] = [];
  function add(g: THREE.BufferGeometry, at: Point, color: number) {
    g.translate(...at);
    const p = g.getAttribute('position');
    const colours = new Float32Array(p.count * 3);
    const paint = new THREE.Color(color);
    for (let i = 0; i < p.count; i++) paint.toArray(colours, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    parts.push(g);
  }
  function rod(a: Point, b: Point, radius: number, tint: number, segments: number = HARDWARE.tubeSides) {
    const axis = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const g = new THREE.CylinderGeometry(radius, radius, axis.length(), segments);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    add(g, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], tint);
  }
  return { add, rod, finish() {
    const mesh = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (!mesh) throw new Error('Invalid retail fitting');
    return mesh;
  } };
}

export function entryHardware() {
  const { add, rod, finish } = pieces();
  const { plate, rail, pull, brass, black, chrome, tread, threshold, hinge, handle, key } = HARDWARE;
  add(new THREE.BoxGeometry(...threshold.size), threshold.at, chrome);
  for (let i = 0; i < threshold.ribs; i++) {
    add(new THREE.BoxGeometry(...threshold.tread), [0, threshold.y, threshold.start + i * threshold.step], tread);
  }
  for (const y of hinge.centres) {
    rod([hinge.centre, y - hinge.half, rail], [hinge.centre, y + hinge.half, rail], hinge.radius, chrome);
    for (const u of hinge.tabs) add(new THREE.BoxGeometry(...hinge.size), [u, y, plate], brass);
  }
  add(new THREE.BoxGeometry(...handle.size), [handle.x, handle.y, plate], black);
  for (const y of handle.mounts) {
    rod([handle.x, y, plate], [handle.x, y, rail + pull], handle.spacer, chrome);
    rod([handle.x, y, plate], [handle.x, y, rail + handle.depth], handle.collar, brass);
  }
  rod([handle.x, handle.low, rail + pull], [handle.x, handle.high, rail + pull], handle.radius, brass, handle.sides);
  rod([key.x, key.y, plate], [key.x, key.y, rail + key.depth], key.radius, chrome, handle.sides);
  add(new THREE.BoxGeometry(...key.slot), [key.x, key.y, rail + key.offset], black);
  return finish();
}

export function bicycleDisplay() {
  const d = HARDWARE;
  const { wheel, guard, tubing, drive, rack, basket, saddle, bars, price, plinth, detailSides } = d;
  const { add, rod, finish } = pieces();
  const y = d.base + d.radius, z = d.hub, half = d.wheelbase / 2;
  const joint = ([x, height]: readonly [number, number]): Point => [x, y + height, z];
  const at = ([x, height, offset]: Point, side: number): Point => [x, y + height, z + side * offset];
  const ring = (x: number, level: number, pos: number, r: number, width: number, tint: number, steps: number = wheel.segments) =>
    add(new THREE.TorusGeometry(r, width, d.tubeSides, steps), [x, level, pos], tint);
  add(new THREE.BoxGeometry(...plinth.base), [0, plinth.base[1] / 2, z], d.oak);
  add(new THREE.BoxGeometry(...plinth.cap), [0, d.base - plinth.cap[1] / 2, z], d.brass);
  for (const x of [-half, half]) {
    ring(x, y, z, d.radius - wheel.tyre, wheel.tyre, d.rubber);
    ring(x, y, z + wheel.stripe, wheel.tan, wheel.bead, d.sidewall);
    const [sweep, tilt] = x < 0 ? guard.rear : guard.front;
    const mudguard = new THREE.TorusGeometry(guard.radius, guard.edge, detailSides, guard.segments, sweep);
    add(mudguard.scale(1, 1, guard.stretch).rotateZ(tilt), [x, y, z], d.frame);
    for (const side of [-1, 1]) {
      const [dx, dy, dz] = guard.end;
      rod([x, y, z + side * guard.axle], [x - dx, y - dy, z + side * dz], guard.stay, d.chrome, detailSides);
    }
    const foot = new THREE.SphereGeometry(1, wheel.contactSegments, detailSides).scale(...wheel.shadow);
    add(foot, [x, d.base, z], d.cane);
    ring(x, y, z, wheel.rim, wheel.bead, d.chrome);
    rod([x, y, z - wheel.axle], [x, y, z + wheel.axle], wheel.barrel, d.chrome);
    for (let i = 0; i < d.spokeCount; i++) {
      const a = i * Math.PI * 2 / d.spokeCount;
      const end: Point = [x + Math.sin(a) * wheel.spokeEnd, y + Math.cos(a) * wheel.spokeEnd, z];
      rod([x, y, z + (i % 2 ? wheel.flange : -wheel.flange)], end, wheel.wire, d.spokes, wheel.wireSides);
    }
  }
  const crank = joint(tubing.crank), seat = joint(tubing.seat), head = joint(tubing.head), crown = joint(tubing.crown);
  rod(crank, seat, tubing.stem, d.frame);
  rod(seat, head, tubing.top, d.frame);
  rod(crank, crown, tubing.diagonal, d.frame);
  rod(head, crown, tubing.neck, d.frame);
  const [start, end, lift] = tubing.badge;
  rod([start, seat[1], z], [end, seat[1] + lift, z], tubing.stem, d.brass);
  for (const side of [-1, 1]) {
    const rear: Point = [-half, y, z + side * tubing.rear];
    rod(rear, seat, tubing.stay, d.frame);
    rod(rear, crank, tubing.bottom, d.frame);
    rod(crown, [half, y, z + side * tubing.front], tubing.fork, d.frame);
    const [pivot, kick, spread, leg] = tubing.stand;
    rod([rear[0], y, z + pivot * side], [rear[0] - kick, d.base, z + spread * side], leg, d.black);
    const [dx, dy, dz] = drive.throw;
    const pedal: Point = [crank[0] + side * dx, crank[1] + side * dy, z + side * dz];
    rod([crank[0], crank[1], pedal[2]], pedal, drive.arm, d.chrome);
    add(new THREE.BoxGeometry(...drive.pedal), pedal, d.black);
    rod([crank[0], crank[1] + side * drive.chainFront, z + drive.offset], [-half, y + side * drive.chainRear, z + drive.offset], drive.link, d.black);
  }
  rod([crank[0], crank[1], z - drive.shaft], [crank[0], crank[1], z + drive.shaft], drive.radius, d.chrome);
  ring(crank[0], crank[1], z + drive.offset, drive.chainring[0], drive.chainring[1], d.chrome, drive.chainring[2]);
  ring(-half, y, z + drive.offset, drive.cog[0], drive.cog[1], d.black, drive.cog[2]);
  for (const side of [-1, 1]) {
    const top = at(rack.strut, side);
    rod([-half, y, z + side * rack.axle], top, rack.brace, d.chrome, detailSides);
    rod([rack.end, top[1], top[2]], at(rack.clamp, side), rack.rail, d.chrome, detailSides);
    rod([half, y, z + side * basket.axle], at(basket.support, side), basket.wire, d.chrome, detailSides);
    rod(at(basket.strap, side), at(basket.tie, side), basket.band, d.leather, detailSides);
  }
  add(new THREE.BoxGeometry(...rack.deck), joint(rack.centre), d.oak);
  add(new THREE.BoxGeometry(...rack.light), joint(rack.tail), rack.reflector);
  for (let i = 0; i < basket.rows; i++) {
    const r = basket.radius + i * basket.flare;
    const hoop = new THREE.CylinderGeometry(r, r - basket.flare, basket.pitch, basket.sides, 1, true);
    add(hoop.scale(basket.aspect, 1, 1), [basket.x, y + basket.y + i * basket.pitch, z], i % 2 ? d.wicker : d.cane);
  }
  const [base, thickness, floor] = basket.floor, [radius, lip, rim] = basket.rim;
  add(new THREE.CylinderGeometry(base, base, thickness, basket.sides).scale(basket.aspect, 1, 1), [basket.x, y + floor, z], d.oak);
  const edge = new THREE.TorusGeometry(radius, lip, detailSides, basket.segments).rotateX(Math.PI / 2);
  add(edge.scale(basket.aspect, 1, 1), [basket.x, y + rim, z], d.wicker);
  rod(seat, [saddle.post, seat[1] + saddle.lift, z], saddle.stem, d.chrome);
  add(new THREE.SphereGeometry(1, saddle.sides, d.tubeSides).scale(...saddle.seat), [saddle.x, seat[1] + saddle.lift, z], d.leather);
  const stem: Point = [bars.base, y + bars.height, z];
  rod(head, stem, bars.stem, d.chrome);
  rod(stem, [bars.x, stem[1], z], bars.neck, d.chrome);
  rod([bars.x, stem[1], z - bars.half], [bars.x, stem[1], z + bars.half], bars.stem, d.chrome);
  for (const side of [-1, 1]) {
    const end: Point = [bars.x, stem[1], z + side * bars.half];
    rod(end, at(bars.end, side), bars.grip, d.leather);
    const cable = new THREE.CatmullRomCurve3([new THREE.Vector3(...end), new THREE.Vector3(...at(bars.curve, side)), new THREE.Vector3(...crown)]);
    add(new THREE.TubeGeometry(cable, bars.length, bars.cable, detailSides), [0, 0, 0], d.black);
  }
  add(new THREE.BoxGeometry(...price.size), price.at, price.stock);
  for (const [level, width] of price.text) {
    add(new THREE.BoxGeometry(width, price.stroke, price.depth), [price.at[0], level, price.z], d.black);
  }
  const geo = finish();
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, -1, -1);
  return geo;
}
