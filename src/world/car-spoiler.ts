import { Mesh, type Material, type Object3D } from 'three';

export const CARBON_SPOILER_MATERIAL = 'CarbonSpoiler';

export function carbonSpoilerFinish(hatch: Object3D | undefined, stock: Material | undefined): (fitted: boolean) => void {
  const blades: { mesh: Mesh; carbon: Material }[] = [];
  if (stock) hatch?.traverse((object) => {
    if (object instanceof Mesh && !Array.isArray(object.material) && object.material.name === CARBON_SPOILER_MATERIAL) {
      blades.push({ mesh: object, carbon: object.material });
    }
  });
  const apply = (fitted: boolean): void => {
    if (!stock) return;
    for (const { mesh, carbon } of blades) mesh.material = fitted ? carbon : stock;
  };
  apply(false);
  return apply;
}
