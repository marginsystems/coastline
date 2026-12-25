import { resolve } from 'node:path';
import { NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier, type SimplifierFlags } from 'meshoptimizer';

interface CarPlan {
  readonly directory: string;
  readonly share: number;
  readonly leastTriangles: number;
  readonly error: number;
  readonly normalWeight: number;
  readonly inMetres: boolean;
  readonly flags: readonly SimplifierFlags[];
  readonly dropped: readonly string[];
  readonly whole: readonly string[];
  readonly merged: Readonly<Record<string, string>>;
}

const STREET = { share: 0, leastTriangles: 2, normalWeight: 0.05, inMetres: true, flags: ['Prune', 'Permissive'] } as const;

export const CAR_DETAIL = {
  colourWeight: 0.8,
  cars: {
    sedan: { ...STREET, directory: 'public/models/traffic', error: 0.015, dropped: ['Interior'], whole: [], merged: {} },
    compact: {
      directory: 'public/models/traffic', share: 0.25, leastTriangles: 24, error: 0.04, normalWeight: 0.6, inMetres: false, flags: ['Prune'],
      dropped: ['Interior'], whole: [], merged: {},
    },
    car: {
      ...STREET, directory: 'public/models', error: 0.018,
      dropped: ['Leather', 'CargoCarpet', 'CargoLampLens', 'Caliper', 'Decal', 'Emblem', 'Marker', 'PlateLamp', 'RearReflector'],
      whole: ['CarbonSpoiler'],
      merged: { Accent: 'Chrome', Disc: 'Rim', BrakeRotor: 'Rim', BrakeLens: 'Trim', PanelGap: 'Trim' },
    },
  } satisfies Record<string, CarPlan>,
} as const;

export type CarName = keyof typeof CAR_DETAIL.cars;

export const CAR_NAMES = ['sedan', 'compact', 'car'] as const satisfies readonly CarName[];

function reduce(primitive: Primitive, plan: CarPlan): number {
  const indices = primitive.getIndices(), position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL'), colour = primitive.getAttribute('COLOR_0');
  if (!indices || !position || !normal) throw new Error('car primitive has no indexed positions');
  const points = new Float32Array(position.getCount() * 3), item = [0, 0, 0];
  for (let i = 0; i < position.getCount(); i++) points.set(position.getElement(i, item), i * 3);
  const stride = colour ? 6 : 3, traits = new Float32Array(position.getCount() * stride);
  for (let i = 0; i < position.getCount(); i++) {
    traits.set(normal.getElement(i, item).slice(0, 3), i * stride);
    if (colour) traits.set(colour.getElement(i, []).slice(0, 3), i * stride + 3);
  }
  const size = plan.inMetres ? MeshoptSimplifier.getScale(points, 3) : 1;
  const weights = Array.from({ length: stride }, (_, i) => i < 3 ? plan.normalWeight / size : CAR_DETAIL.colourWeight);
  const source = Uint32Array.from({ length: indices.getCount() }, (_, i) => indices.getScalar(i));
  const target = Math.max(plan.leastTriangles, Math.floor(source.length / 3 * plan.share)) * 3;
  const [simple] = MeshoptSimplifier.simplifyWithAttributes(source, points, 3, traits, stride, weights, null, Math.min(target, source.length), plan.error / size, [...plan.flags]);
  const kept = new Map<number, number>(), order: number[] = [];
  const packed = new Uint16Array(simple.length);
  simple.forEach((vertex, i) => {
    let at = kept.get(vertex);
    if (at === undefined) {
      at = order.length;
      kept.set(vertex, at);
      order.push(vertex);
    }
    packed[i] = at;
  });
  for (const semantic of primitive.listSemantics()) {
    const attribute = primitive.getAttribute(semantic);
    if (!attribute) continue;
    const values: number[] = [], element: number[] = [];
    for (const vertex of order) values.push(...attribute.getElement(vertex, element).slice(0, attribute.getElementSize()));
    primitive.setAttribute(semantic, attribute.clone().setNormalized(false).setArray(new Float32Array(values)));
  }
  primitive.setIndices(indices.clone().setArray(packed));
  return packed.length / 3;
}

export async function simplifyCar(name: CarName): Promise<number> {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const plan: CarPlan = CAR_DETAIL.cars[name], document = await io.read(resolve(plan.directory, `${name}.glb`)), root = document.getRoot();
  const materials = new Map(root.listMaterials().map((material) => [material.getName(), material]));
  let triangles = 0;
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const material = primitive.getMaterial()?.getName() ?? '', whole = (primitive.getIndices()?.getCount() ?? 0) / 3;
      const kept = plan.dropped.includes(material) ? 0 : plan.whole.includes(material) ? whole : reduce(primitive, plan);
      if (kept === 0) primitive.dispose();
      else primitive.setMaterial(materials.get(plan.merged[material] ?? material) ?? null);
      triangles += kept;
    }
  }
  for (const texture of root.listTextures()) texture.dispose();
  for (const accessor of root.listAccessors()) if (accessor.listParents().every((parent) => parent === root)) accessor.dispose();
  for (const extension of root.listExtensionsUsed()) if (extension.extensionName !== 'EXT_meshopt_compression') extension.dispose();
  await io.write(resolve(plan.directory, `${name}-far.glb`), document);
  return triangles;
}

if (process.argv[1] === import.meta.filename) for (const name of CAR_NAMES) console.log(name, await simplifyCar(name), 'triangles');
