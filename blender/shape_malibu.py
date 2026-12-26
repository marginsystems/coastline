import argparse
import hashlib
import math
from pathlib import Path

import numpy as np
import rasterio
from scipy.ndimage import map_coordinates, gaussian_filter

TILE = 'USGS_13_n35w119.tif'
SHA256 = '28fb065b1f33a57bee117377c65558e004488b97d5c61ec4f13c763b9b837afb'
ORIGIN = (-118.708, 34.022)
METRES = (92370.0, 110924.0)
COLUMNS, ROWS = 2560, 480
INNER, OUTER = 2200.0, 16400.0
ARC = math.radians(230)
QUANTUM = 0.5
SUN = np.array((0.956, 0.29, 0.098))
SUN /= np.linalg.norm(SUN)


def fade(a, b, value):
    t = np.clip((value - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def angles():
    return np.linspace(-ARC / 2, ARC / 2, COLUMNS + 1)


def distances():
    return np.geomspace(INNER, OUTER, ROWS + 1)[:, None]


def terrain(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA256:
        raise ValueError(f'Expected the archived {TILE} source')
    theta = angles()
    azimuth = theta * (0.94 - 0.24 * (theta / (ARC / 2)) ** 2)
    radius = distances()
    east = np.sin(azimuth) * radius
    north = np.cos(azimuth) * radius
    longitude = ORIGIN[0] + east / METRES[0]
    latitude = ORIGIN[1] + north / METRES[1]
    with rasterio.open(path) as dem:
        if dem.crs.to_epsg() != 4269:
            raise ValueError('Expected a geographic NAD83 DEM')
        transform = dem.transform
        y = (latitude - transform.f) / transform.e - 0.5
        x = (longitude - transform.c) / transform.a - 0.5
        margin = 8
        x0, y0 = math.floor(x.min()) - margin, math.floor(y.min()) - margin
        x1, y1 = math.ceil(x.max()) + margin, math.ceil(y.max()) + margin
        if x0 < 0 or y0 < 0 or x1 > dem.width or y1 > dem.height:
            raise ValueError('Relief outside the source tile')
        tile = dem.read(1, window=((y0, y1), (x0, x1)))
        tile[tile == dem.nodata] = 0
        if not np.isfinite(tile).all() or np.any(tile < -50):
            raise ValueError('Incomplete relief')
        sample = [y - y0, x - x0]
        height = map_coordinates(tile, sample, order=1)
        for level, metres in enumerate((5300, 11000)):
            lower = map_coordinates(gaussian_filter(tile, 0.72 * 2 ** level), sample, order=1)
            height += (lower - height) * fade(metres * 0.64, metres * 1.37, radius)
    headlands = 1 - fade(1.52, ARC / 2, abs(theta))
    apron = fade(INNER, INNER + 1270, radius)
    high = np.maximum(0.0, height) * 1.60
    high *= headlands * apron
    high -= 32 * (1 - headlands * apron)
    high -= (high + 32) * fade(OUTER - 980, OUTER, radius)
    return np.rint(high / QUANTUM).astype(np.int16)


def horizon(metres, sign):
    phi = (np.arange(COLUMNS // 2) + 0.5) * ARC / (COLUMNS // 2) - ARC / 2
    radius = np.geomspace(INNER, OUTER, ROWS + 1)
    r = np.sqrt(radius[2::2] * radius[:-2:2])[:, None]
    x, z = np.sin(phi) * r, -np.cos(phi) * r
    base = metres[1::2, 1::2]
    slope = np.zeros_like(base)
    for step in np.geomspace(26, 5900, 46):
        east = x + step * SUN[0] * sign
        south = z + step * SUN[2]
        col = COLUMNS * (0.5 + np.arctan2(east, -south) / ARC)
        row = ROWS * np.log(np.hypot(east, south) / INNER) / np.log(OUTER / INNER)
        block = map_coordinates(metres, [row, col], order=1, mode='constant', cval=-32)
        np.maximum(slope, (block - base - 1.25) / step, out=slope)
    return slope / np.sqrt(1 + slope ** 2)


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    heights = terrain(args.source)
    metres = heights * QUANTUM
    east = horizon(metres, 1)
    west = horizon(metres, -1)
    np.savez(args.output, heights=heights, quantum=QUANTUM, east=east, west=west,
             angle=angles(), radius=distances(), source=SHA256, origin=ORIGIN)
    print('Summit in metres', metres.max(), 'skyline angles', np.degrees(np.arctan(np.percentile(np.max(metres / distances(), axis=0), [5, 25, 50, 75, 98]))))
    print('Sun visibility', [(direction < SUN[1]).mean() for direction in [east, west]])


if __name__ == '__main__':
    run()
