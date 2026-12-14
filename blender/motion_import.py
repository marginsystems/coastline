import json
import math
import re
import struct
from functools import lru_cache
from pathlib import Path
import numpy as np


def quat_to_mat(q):
    q = np.asarray(q, dtype=float)
    n = np.linalg.norm(q, axis=-1, keepdims=True)
    q = q / np.maximum(n, 1e-12)
    x, y, z, w = q[..., 0], q[..., 1], q[..., 2], q[..., 3]
    out = np.empty(q.shape[:-1] + (3, 3), dtype=float)
    out[..., 0, 0] = 1 - 2 * (y * y + z * z)
    out[..., 0, 1] = 2 * (x * y - z * w)
    out[..., 0, 2] = 2 * (x * z + y * w)
    out[..., 1, 0] = 2 * (x * y + z * w)
    out[..., 1, 1] = 1 - 2 * (x * x + z * z)
    out[..., 1, 2] = 2 * (y * z - x * w)
    out[..., 2, 0] = 2 * (x * z - y * w)
    out[..., 2, 1] = 2 * (y * z + x * w)
    out[..., 2, 2] = 1 - 2 * (x * x + y * y)
    return out


def mat_to_quat(m):
    m = np.asarray(m, dtype=float)
    flat = m.reshape(-1, 3, 3)
    out = np.empty((len(flat), 4), dtype=float)
    for i, r in enumerate(flat):
        tr = r[0, 0] + r[1, 1] + r[2, 2]
        if tr > 0:
            s = math.sqrt(tr + 1.0) * 2.0
            out[i] = [(r[2, 1] - r[1, 2]) / s, (r[0, 2] - r[2, 0]) / s, (r[1, 0] - r[0, 1]) / s, 0.25 * s]
        elif r[0, 0] > r[1, 1] and r[0, 0] > r[2, 2]:
            s = math.sqrt(1.0 + r[0, 0] - r[1, 1] - r[2, 2]) * 2.0
            out[i] = [0.25 * s, (r[0, 1] + r[1, 0]) / s, (r[0, 2] + r[2, 0]) / s, (r[2, 1] - r[1, 2]) / s]
        elif r[1, 1] > r[2, 2]:
            s = math.sqrt(1.0 + r[1, 1] - r[0, 0] - r[2, 2]) * 2.0
            out[i] = [(r[0, 1] + r[1, 0]) / s, 0.25 * s, (r[1, 2] + r[2, 1]) / s, (r[0, 2] - r[2, 0]) / s]
        else:
            s = math.sqrt(1.0 + r[2, 2] - r[0, 0] - r[1, 1]) * 2.0
            out[i] = [(r[0, 2] + r[2, 0]) / s, (r[1, 2] + r[2, 1]) / s, 0.25 * s, (r[1, 0] - r[0, 1]) / s]
    out /= np.maximum(np.linalg.norm(out, axis=-1, keepdims=True), 1e-12)
    return out.reshape(m.shape[:-2] + (4,))


def rotvec_to_mat(rv):
    rv = np.asarray(rv, dtype=float)
    ang = np.linalg.norm(rv, axis=-1, keepdims=True)
    axis = rv / np.maximum(ang, 1e-12)
    half = ang * 0.5
    s = np.sin(half)
    c = np.cos(half)
    q = np.concatenate([axis * s, c], axis=-1)
    return quat_to_mat(q)


def mat_to_rotvec(m):
    q = mat_to_quat(m)
    w = np.clip(q[..., 3], -1.0, 1.0)
    sign = np.where(w < 0, -1.0, 1.0)
    q = q * sign[..., None]
    w = np.clip(q[..., 3], -1.0, 1.0)
    v = q[..., :3]
    vn = np.linalg.norm(v, axis=-1, keepdims=True)
    ang = 2.0 * np.arctan2(vn, w[..., None])
    return v * (ang / np.maximum(vn, 1e-12))


def yaw_mat(angle):
    a = np.asarray(angle, dtype=float)
    c = np.cos(a)
    s = np.sin(a)
    out = np.zeros(a.shape + (3, 3), dtype=float)
    out[..., 0, 0] = c
    out[..., 0, 2] = s
    out[..., 1, 1] = 1.0
    out[..., 2, 0] = -s
    out[..., 2, 2] = c
    return out


def euler_yxz_to_mat(rad):
    cy, sy = np.cos(rad[..., 0]), np.sin(rad[..., 0])
    cx, sx = np.cos(rad[..., 1]), np.sin(rad[..., 1])
    cz, sz = np.cos(rad[..., 2]), np.sin(rad[..., 2])
    out = np.empty(rad.shape[:-1] + (3, 3), dtype=float)
    out[..., 0, 0] = cy * cz + sy * sx * sz
    out[..., 0, 1] = -cy * sz + sy * sx * cz
    out[..., 0, 2] = sy * cx
    out[..., 1, 0] = cx * sz
    out[..., 1, 1] = cx * cz
    out[..., 1, 2] = -sx
    out[..., 2, 0] = -sy * cz + cy * sx * sz
    out[..., 2, 1] = sy * sz + cy * sx * cz
    out[..., 2, 2] = cy * cx
    return out


def mat_yaw_yxz(m):
    return np.arctan2(m[..., 0, 2], m[..., 2, 2])


