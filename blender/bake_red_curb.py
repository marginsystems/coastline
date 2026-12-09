import bpy, sys
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:]
out = args[0]
WIDTH, LENGTH = 256, 1024
FRESH = np.array([0.26, 0.022, 0.02])
FADED = np.array([0.38, 0.11, 0.095])
CONCRETE = np.array([0.36, 0.35, 0.32])
GRIME = np.array([0.07, 0.06, 0.05])
RUBBER = np.array([0.06, 0.06, 0.06])


def periodic_noise(shape, cells, seed):
    local = np.random.default_rng(seed)
    grid = local.random((cells[0], cells[1]))
    ys = np.linspace(0, cells[0], shape[0], endpoint=False)
    xs = np.linspace(0, cells[1], shape[1], endpoint=False)
    y0, x0 = np.floor(ys).astype(int), np.floor(xs).astype(int)
    fy, fx = ys - y0, xs - x0
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    y1, x1 = (y0 + 1) % cells[0], (x0 + 1) % cells[1]
    a, b = grid[y0][:, x0], grid[y0][:, x1]
    c, d = grid[y1][:, x0], grid[y1][:, x1]
    top = a + (b - a) * fx[None, :]
    bottom = c + (d - c) * fx[None, :]
    return top + (bottom - top) * fy[:, None]


def fbm(cells, seed, octaves=4):
    total, weight, norm = np.zeros((LENGTH, WIDTH)), 1.0, 0.0
    for octave in range(octaves):
        total += weight * periodic_noise((LENGTH, WIDTH), (cells[0] * 2 ** octave, cells[1] * 2 ** octave), seed + octave)
        norm += weight
        weight *= 0.5
    return total / norm


across = np.broadcast_to(((np.arange(WIDTH) + 0.5) / WIDTH)[None, :], (LENGTH, WIDTH))
fade = np.clip(0.35 + 0.5 * across + 0.4 * (fbm((6, 2), 11) - 0.5), 0, 1)
paint = FRESH + (FADED - FRESH) * fade[:, :, None]
paint = paint * (0.9 + 0.2 * fbm((180, 40), 17, 2))[:, :, None]
older = np.clip((fbm((10, 3), 23) - 0.58) / 0.06, 0, 1)
paint = paint + (FADED * 0.95 - paint) * (older * 0.6)[:, :, None]
arris = np.exp(-((across - 0.55) / 0.12) ** 2)
chips = fbm((90, 22), 31, 3) + 0.22 * arris + 0.1 * across - 0.05
bare = np.clip((chips - 0.71) / 0.025, 0, 1)
concrete = CONCRETE * (0.85 + 0.25 * fbm((300, 70), 37, 2))[:, :, None]
colour = paint + (concrete - paint) * bare[:, :, None]
low = np.clip((0.35 - across) / 0.3, 0, 1)
grime = low * (0.5 + 0.5 * fbm((20, 4), 41))
colour = colour + (GRIME - colour) * (0.75 * grime)[:, :, None]
scuff = np.clip((fbm((8, 2), 53) - 0.55) / 0.1, 0, 1) * np.exp(-((across - 0.3) / 0.1) ** 2)
colour = colour + (RUBBER - colour) * (0.7 * scuff)[:, :, None]
drip = np.clip((fbm((60, 160), 59, 2) - 0.7) / 0.08, 0, 1) * (across > 0.5)
colour = colour * (1 - 0.15 * drip)[:, :, None]
alpha = 1 - 0.85 * bare
encoded = np.where(colour <= 0.0031308, colour * 12.92, 1.055 * np.power(np.clip(colour, 0, 1), 1 / 2.4) - 0.055)
rgba = np.concatenate([encoded, alpha[:, :, None]], -1).astype(np.float32)
image = bpy.data.images.new('red-curb', WIDTH, LENGTH, alpha=True)
image.pixels.foreach_set(rgba.ravel())
image.filepath_raw = f'{out}/red-curb.png'
image.file_format = 'PNG'
image.save()
print('CURB', float(colour.mean()), float(bare.mean()))
