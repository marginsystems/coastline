const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04,
  S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05,
  C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;
const TWO_POW_66 = 7.378697629483821e19, HALF_LN2 = 0.34657359027997264, THREE_HALVES_LN2 = 1.0397207708399179, TWO_POW_MINUS_28 = 3.725290298461914e-9;
const PIO4 = 7.85398163397448278999e-01;
const INVPIO2 = 6.36619772367581382433e-01;
const PIO2_1 = 1.57079632673412561417e+00, PIO2_1T = 6.07710050650619224932e-11;
const PIO2_2 = 6.07710050630396597660e-11, PIO2_2T = 2.02226624879595063154e-21;
const PIO2_3 = 2.02226624871116645580e-21, PIO2_3T = 8.47842766036889956997e-32;

function ksin(x: number, y: number, iy: number): number {
  const z = x * x, v = z * x, r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return iy === 0 ? x + v * (S1 + z * r) : x - ((z * (0.5 * y - v * r) - y) - v * S1);
}
function kcos(x: number, y: number): number {
  const z = x * x, r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6))))), hz = 0.5 * z, w = 1 - hz;
  return w + (((1 - w) - hz) + (z * r - x * y));
}
let Y0 = 0, Y1 = 0;
function remPio2(x: number): number {
  const n = Math.round(x * INVPIO2);
  let r = x - n * PIO2_1, w = n * PIO2_1T;
  let t = r; w = n * PIO2_2; r = t - w; w = n * PIO2_2T - ((t - r) - w);
  t = r; w = n * PIO2_3; r = t - w; w = n * PIO2_3T - ((t - r) - w);
  Y0 = r - w; Y1 = (r - Y0) - w;
  return n;
}
export function sin(x: number): number {
  if (!(x === x) || x === Infinity || x === -Infinity) return NaN;
  if (Math.abs(x) <= PIO4) return ksin(x, 0, 0);
  const n = remPio2(x) & 3;
  return n === 0 ? ksin(Y0, Y1, 1) : n === 1 ? kcos(Y0, Y1) : n === 2 ? -ksin(Y0, Y1, 1) : -kcos(Y0, Y1);
}
export function cos(x: number): number {
  if (!(x === x) || x === Infinity || x === -Infinity) return NaN;
  if (Math.abs(x) <= PIO4) return kcos(x, 0);
  const n = remPio2(x) & 3;
  return n === 0 ? kcos(Y0, Y1) : n === 1 ? -ksin(Y0, Y1, 1) : n === 2 ? -kcos(Y0, Y1) : ksin(Y0, Y1, 1);
}
export function tan(x: number): number {
  return sin(x) / cos(x);
}

const ATANHI: readonly [number, number, number, number] = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATANLO: readonly [number, number, number, number] = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
  9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
  4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02] as const;
export function atan(x: number): number {
  if (!(x === x)) return NaN;
  const neg = x < 0 || Object.is(x, -0);
  let a = Math.abs(x), id: -1 | 0 | 1 | 2 | 3;
  if (a >= TWO_POW_66) return neg ? -(ATANHI[3] + ATANLO[3]) : ATANHI[3] + ATANLO[3];
  if (a < 0.4375) { if (a < 7.450580596923828e-9) return x; id = -1; }
  else if (a < 1.1875) {
    if (a < 0.6875) { id = 0; a = (2 * a - 1) / (2 + a); } else { id = 1; a = (a - 1) / (a + 1); }
  } else if (a < 2.4375) { id = 2; a = (a - 1.5) / (1 + 1.5 * a); }
  else { id = 3; a = -1 / a; }
  const z = a * a, w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id === -1) return neg ? -(a - a * (s1 + s2)) : a - a * (s1 + s2);
  const r = ATANHI[id] - ((a * (s1 + s2) - ATANLO[id]) - a);
  return neg ? -r : r;
}
const PI = 3.1415926535897931160e+00, PI_LO = 1.2246467991473531772e-16, PI_O_2 = 1.5707963267948965580e+00;
export function atan2(y: number, x: number): number {
  if (!(x === x) || !(y === y)) return NaN;
  const yNeg = y < 0 || Object.is(y, -0), xNeg = x < 0 || Object.is(x, -0);
  if (y === 0) return xNeg ? (yNeg ? -PI : PI) : y;
  if (x === 0) return yNeg ? -PI_O_2 : PI_O_2;
  if (x === Infinity) return y === Infinity ? PI / 4 : y === -Infinity ? -PI / 4 : (yNeg ? -0 : 0);
  if (x === -Infinity) return y === Infinity ? 3 * PI / 4 : y === -Infinity ? -3 * PI / 4 : (yNeg ? -PI : PI);
  if (y === Infinity || y === -Infinity) return yNeg ? -PI_O_2 : PI_O_2;
  const z = atan(Math.abs(y / x));
  if (!xNeg) return yNeg ? -z : z;
  return yNeg ? (z - PI_LO) - PI : PI - (z - PI_LO);
}

