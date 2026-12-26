import argparse
import gzip
import json
import struct
import sys
from pathlib import Path

import numpy as np

OPEN_SKY_PERCENTILES = (85, 98)


def open_sky_reference(field):
    upward = field[:, 1] + field[:, 3]
    low, high = np.percentile(upward, OPEN_SKY_PERCENTILES)
    open_points = field[(upward >= low) & (upward <= high)]
    reference = np.mean(open_points, axis=0, dtype='d')
    if not np.isfinite(reference).all() or reference[1] <= 0 or np.min(reference[3:]) <= 0:
        raise ValueError('Missing open-sky reference')
    return reference.tolist()


def limits(fields):
    peak = np.max([[
        np.max(np.abs(field[:, :3])), np.max(field[:, 3]), np.max(field[:, 4:7])
    ] for field in fields], axis=0)
    if not np.isfinite(peak).all() or np.min(peak) <= 0:
        raise ValueError('Invalid probe energy')
    return np.ceil(peak.astype('d') * 100) / 100


def encode(field, ranges):
    layer = field.copy()
    layer[:, :3] *= 127 / ranges[0]
    layer[:, :3] += 128
    layer[:, 3] *= 255 / ranges[1]
    layer[:, 4:7] *= 255 / ranges[2]
    codes = np.rint(layer)
    if not np.isfinite(codes).all() or np.any(codes < 0) or np.any(codes > 255):
        raise ValueError('Probe outside RGBA8 range')
    channels = codes.astype('uint8').T.copy()
    channels[4] -= channels[5]
    channels[6] -= channels[5]
    return np.diff(channels, axis=1, prepend=np.zeros_like(channels[:, :1]))


def pack(capture, output):
    with np.load(capture) as data:
        header = json.loads(str(data['header']))
        fields = [data['level' + str(i)] for i in range(len(header['heights']))]
        selected, solid, floor = data['selected'], data['solid'], data['floor']
    if len(fields) != 4 or selected.sum() != header['count'] or np.any(selected & solid):
        raise ValueError('Invalid sampling mask')
    confidence = np.packbits(np.concatenate([selected, solid]), axis=0, bitorder='little')
    scales = [limits([pair[channel] for pair in fields]) for channel in (0, 1)]
    header['ranges'] = [scale.tolist() for scale in scales]
    header['openSky'] = open_sky_reference(fields[1][0])
    header['floorRange'] = 85
    if floor.max() > header['floorRange'] or floor.min() < 0:
        raise ValueError('Terrain outside the encoded range')
    table = json.dumps(header, separators=(',', ':')).encode()
    with output.open('wb') as target, gzip.GzipFile(filename='', fileobj=target, mode='wb', mtime=0) as stream:
        stream.write(struct.pack('<I', len(table)))
        stream.write(table)
        stream.write(confidence.tobytes())
        stream.write(np.rint(floor * 255 / header['floorRange']).astype('uint8').tobytes())
        for i, pair in enumerate(fields):
            if pair.shape != (2, int(selected[i].sum()), 7):
                raise ValueError('Incomplete capture')
            for field, scale in zip(pair, scales):
                stream.write(encode(field, scale).tobytes())
    print(table.decode(), output.stat().st_size)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('capture', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    pack(args.capture, args.output)
