import type { HumanActor } from './game.ts';
import { giveFreeroamLoadout } from './inventory.ts';
import { MOVE, placePlayerOnFoot } from './player.ts';
import type { World } from './world.ts';
import { setDoorOpen } from './world/doors.ts';
import { nearestHospital, WARD } from './world/hospital.ts';

export function recoverActor(h: HumanActor, world: World): void {
  const p = h.player, ward = nearestHospital(world.malibu.hospitals, p.x, p.z);
  const spawn = world.map.playerSpawns[0] ?? { x: 0, z: 220, yaw: 0 };
  p.hp = MOVE.maxHp;
  p.shield = 50;
  p.alive = true;
  h.respawnTimer = h.recoilPitch = h.recoilYaw = h.bloom = 0;
  h.openingChestId = null;
  giveFreeroamLoadout(h.inv);
  if (ward) {
    placePlayerOnFoot(p, ward.x, WARD.floor, ward.z + WARD.standZ, 0);
    p.recovery = WARD.seconds;
    h.inv.activeSlot = 0;
    let idx = 0;
    for (const candidate of world.malibu.hospitals.values()) {
      if (candidate === ward) {
        const doorId = world.malibu.doors.byTag.get(`hospital:${idx}`);
        if (doorId !== undefined) setDoorOpen(world.malibu.doors, doorId, true);
        break;
      }
      idx++;
    }
  } else placePlayerOnFoot(p, spawn.x, world.groundAt(spawn.x, spawn.z), spawn.z, spawn.yaw);
}
