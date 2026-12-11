import * as THREE from 'three';
import { stepSpring, UI_SPRINGS, type SpringState } from '../ui-spring.ts';

export const NAME_TAGS = {
  lift: 1.9,
  fullUntil: 60,
  goneAt: 180,
  edge: 1.15,
  farScale: 0.8,
  removeBelow: 0.01,
  behindCamZ: -0.05,
} as const;

export interface NameTagView {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly wanted: boolean;
}

export interface NameTags {
  readonly element: HTMLElement;
  update(views: readonly NameTagView[], camera: THREE.Camera, dt: number): void;
}

interface Tag {
  readonly element: HTMLElement;
  readonly fade: SpringState;
  seen: boolean;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

export function reachFor(distance: number): number {
  return 1 - clamp01((distance - NAME_TAGS.fullUntil) / (NAME_TAGS.goneAt - NAME_TAGS.fullUntil));
}

export function scaleFor(distance: number): number {
  return NAME_TAGS.farScale + (1 - NAME_TAGS.farScale) * reachFor(distance);
}

export function createNameTags(): NameTags {
  const element = document.createElement('div');
  element.className = 'name-tags';
  const tags = new Map<string, Tag>();
  const point = new THREE.Vector3(), eye = new THREE.Vector3(), camLocal = new THREE.Vector3();

  const show = (tag: Tag): void => {
    tag.element.style.opacity = clamp01(tag.fade.x).toFixed(3);
  };

  return {
    element,
    update(views, camera, dt) {
      for (const tag of tags.values()) tag.seen = false;
      const width = element.clientWidth, height = element.clientHeight;
      camera.getWorldPosition(eye);
      for (const view of views) {
        let tag = tags.get(view.id);
        if (!tag) {
          const label = document.createElement('div');
          label.className = 'name-tag';
          element.append(label);
          tag = { element: label, fade: { x: 0, v: 0 }, seen: true };
          tags.set(view.id, tag);
        }
        tag.seen = true;
        if (tag.element.textContent !== view.name) tag.element.textContent = view.name;
        tag.element.classList.toggle('name-tag-wanted', view.wanted);
        point.set(view.x, view.y + NAME_TAGS.lift, view.z);
        const distance = point.distanceTo(eye);
        camLocal.copy(point).applyMatrix4(camera.matrixWorldInverse);
        point.project(camera);
        const onScreen = camLocal.z < NAME_TAGS.behindCamZ && Math.abs(point.z) < 1 && Math.abs(point.x) < NAME_TAGS.edge && Math.abs(point.y) < NAME_TAGS.edge;
        stepSpring(tag.fade, onScreen ? reachFor(distance) : 0, UI_SPRINGS.smooth, dt);
        show(tag);
        if (onScreen && tag.fade.x >= NAME_TAGS.removeBelow) {
          const scale = scaleFor(distance);
          tag.element.style.transform = `translate(${(((point.x + 1) / 2) * width).toFixed(1)}px, ${(((1 - point.y) / 2) * height).toFixed(1)}px) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
        }
      }
      for (const [id, tag] of tags) {
        if (tag.seen) continue;
        stepSpring(tag.fade, 0, UI_SPRINGS.smooth, dt);
        show(tag);
        if (tag.fade.x >= NAME_TAGS.removeBelow) continue;
        tag.element.remove();
        tags.delete(id);
      }
    },
  };
}
