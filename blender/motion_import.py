import re
import json, struct
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation as R, Slerp
from functools import lru_cache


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
                return Slerp(ts, R.from_quat(v))(np.clip(times, ts[0], ts[-1])).as_quat()
            return np.array([np.interp(times, ts, c) for c in v.T]).T

        t = sample("translation", [0, 0, 0])
        q = R.from_quat(sample("rotation", [0, 0, 0, 1])).as_matrix()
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


@lru_cache(maxsize=2)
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
    q = R.from_euler("YXZ", d[:, 3:].reshape(-1, 3), degrees=True).as_matrix().reshape(len(d), -1, 3, 3)
    g = q.copy()
    x = g[:, :, :, 0].copy()
    x[:, 0] = d[:, 0:3] * 0.01
    for i in range(1, len(names)):
        j = parents[i]
        g[:, i] = g[:, j] @ q[:, i]
        x[:, i] = x[:, j] + g[:, j] @ offsets[i]
    return x, g, names, q
