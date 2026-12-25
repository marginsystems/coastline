type Scalar = (...inputs: number[]) => number;

const BUILT_IN: Readonly<Record<string, Scalar>> = {
  min: Math.min,
  max: Math.max,
  floor: Math.floor,
  sin: Math.sin,
  sqrt: Math.sqrt,
  log2: Math.log2,
  tan: Math.tan,
  atan: Math.atan,
  exp2: (value = 0) => 2 ** value,
  fract: (value = 0) => value - Math.floor(value),
  mod: (value = 0, size = 1) => value - size * Math.floor(value / size),
  smoothstep: (low = 0, high = 1, value = 0) => {
    const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
    return t * t * (3 - 2 * t);
  },
};

const HEADER = /float (\w+)\(([^)]*)\) \{/g;

export function shaderScalars(source: string): (name: string) => Scalar {
  const names = [...source.matchAll(HEADER)].map((found) => found[1] ?? '');
  const script = source.replace(HEADER, (_, name: string, inputs: string) => `function ${name}(${inputs.replaceAll('float ', '')}) {`);
  const scalars: Record<string, Scalar> = new Function(...Object.keys(BUILT_IN), `${script}\nreturn { ${names.join(', ')} };`)(...Object.values(BUILT_IN));
  return (name) => {
    const scalar = scalars[name];
    if (!scalar) throw new Error(`the shader has no ${name}`);
    return scalar;
  };
}
