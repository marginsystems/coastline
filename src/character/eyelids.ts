import * as THREE from 'three';

export function createEyelids(model: THREE.Object3D) {
  const shapes: { weights: number[]; blink: number; glance?: number }[] = [];
  model.traverse((mesh) => {
    if (!(mesh instanceof THREE.SkinnedMesh)) return;
    const weights = mesh.morphTargetInfluences;
    const blink = mesh.morphTargetDictionary?.['Blink'];
    if (weights && blink !== undefined) shapes.push({ weights, blink, glance: mesh.morphTargetDictionary?.['Glance'] });
  });
  return (blink: number, look: number) => {
    for (const shape of shapes) {
      shape.weights[shape.blink] = blink;
      if (shape.glance !== undefined) shape.weights[shape.glance] = look;
    }
  };
}