def slerp_quats(ts, qs, queries):
    qs = np.asarray(qs, dtype=float)
    for i in range(1, len(qs)):
        if np.dot(qs[i], qs[i - 1]) < 0:
            qs[i] = -qs[i]
    out = np.empty((len(queries), 4), dtype=float)
    for k, t in enumerate(queries):
        tc = float(np.clip(t, ts[0], ts[-1]))
        idx = int(np.searchsorted(ts, tc, side="right")) - 1
        idx = max(0, min(len(ts) - 2, idx))
        dt = ts[idx + 1] - ts[idx]
        u = 0.0 if dt <= 1e-12 else (tc - ts[idx]) / dt
        a, b = qs[idx], qs[idx + 1]
        dot = float(np.clip(np.dot(a, b), -1.0, 1.0))
        if dot < 0.0:
            b = -b
            dot = -dot
        if dot > 0.9995:
            r = a + u * (b - a)
        else:
            th = math.acos(dot)
            st = math.sin(th)
            r = (math.sin((1.0 - u) * th) * a + math.sin(u * th) * b) / st
        out[k] = r / max(1e-12, float(np.linalg.norm(r)))
    return out


def smooth_1d(arr, sigma):
    radius = max(1, int(round(sigma * 3)))
    xs = np.arange(-radius, radius + 1, dtype=float)
    k = np.exp(-0.5 * (xs / max(1e-6, sigma)) ** 2)
    k /= k.sum()
    pad = np.pad(arr, ((radius, radius), (0, 0)), mode="edge")
    out = np.empty_like(arr, dtype=float)
    for c in range(arr.shape[1]):
        out[:, c] = np.convolve(pad[:, c], k, mode="valid")
    return out


def read(f):
    b = Path(f).read_bytes()
    l = struct.unpack_from("<I", b, 12)[0]
    doc = json.loads(b[20 : 20 + l])
    return doc, b[l + 28 :]


def gltf(f, anim=False):
    g, b = read(f)

    def get(i):
        acc = g["accessors"][i]
        view = g["bufferViews"][acc["bufferView"]]
        return (
            np.frombuffer(
                b,
                "<f4",
                count=acc["count"] * int(acc["type"][-1] if acc["type"] != "SCALAR" else "1"),
                offset=view.get("byteOffset", 0) + acc.get("byteOffset", 0),
            )
            .reshape(acc["count"], -1)
            .astype(float)
        )

    tracks = {}
    if anim:
        a = g["animations"][0]
        for tr in a["channels"]:
            s = a["samplers"][tr["sampler"]]
            tracks[(tr["target"]["node"], tr["target"]["path"])] = (
                get(s["input"]).flatten(),
                get(s["output"]),
            )
    frames = round(max((t[-1] for t, _ in tracks.values()), default=0) * 30) + 1
    times = np.linspace(0, (frames - 1) / 30, frames)
    pos = {}
    rot = {}
    parents = {}
    sc = {}

    def walk(i, par):
        o = g["nodes"][i]
        n = o["name"]
        if "mesh" in o:
            return
        parents[n] = par

        def sample(k, default):
            if (i, k) not in tracks:
                return np.tile(o.get(k, default), (frames, 1))
            ts, v = tracks[i, k]
            if len(ts) == frames:
                return v
            if len(ts) == 1:
                return np.tile(v, (frames, 1))
            if k == "rotation":
                return slerp_quats(ts, v, times)
            return np.array([np.interp(times, ts, c) for c in v.T]).T

        t = sample("translation", [0, 0, 0])
        q = quat_to_mat(sample("rotation", [0, 0, 0, 1]))
        s = sample("scale", [1, 1, 1])
        if par is not None:
            t = pos[par] + (rot[par] @ (t * sc[par])[..., None])[..., 0]
            q = rot[par] @ q
            s = s * sc[par]
        rot[n] = q
        pos[n] = t
        sc[n] = s
        for c in o.get("children", []):
            walk(c, n)

    for i in g["scenes"][0]["nodes"]:
        walk(i, None)
    return pos, rot, parents


@lru_cache(maxsize=4)
def load(path):
    t = path.read_text()
    h, m = t.split("Frame Time:")
    names = re.findall(r"(?:ROOT|JOINT) (\w+)", h)
    offsets = (
        np.array([x.split() for x in re.findall(r"OFFSET (.+)", re.sub(r"End Site[^}]+}", "", h))], float)
        * 0.01
    )
    d = np.fromstring(m.split("\n", 1)[1], sep=" ").reshape(-1, 3 + 3 * len(names))
    parents = [-1, 0, 1, 2, 3, 4, 5, 4, 7, 8, 9, 4, 11, 12, 13, 0, 15, 16, 17, 0, 19, 20, 21]
    assert len(parents) == len(names)
    q = euler_yxz_to_mat(np.deg2rad(d[:, 3:].reshape(len(d), len(names), 3)))
    g = q.copy()
    x = np.zeros((len(d), len(names), 3), dtype=float)
    x[:, 0] = d[:, 0:3] * 0.01
    for i in range(1, len(names)):
        j = parents[i]
        g[:, i] = g[:, j] @ q[:, i]
        x[:, i] = x[:, j] + (g[:, j] @ offsets[i])
    return x, g, names, q
