import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Accessor, Buffer as GltfBuffer, Document, Material, Mesh, Node } from '@gltf-transform/core';
import { modelIO } from './encode-models.ts';

const DEFAULT_VEHICLES = ['gt4rs', 'gts911', 'vantage', 'gt', 'suv', 'supercar'] as const;

function resolveBlenderBin(): string {
  if (process.env['BLENDER_BIN']) return process.env['BLENDER_BIN'];
  const macApp = '/Applications/Blender.app/Contents/MacOS/Blender';
  return existsSync(macApp) ? macApp : 'blender';
}

function runBlender(bin: string, args: readonly string[]): Promise<void> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const line of text.split('\n')) {
        if (line.startsWith('Split ')) process.stdout.write(`${line}\n`);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', rejectRun);
    child.on('exit', (code) => {
      if (code === 0) resolveRun();
      else rejectRun(new Error(`Blender exited with ${code}:\n${stderr.slice(-1500)}`));
    });
  });
}

function copyAccessor(dstDoc: Document, src: Accessor, buffer: GltfBuffer): Accessor {
  const arr = src.getArray();
  if (!arr) throw new Error(`Accessor ${src.getName()} has no typed array`);
  const copy = dstDoc.createAccessor(src.getName())
    .setType(src.getType())
    .setNormalized(src.getNormalized())
    .setArray(arr.slice())
    .setBuffer(buffer);
  return copy;
}

function copyMeshWithOriginalMaterials(
  dstDoc: Document,
  srcMesh: Mesh,
  meshName: string,
  matByName: ReadonlyMap<string, Material>,
  fallbackMat: Material,
  buffer: GltfBuffer,
): Mesh {
  const outMesh = dstDoc.createMesh(meshName);
  for (const srcPrim of srcMesh.listPrimitives()) {
    const outPrim = dstDoc.createPrimitive().setMode(srcPrim.getMode());
    const srcMatName = srcPrim.getMaterial()?.getName() ?? '';
    const dstMat = matByName.get(srcMatName) ?? matByName.get(srcMatName.replace(/\.\d{3}$/, '')) ?? fallbackMat;
    outPrim.setMaterial(dstMat);
    const srcIdx = srcPrim.getIndices();
    if (srcIdx) outPrim.setIndices(copyAccessor(dstDoc, srcIdx, buffer));
    for (const semantic of srcPrim.listSemantics()) {
      const srcAttr = srcPrim.getAttribute(semantic);
      if (srcAttr) outPrim.setAttribute(semantic, copyAccessor(dstDoc, srcAttr, buffer));
    }
    outMesh.addPrimitive(outPrim);
  }
  return outMesh;
}

function disposeMeshAndAccessors(mesh: Mesh): void {
  const accessors = new Set<Accessor>();
  for (const prim of mesh.listPrimitives()) {
    const idx = prim.getIndices();
    if (idx) accessors.add(idx);
    for (const attr of prim.listAttributes()) accessors.add(attr);
    prim.dispose();
  }
  mesh.dispose();
  for (const acc of accessors) {
    if (acc.listParents().every((parent) => parent.propertyType === 'Root')) acc.dispose();
  }
}

function findNode(doc: Document, name: string): Node | null {
  return doc.getRoot().listNodes().find((node) => node.getName() === name) ?? null;
}