const O_THRESHOLD = 7.09782712893383973096e+02, U_THRESHOLD = -7.45133219101941108420e+02;
const LN2HI = 6.93147180369123816490e-01, LN2LO = 1.90821492927058770002e-10, INVLN2 = 1.44269504088896338700e+00;
const P1 = 1.66666666666666019037e-01, P2 = -2.77777777770155933842e-03, P3 = 6.61375632143793436117e-05,
  P4 = -1.65339022054652515390e-06, P5 = 4.13813679705723846039e-08;
const bits = new DataView(new ArrayBuffer(8));
function twoPow(k: number): number { bits.setUint32(0, (k + 1023) << 20); bits.setUint32(4, 0); return bits.getFloat64(0); }
export function exp(x: number): number {
  if (!(x === x)) return NaN;
  if (x > O_THRESHOLD) return Infinity;
  if (x < U_THRESHOLD) return 0;
  const a = Math.abs(x), xsb = x < 0 ? 1 : 0;
  let hi = 0, lo = 0, k = 0;
  if (a > HALF_LN2) {
    if (a < THREE_HALVES_LN2) {
      hi = xsb ? x + LN2HI : x - LN2HI; lo = xsb ? -LN2LO : LN2LO; k = 1 - xsb - xsb;
    } else {
      k = Math.trunc(INVLN2 * x + (xsb ? -0.5 : 0.5));
      hi = x - k * LN2HI; lo = k * LN2LO;
    }
    x = hi - lo;
  } else if (a < TWO_POW_MINUS_28) return 1 + x;
  const t = x * x, c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - ((lo - (x * c) / (2 - c)) - hi);
  if (k >= -1021) return k > 1023 ? y * twoPow(1023) * twoPow(k - 1023) : y * twoPow(k);
  return y * twoPow(k + 1000) * twoPow(-1000);
}

export function log(x: number): number {
  if (!(x > 0)) return x === 0 ? -Infinity : NaN;
  if (x === Infinity) return Infinity;
  let m = x, e = 0;
  while (m > Math.SQRT2) { m *= 0.5; e += 1; }
  while (m < Math.SQRT1_2) { m *= 2; e -= 1; }
  const s = (m - 1) / (m + 1), s2 = s * s;
  let term = s, sum = 0;
  for (let k = 1; k <= 41; k += 2) { sum += term / k; term *= s2; }
  return 2 * sum + e * Math.LN2;
}

export function pow(base: number, exponent: number): number {
  if (exponent === 0) return 1;
  if (base === 0) return exponent > 0 ? 0 : Infinity;
  if (base < 0) return NaN;
  return exp(log(base) * exponent);
}

export function hypot(a: number, b: number, c?: number): number {
  return c === undefined ? Math.sqrt(a * a + b * b) : Math.sqrt(a * a + b * b + c * c);
}

export const M = { sin, cos, tan, atan, atan2, exp, log, pow, hypot, PI };
export default M;
