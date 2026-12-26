import argparse
import gzip
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter


def predict(heights):
    row = np.diff(heights.astype(np.int32), axis=0, prepend=0)
    delta = np.diff(row, axis=1, prepend=0)
    zigzag = np.where(delta < 0, -2 * delta - 1, delta * 2)
    if zigzag.max() > 65535:
        raise ValueError('Height residual overflow')
    return zigzag.astype(np.uint8).tobytes() + (zigzag >> 8).astype(np.uint8).tobytes()


def encode(source, bits):
    if not np.isfinite(source).all() or source.min() < 0 or source.max() > 1.000001:
        raise ValueError('Invalid terrain light range')
    levels = 2 ** bits - 1
    return np.rint(np.rint(source * levels) * (255 / levels)).astype(np.uint8).tobytes()


def pack(survey, light, source):
    if hashlib.sha256(source.read_bytes()).hexdigest() != str(light['survey_hash']):
        raise ValueError('Lighting and geometry do not match')
    height = survey['heights']
    cells = light['sky'].shape
    if height.shape != tuple(2 * n + 1 for n in cells):
        raise ValueError('Unexpected sampling grid')
    sky = gaussian_filter(light['sky'], 0.7)
    east = gaussian_filter(light['east'], 0.7)
    west = gaussian_filter(light['west'], 0.7)
    sky_scale = float(sky.max())
    bounce_scale = float(max(east.max(), west.max()))
    if sky_scale <= 0 or bounce_scale <= 0:
        raise ValueError('Missing indirect lighting')
    header = {
        'version': 1, 'width': cells[1], 'height': cells[0],
        'angle': float(survey['angle'][-1]), 'radii': survey['radius'][[0, -1], 0].tolist(),
        'quantum': float(survey['quantum']), 'origin': survey['origin'].tolist(),
        'skyScale': sky_scale, 'bounceScale': bounce_scale,
        'samples': int(light['samples']), 'bounces': int(light['bounces']),
        'blender': str(light['blender']), 'skyHash': str(light['sky_hash']),
        'sourceHash': str(survey['source']),
    }
    print(header)
    meta = json.dumps(header, separators=(',', ':')).encode()
    fields = [predict(height), encode(survey['east'], 7), encode(survey['west'], 7),
              encode(np.sqrt(east / bounce_scale), 6), encode(np.sqrt(west / bounce_scale), 6),
              encode(sky / sky_scale, 7)]
    print('Compressed bytes by channel', [len(gzip.compress(field, mtime=0)) for field in fields])
    return gzip.compress(struct.pack('<I', len(meta)) + meta + b''.join(fields), compresslevel=9, mtime=0)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('survey', type=Path)
    parser.add_argument('lighting', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    with np.load(args.survey) as data, np.load(args.lighting) as illumination:
        content = pack(data, illumination, args.survey)
    args.output.write_bytes(content)
    print(len(content), hashlib.sha256(content).hexdigest())
