import { resolve } from 'node:path';
import { NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

export const CAR_DETAIL = {
  directory: 'public/models/traffic',
  cars: { sedan: { share: 0.2, error: 0.02 }, compact: { share: 0.25, error: 0.04 } },
  normalWeight: 0.6,
  colourWeight: 0.8,
  dropped: ['Interior'],
  leastTriangles: 24,
} as const;

type CarName = keyof typeof CAR_DETAIL.cars;

export const CAR_NAMES = ['sedan', 'compact'] as const satisfies readonly CarName[];

function reduce(primitive: Primitive, { share, error }: { readonly share: number; readonly error: number }): number {
  const indices = primitive.getIndices(), position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL'), colour = primitive.getAttribute('COLOR_0');
  if (!indices || !position || !normal) throw new Error('car primitive has no indexed positions');
  const points = new Float32Array(position.getCount() * 3), item = [0, 0, 0];
  for (let i = 0; i < position.getCount(); i++) points.set(position.getElement(i, item), i * 3);
  const stride = colour ? 6 : 3, traits = new Float32Array(position.getCount() * stride);
  for (let i = 0; i < position.getCount(); i++) {
    traits.set(normal.getElement(i, item).slice(0, 3), i * stride);
    if (colour) traits.set(colour.getElement(i, []).slice(0, 3), i * stride + 3);
  }
  const weights = Array.from({ length: stride }, (_, i) => i < 3 ? CAR_DETAIL.normalWeight : CAR_DETAIL.colourWeight);
  const source = Uint32Array.from({ length: indices.getCount() }, (_, i) => indices.getScalar(i));
  const target = Math.max(CAR_DETAIL.leastTriangles, Math.floor(source.length / 3 * share)) * 3;
  const [simple] = MeshoptSimplifier.simplifyWithAttributes(source, points, 3, traits, stride, weights, null, Math.min(target, source.length), error, ['Prune']);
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
  const document = await io.read(resolve(CAR_DETAIL.directory, `${name}.glb`)), root = document.getRoot();
  let triangles = 0;
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      if ((CAR_DETAIL.dropped as readonly string[]).includes(primitive.getMaterial()?.getName() ?? '')) primitive.dispose();
      else triangles += reduce(primitive, CAR_DETAIL.cars[name]);
    }
  }
  for (const texture of root.listTextures()) texture.dispose();
  for (const accessor of root.listAccessors()) if (accessor.listParents().every((parent) => parent === root)) accessor.dispose();
  for (const extension of root.listExtensionsUsed()) if (extension.extensionName !== 'EXT_meshopt_compression') extension.dispose();
  await io.write(resolve(CAR_DETAIL.directory, `${name}-far.glb`), document);
  return triangles;
}

if (process.argv[1] === import.meta.filename) for (const name of CAR_NAMES) console.log(name, await simplifyCar(name), 'triangles');
