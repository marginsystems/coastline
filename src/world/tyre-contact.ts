import * as THREE from 'three';

const TYRE = { bulge: 0.24, rim: 0.09, spread: 1.14 } as const;

export function tyreContact(mesh: THREE.Mesh, radius: number, capacity?: number) {
  if (Array.isArray(mesh.material) || mesh.material.name !== 'Tyre') return null;
  const material = mesh.material.clone();
  mesh.material = material;
  const pressures = capacity ? new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1) : null;
  if (pressures) mesh.geometry.setAttribute('tyreDrop', pressures);
  const pressure = { value: 0 };
  const tyreRadius = { value: radius };
  material.customProgramCacheKey = () => 'tyre-contact-' + Boolean(pressures);
  material.onBeforeCompile = (shader) => {
    if (!pressures) shader.uniforms.tyreDrop = pressure;
    shader.uniforms.uTyreRadius = tyreRadius;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
uniform float uTyreRadius;
${pressures ? 'attribute' : 'uniform'} float tyreDrop;`).replace('#include <begin_vertex>', `#include <begin_vertex>
if (tyreDrop > 0.0) {
  mat3 wheel = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    wheel = wheel * mat3(instanceMatrix);
  #endif
  vec3 up = normalize(vec3(wheel[0].y, wheel[1].y, wheel[2].y));
  float height = dot(up, transformed) + uTyreRadius;
  float load = max(0.0, tyreDrop - height);
  float sidewall = max(0.0, tyreDrop * ${TYRE.spread} - height);
  transformed += up * load;
  transformed.x += clamp(transformed.x / ${TYRE.rim}, -1.0, 1.0) * sidewall * ${TYRE.bulge};
}`);
  };
  return (drop: number, index = 0) => {
    if (!pressures) pressure.value = drop;
    else if (pressures.getX(index) !== drop) {
      pressures.setX(index, drop);
      pressures.needsUpdate = true;
    }
  };
}