export async function applyDoorToVehicleGlb(
  name: string,
  glbPath: string,
  blenderBin: string,
  scriptPath: string,
  previewDir: string | null,
): Promise<void> {
  const io = await modelIO();
  const work = await mkdtemp(join(tmpdir(), `vehicle-door-${name}-`));
  try {
    const geomDoc = await io.read(glbPath);
    for (const tex of geomDoc.getRoot().listTextures()) tex.dispose();
    for (const ext of geomDoc.getRoot().listExtensionsUsed()) {
      if (ext.extensionName === 'KHR_texture_basisu' || ext.extensionName === 'EXT_meshopt_compression') ext.dispose();
    }
    const geomIn = join(work, `${name}_in.glb`);
    const splitOut = join(work, `${name}_split.glb`);
    await io.write(geomIn, geomDoc);

    const blenderArgs = [
      '--background',
      '--python',
      scriptPath,
      '--',
      name,
      geomIn,
      splitOut,
      ...(previewDir ? [previewDir] : []),
    ];
    await runBlender(blenderBin, blenderArgs);

    const origDoc = await io.read(glbPath);
    const splitDoc = await io.read(splitOut);
    const scene = origDoc.getRoot().getDefaultScene() ?? origDoc.getRoot().listScenes()[0];
    if (!scene) throw new Error(`No scene in ${glbPath}`);
    const buffer = origDoc.getRoot().listBuffers()[0] ?? origDoc.createBuffer();

    const matByName = new Map<string, Material>();
    for (const mat of origDoc.getRoot().listMaterials()) {
      if (mat.getName()) matByName.set(mat.getName(), mat);
    }
    const fallbackMat = origDoc.getRoot().listMaterials()[0];
    if (!fallbackMat) throw new Error(`No materials in ${glbPath}`);

    const splitBodyNode = findNode(splitDoc, 'Body');
    const splitPivotNode = findNode(splitDoc, 'DriverDoorPivot');
    const splitDoorNode = findNode(splitDoc, 'DriverDoor');
    const splitBodyMesh = splitBodyNode?.getMesh() ?? null;
    const splitDoorMesh = splitDoorNode?.getMesh() ?? null;
    if (!splitBodyMesh || !splitPivotNode || !splitDoorMesh) {
      throw new Error(`Split GLB missing Body/DriverDoorPivot/DriverDoor for ${name}`);
    }

    const origBodyNode = findNode(origDoc, 'Body');
    if (!origBodyNode) throw new Error(`Original GLB missing Body node for ${name}`);
    const oldBodyMesh = origBodyNode.getMesh();
    const newBodyMesh = copyMeshWithOriginalMaterials(origDoc, splitBodyMesh, 'Body', matByName, fallbackMat, buffer);
    origBodyNode.setMesh(newBodyMesh);
    if (oldBodyMesh) disposeMeshAndAccessors(oldBodyMesh);

    const oldDoorNode = findNode(origDoc, 'DriverDoor');
    if (oldDoorNode) {
      const oldDoorMesh = oldDoorNode.getMesh();
      oldDoorNode.dispose();
      if (oldDoorMesh) disposeMeshAndAccessors(oldDoorMesh);
    }
    const oldPivotNode = findNode(origDoc, 'DriverDoorPivot');
    if (oldPivotNode) oldPivotNode.dispose();

    const newDoorMesh = copyMeshWithOriginalMaterials(origDoc, splitDoorMesh, 'DriverDoor', matByName, fallbackMat, buffer);
    const newPivotNode = origDoc.createNode('DriverDoorPivot').setTranslation(splitPivotNode.getTranslation());
    const newDoorNode = origDoc.createNode('DriverDoor')
      .setTranslation(splitDoorNode.getTranslation())
      .setMesh(newDoorMesh);
    newPivotNode.addChild(newDoorNode);
    scene.addChild(newPivotNode);

    await io.write(glbPath, origDoc);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let previewDir: string | null = null;
  const targets: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const nextArg = args[i + 1];
    if (arg === '--preview' && nextArg) {
      previewDir = resolve(nextArg);
      i++;
    } else if (arg) {
      targets.push(arg);
    }
  }
  const names = targets.length > 0 ? targets : [...DEFAULT_VEHICLES];
  const blenderBin = resolveBlenderBin();
  const scriptPath = resolve('blender/add_vehicle_doors.py');
  for (const name of names) {
    const glbPath = resolve('public/models/vehicles', `${name}.glb`);
    await applyDoorToVehicleGlb(name, glbPath, blenderBin, scriptPath, previewDir);
    process.stdout.write(`Updated ${glbPath}\n`);
  }
}

if (process.argv[1] === import.meta.filename) await main();
