import * as THREE from 'three';

type MutableDataHolder = { data?: unknown };

const cancelPendingRelease = new WeakMap<THREE.Texture, () => void>();

export function textureUploadCacheKey(texture: THREE.Texture): string {
  const wrapR = 'wrapR' in texture ? Number(Reflect.get(texture, 'wrapR')) : 0;
  return [
    texture.wrapS,
    texture.wrapT,
    wrapR,
    texture.magFilter,
    texture.minFilter,
    texture.anisotropy,
    texture.internalFormat ?? '',
    texture.format,
    texture.type,
    texture.generateMipmaps,
    texture.premultiplyAlpha,
    texture.flipY,
    texture.unpackAlignment,
    texture.colorSpace,
  ].join();
}

export function clearMipmapData(mipmaps: readonly unknown[]): void {
  for (const mip of mipmaps) {
    if (mip !== null && typeof mip === 'object' && 'data' in mip) {
      (mip as MutableDataHolder).data = null;
    }
  }
}

export function clearTextureCpuData(texture: THREE.Texture): void {
  const image: unknown = texture.image;
  if (image !== null && typeof image === 'object' && 'data' in image) {
    (image as MutableDataHolder).data = null;
  }
  clearMipmapData(texture.mipmaps);
}

export function cancelTextureRelease(texture: THREE.Texture): void {
  const cancel = cancelPendingRelease.get(texture);
  if (!cancel) return;
  cancelPendingRelease.delete(texture);
  cancel();
}

export function releaseAfterUpload<T extends THREE.Texture>(texture: T): T {
  cancelTextureRelease(texture);
  const previous = texture.onUpdate;
  let active = true;
  const handler = (uploaded: THREE.Texture): void => {
    if (!active) return;
    active = false;
    cancelPendingRelease.delete(texture);
    texture.onUpdate = previous;
    previous?.(uploaded);
    clearTextureCpuData(texture);
  };
  cancelPendingRelease.set(texture, () => {
    if (!active) return;
    active = false;
    if (texture.onUpdate === handler) texture.onUpdate = previous;
  });
  texture.onUpdate = handler;
  return texture;
}

export function releaseSharedMipmapsAfterUpload(
  textures: readonly THREE.CompressedTexture[],
  renderer?: Pick<THREE.WebGLRenderer, 'initTexture'>,
): void {
  const unique = [...new Set(textures)];
  if (unique.length === 0) return;
  const mipmaps = unique[0]?.mipmaps;
  if (!mipmaps || mipmaps.length === 0) return;
  const pending = new Set<THREE.CompressedTexture>(unique);
  const uploadedKeys = new Set<string>();
  const restore = new Map<THREE.CompressedTexture, THREE.Texture['onUpdate']>();
  let released = false;

  const complete = (texture: THREE.CompressedTexture): void => {
    if (!pending.delete(texture)) return;
    cancelPendingRelease.delete(texture);
    const previous = restore.get(texture) ?? null;
    restore.delete(texture);
    texture.onUpdate = previous;
    if (pending.size === 0 && !released) {
      released = true;
      clearMipmapData(mipmaps);
    }
  };

  for (const texture of unique) {
    cancelTextureRelease(texture);
    const previous = texture.onUpdate;
    restore.set(texture, previous);
    const handler = (uploaded: THREE.Texture): void => {
      uploadedKeys.add(textureUploadCacheKey(texture));
      complete(texture);
      previous?.(uploaded);
    };
    cancelPendingRelease.set(texture, () => {
      if (!pending.delete(texture)) return;
      restore.delete(texture);
      if (texture.onUpdate === handler) texture.onUpdate = previous;
    });
    texture.onUpdate = handler;
  }

  if (renderer) {
    const initialized: THREE.CompressedTexture[] = [];
    for (const texture of unique) {
      renderer.initTexture(texture);
      initialized.push(texture);
    }
    for (const texture of initialized) {
      if (pending.has(texture) && uploadedKeys.has(textureUploadCacheKey(texture))) {
        complete(texture);
      }
    }
  }
}

export function releaseSceneCompressedTextures(root: THREE.Object3D): void {
  const groups = new Map<unknown, THREE.CompressedTexture[]>();
  const seen = new Set<THREE.CompressedTexture>();
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const materials: readonly THREE.Material[] = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (!(value instanceof THREE.CompressedTexture) || seen.has(value) || cancelPendingRelease.has(value)) continue;
        seen.add(value);
        const firstMip = value.mipmaps[0];
        if (!firstMip) continue;
        const list = groups.get(firstMip) ?? [];
        list.push(value);
        groups.set(firstMip, list);
      }
    }
  });
  for (const group of groups.values()) {
    if (group.length === 1) {
      const single = group[0];
      if (single) releaseAfterUpload(single);
      continue;
    }
    const mipmaps = group[0]?.mipmaps;
    if (!mipmaps) continue;
    const uploaded = new Set<THREE.CompressedTexture>();
    const restore = new Map<THREE.CompressedTexture, THREE.Texture['onUpdate']>();
    let released = false;
    const finishGroup = (): void => {
      if (released) return;
      released = true;
      for (const [other, prev] of restore) {
        cancelPendingRelease.delete(other);
        other.onUpdate = prev;
      }
      restore.clear();
      clearMipmapData(mipmaps);
    };
    const allCovered = (): boolean => {
      const keys = new Set<string>();
      for (const item of uploaded) keys.add(textureUploadCacheKey(item));
      return group.every((item) => uploaded.has(item) || keys.has(textureUploadCacheKey(item)));
    };
    for (const texture of group) {
      const previous = texture.onUpdate;
      restore.set(texture, previous);
      const handler = (target: THREE.Texture): void => {
        uploaded.add(texture);
        cancelPendingRelease.delete(texture);
        restore.delete(texture);
        texture.onUpdate = previous;
        previous?.(target);
        if (allCovered()) finishGroup();
      };
      cancelPendingRelease.set(texture, () => {
        restore.delete(texture);
        if (texture.onUpdate === handler) texture.onUpdate = previous;
      });
      texture.onUpdate = handler;
    }
  }
}
