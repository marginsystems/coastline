import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, SkinnedMesh, Vector3 } from 'three';
import { createPlayerState } from '../../sim/player.ts';
import { WARD } from '../../sim/world/hospital.ts';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { CharacterRig } from './character-view.ts';

const ROOM = {
  x: 46, z: 275, pillowX: -0.79, pillowHalfWidth: 0.22, pillowHalfDepth: 0.375,
  pillowHeight: 0.042, blanketStart: 0.77, blanketHeight: 0.05,
} as const;

function bedding(x: number, z: number) {
  const across = x - ROOM.x, depth = Math.abs(z - ROOM.z - WARD.bedZ);
  if (Math.abs(across) > WARD.bedWidth / 2 || depth > WARD.bedDepth / 2) return WARD.floor;
  const pillow = Math.abs(across - ROOM.pillowX) < ROOM.pillowHalfWidth && depth < ROOM.pillowHalfDepth;
  return WARD.floor + WARD.mattress + (pillow ? ROOM.pillowHeight : across > ROOM.blanketStart ? ROOM.blanketHeight : 0);
}

test('waking up clears the pillow, mattress, folded sheet and floor and settles without an extra step', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  for (const hz of [22, 30, 60]) {
    const rig = new CharacterRig(assets, new Scene());
    const player = createPlayerState(ROOM.x, WARD.floor, ROOM.z + WARD.standZ);
    const meshes: SkinnedMesh[] = [];
    rig.root.traverseVisible(mesh => {
      if (mesh instanceof SkinnedMesh && (hz === 30 || mesh.name === 'Footwear')) meshes.push(mesh);
    });
    assert.ok(meshes.some(m => m.name === 'Footwear'));
    const joints = ['head', 'handL', 'handR', 'hips', 'shinL', 'shinR', 'footL', 'footR'].map(name => {
      const bone = rig.root.getObjectByName('DEF-' + name);
      assert.ok(bone);
      return { name, bone, previous: new Vector3(), planted: new Vector3() };
    });
    const point = new Vector3();
    for (let i = 0; i < hz * (WARD.seconds + 0.18); i++) {
      player.recovery = Math.max(0, WARD.seconds - i / hz);
      rig.update({
        dt: 1 / hz, player, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0, ads: false,
        reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground: (x, _y, z) => bedding(x, z),
      });
      rig.root.updateMatrixWorld(true);
      for (const { name, bone, previous, planted } of joints) {
        bone.getWorldPosition(point);
        const delta = point.distanceTo(previous);
        assert.ok(!i || delta * hz < 4.2, [hz, i, name, delta].join(' '));
        if (name.startsWith('foot') && player.recovery < WARD.seconds * 0.37) {
          if (!planted.lengthSq()) planted.copy(point);
          assert.ok(point.distanceTo(planted) < 0.005, [hz, i, name].join(' '));
        }
        previous.copy(point);
      }
      for (const mesh of meshes) {
        let low = Infinity;
        for (let j = 0; j < mesh.geometry.getAttribute('position').count; j++) {
          mesh.getVertexPosition(j, point).applyMatrix4(mesh.matrixWorld);
          low = Math.min(low, point.y - bedding(point.x, point.z));
        }
        assert.ok(low >= -0.003, [hz, i, mesh.name, low].join(' '));
        if (mesh.name === 'Footwear' && player.recovery < WARD.seconds * 0.37) assert.ok(low < 0.009);
      }
    }
  }
});
