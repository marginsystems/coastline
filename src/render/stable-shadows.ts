const PCF_2D = 'float getShadow( sampler2DShadow shadowMap,';
const NEXT_FILTER = '#elif defined( SHADOWMAP_TYPE_VSM )';
const ROTATION = 'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;';
const STABLE_ROTATION = 'const float phi = 0.47;';
const MIX_SHADOW = 'return mix( 1.0, shadow, shadowIntensity );';
const FADE = 0.09;

export function stableShadowReceivers(chunk: string): string {
  const start = chunk.indexOf(PCF_2D);
  const end = chunk.indexOf(NEXT_FILTER, start);
  const pcf = chunk.slice(start, end);
  if (start < 0 || end < 0) {
    throw new Error('the 2D PCF shadow shader no longer has the expected filter');
  }
  if (pcf.includes(STABLE_ROTATION)) return chunk;
  if (!pcf.includes(ROTATION) || !pcf.includes(MIX_SHADOW)) {
    throw new Error('the 2D PCF shadow filter no longer has the expected sample rotation and result');
  }
  const stable = pcf.replace(ROTATION, STABLE_ROTATION).replace(MIX_SHADOW, `vec2 margin = min( shadowCoord.xy, vec2( 1.0 ) - shadowCoord.xy );
			float coverage = smoothstep( 0.0, ${FADE}, min( margin.x, margin.y ) );
			return mix( 1.0, shadow, shadowIntensity * coverage );`);
  return chunk.slice(0, start) + stable + chunk.slice(end);
}
