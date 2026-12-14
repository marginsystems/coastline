import hashlib
import json
import struct
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation as R
from motion_import import gltf, load
from motion_sources import LOCK, source_path, verify
from scipy.ndimage import gaussian_filter1d

DIRECTIONS = ["F", "FL", "L", "BL", "B", "BR", "R", "FR"]
CYCLE = {
    "F": ("Neutral_FR", 494, 541),
    "FL": ("Followed_TR1", 3468, 3513),
    "L": ("BigSteps_SR", 1915, 1958),
    "BL": ("Neutral_BR", 486, 526),
    "B": ("Rushed_TR1", 3396, 3432),
    "BR": ("Neutral_BR", 3017, 3057),
    "R": ("Rushed_SR", 1527, 1566),
    "FR": ("Followed_FR", 2450, 2490),
}
LATERAL = {
    "walk_L": ("Rushed_SW", 324, 363),
    "walk_R": ("Rushed_SW", 2223, 2268),
    "crouch_L": ("Crouched_SR", 1935, 1976),
    "crouch_R": ("Crouched_SR", 2060, 2100),
}
EVENT = {
    "walkStart": ("Neutral_FW", 257, 310),
    "walkStop": ("Neutral_FW", 169, 219),
    "tap": ("StartStop_FW", 496, 551),
    "turn45_l": ("Neutral_TR1", 5596, 5656),
    "turn45_r": ("Neutral_TR1", 3502, 3562),
    "walkRun": ("Rushed_FR", 2280, 2305),
    "runWalk": ("Rushed_FR", 2321, 2357),
    "brake": ("Rushed_FR", 1986, 2046),
    "runStart": ("Rushed_FR", 339, 391),
    "runStop": ("Rushed_FR", 2214, 2257),
    "reverseF": ("Neutral_TR1", 830, 922),
    "startB": ("Rushed_BR", 485, 541),
    "stopB": ("Rushed_BR", 2276, 2324),
    "startL": ("Rushed_SR", 274, 321),
    "startR": ("Rushed_SR", 1477, 1523),
    "stopL": ("Rushed_SR", 1435, 1475),
    "stopR": ("Rushed_SR", 1571, 1613),
    "reverseL": ("Rushed_SR", 573, 636),
    "reverseR": ("Rushed_SR", 809, 872),
}
EXTRAS = [
    "jump_start",
    "jump_loop",
    "jump_land",
    "crouch_enter",
    "crouch_exit",
    "turn90_l",
    "turn90_r",
    "turn180_l",
    "turn180_r",
    "sprint_enter",
    "sprint_exit",
    "pistol_reload",
    "pistol_aim_neutral",
    "pistol_shoot",
    "hit_shoulder_l",
    "hit_shoulder_r",
    "idle_lookaround_loop",
    "idle_talkingphone_loop",
    "sitting_idle02_loop",
    "pickup_table",
]
NAMES = {
    "hips": ("pelvis", 0),
    "spine.001": ("spine_01", 1),
    "spine.002": ("spine_02", 2),
    "spine.003": ("spine_03", 4),
    "neck": ("neck_01", 5),
    "head": ("Head", 6),
}
for side, arm, leg in [("L", 11, 19), ("R", 7, 15)]:
    for at, (to, fr) in enumerate(
        [
            ("shoulder", "clavicle"),
            ("upper_arm", "upperarm"),
            ("forearm", "lowerarm"),
            ("hand", "hand"),
            ("thigh", "thigh"),
            ("shin", "calf"),
            ("foot", "foot"),
            ("toe", "ball"),
        ]
    ):
        NAMES[to + "." + side] = (fr + "_" + side.lower(), (arm if at < 4 else leg) + at % 4)

MAPPING = {"DEF-" + k: v for k, v in NAMES.items()}
for filename in LOCK:
    verify(filename, source_path(filename))
BIND, REST, PARENT = gltf("public/models/character.glb")
SCALE = 0.98058820798
HEADER = {"bones": list(MAPPING), "clips": []}
DATA = bytearray()
MEASURES = {}
CROWD = {}


def rotate(r, v):
    return (r @ v[..., None])[..., 0]


def yaw(v):
    return R.from_euler("y", v).as_matrix()


def clean(a):
    return np.round(a, 6).tolist()


def align(v, w):
    a = v / np.linalg.norm(v)
    b = w / np.linalg.norm(w)
    return R.from_rotvec(
        np.cross(a, b) * np.arccos(np.clip(a @ b, -1, 1)) / max(1e-8, np.linalg.norm(np.cross(a, b)))
    ).as_matrix()


def bvh(take, start, stop, index):
    path = source_path(take + ".bvh")
    x, g, n, q = load(path)
    sl = slice(start, stop + 1)
    hip = x[sl, 0].copy()
    delta = hip[-1] - hip[0]
    heading = g[sl, 4, :, 2].mean(axis=0)
    turn = (
        -np.arctan2(heading[0], heading[2])
        if index is None
        else index * np.pi / 4 - np.arctan2(delta[0], delta[2])
    )
    scale = (
        sum(
            np.linalg.norm(BIND["DEF-" + k + ".L"] - BIND[PARENT["DEF-" + k + ".L"]])
            for k in ("shin", "foot")
        )
        / 0.869581
    )
    hip = rotate(yaw(turn), hip) * scale
    hip[:, 1] -= 0.052
    hip[:, [0, 2]] -= hip[0, [0, 2]]
    if index is not None:
        hip[:, [0, 2]] -= (hip - np.linspace(hip[0], hip[-1], len(hip))).mean(axis=0)[[0, 2]]
    hip[:, 2] -= 0.043
    r = {}
    for k, (_, i) in MAPPING.items():
        fix = np.eye(3)
        if "shin" in k:
            end = k.replace("shin", "foot")
            fix = align((BIND[end] - BIND[k])[0], np.array([0, -1, 0]))
        r[k] = yaw(turn) @ g[sl, i] @ fix @ REST[k]
    return hip, r, path, 60, start


def ual(take):
    path = source_path(take + ".glb")
    x, q, _ = gltf(path, True)
    _, base, _ = gltf(path)
    start = 12 if take == "crouch_bwd_r_loop" else 0
    stop = 31 if take.startswith("turn90") else None
    clip = slice(start, stop)
    r = {k: q[v][clip] @ base[v][0].T @ REST[k] for k, (v, _) in MAPPING.items()}
    return x["pelvis"][clip].copy(), r, path, 30, start


def seam(q):
    result = R.from_matrix(q)
    difference = (result[-1].inv() * result[0]).as_rotvec()
    correction = R.from_rotvec(np.linspace(-0.5, 0.5, len(q))[:, None] * difference)
    return (result * correction).as_matrix()


def contact(x, v, travel):
    foot = x["foot"][:-1]
    toe = x["toe"][:-1]
    n = len(foot)
    height = np.minimum(foot[:, 1] - foot[:, 1].min(), toe[:, 1] - toe[:, 1].min())
    error = np.linalg.norm(
        (np.roll(toe, -1, axis=0) - np.roll(toe, 1, axis=0))[:, [0, 2]] * n * 0.5 + v[[0, 2]], axis=1
    )
    down = (height < 0.032) & (error < max(0.81, travel * 0.72))
    best = (0, 0)
    for start in range(n):
        length = 0
        while length < n and down[(start + length) % n]:
            length += 1
        if length > best[0]:
            best = (length, start)
    length, start = best
    if length < 2:
        start = int(np.argmin(height + 0.03 * error))
        length = 2
    return start / n, length / n


def stance(feet, contacts, delta):
    length = np.linalg.norm(delta)
    mids = []
    for side, foot in enumerate(feet):
        t = np.linspace(0, 1, len(foot))
        v = foot @ delta / length
        down, span = contacts[side * 2 : side * 2 + 2]
        times = down + np.linspace(0, span, 90)
        track = np.interp(times % 1, t, v)
        center = (track.max() + track.min()) * 0.5
        mids.append((center, track[0] - track[-1], times, track))
    span = max(0.12, min(0.46, min(m[1] for m in mids) / length * 0.98))
    for attempt in range(32):
        result = []
        for center, travel, times, track in mids:
            queries = center + np.linspace(0.5, -0.5, 15) * span * length
            samples = np.interp(-queries, -np.minimum.accumulate(track), times)
            result.extend(samples.tolist())
        first = result[0]
        other = (result[15] - first) % 1
        end = other + result[-1] - result[15]
        if other > result[14] - first + 0.025 and end < 0.975:
            break
        span *= 0.94
    else:
        raise ValueError("overlapping support intervals")
    return span, result


def append(name, raw, index=None):
    hip, q, path, fps, start = raw
    looping = index is not None
    n = len(hip)
    t = np.linspace(0, 1, n)
    duration = (n - 1) / fps
    delta = hip[-1] - hip[0]
    delta[1] = 0
    distance = np.linalg.norm(delta)
    turn = 0
    if name.startswith("turn"):
        turn = np.deg2rad((1 if name.endswith("l") else -1) * int(name[4:-2]))
        axis = np.unwrap(R.from_matrix(q["DEF-hips"] @ REST["DEF-hips"][0].T).as_euler("YXZ")[:, 0])
        rotation = (axis - axis[0]) / (axis[-1] - axis[0])
        if fps == 60:
            hip[:, [0, 2]] -= np.linspace(hip[0], hip[-1], n)[:, [0, 2]]
        offset = yaw(-rotation[:, None] * turn - (axis[0] if fps == 60 else 0))
        hip = rotate(offset, hip)
        q = {k: offset @ v for k, v in q.items()}
    else:
        rotation = t * 0
    if looping:
        basis = yaw(-[0, 0.706, 0.064, -0.42, 0, 0.42, -0.064, -0.706][index])
        hip = rotate(basis, hip)
        delta = basis @ delta
        q = {k: basis @ v for k, v in q.items()}
        pathroot = np.outer(t, delta)
        hip[:, 1] -= (hip[-1, 1] - hip[0, 1]) * (t - 0.5)
        q = {k: seam(v) for k, v in q.items()}
    elif fps == 60 or name.startswith("sprint"):
        pathroot = gaussian_filter1d(hip, fps * 0.075, axis=0, mode="nearest")
        pathroot[:, 1] = 0
        pathroot -= pathroot[0].copy()
    else:
        pathroot = np.zeros_like(hip)
    hip -= pathroot
    world = {"DEF-hips": hip}
    columns = [rotate(REST["root"][0].T, hip - BIND["root"][0])]
    for k in MAPPING:
        par = PARENT[k]
        if par in q:
            world[k] = world[par] + rotate(q[par] @ REST[par][0].T, (BIND[k] - BIND[par])[0])
        local = q.get(par, REST[par]).transpose(0, 2, 1) @ q[k]
        values = R.from_matrix(local).as_quat()
        values *= np.cumprod(np.r_[1, np.where((values[1:] * values[:-1]).sum(axis=1) < 0, -1, 1)])[:, None]
        if looping:
            values[-1] = values[0]
        columns.append(values)
    if name in ("walk_F", "sitting_idle02_loop"):

        def pitch(upper, lower, side):
            vec = world["DEF-" + lower + "." + side] - world["DEF-" + upper + "." + side]
            return np.unwrap(np.arctan2(-vec[:, 2], -vec[:, 1]))

        samples = [hip[:, 1] - hip[:, 1].mean()]
        for family in [("thigh", "shin", "foot"), ("upper_arm", "forearm", "hand")]:
            for side in "LR":
                samples.extend([pitch(a, b, side) for a, b in zip(family, family[1:])])
        CROWD[name] = clean(np.column_stack(samples))
    contacts = []
    support = []
    for side in "LR":
        leg = {k: world["DEF-" + k + "." + side] for k in ["foot", "toe"]}
        if looping:
            contacts.extend(contact(leg, delta, distance))
        columns.append(leg["toe"] * SCALE)
        support.append(leg["toe"])
    columns.extend([pathroot * SCALE, rotation[:, None]])
    source = path.name
    block = np.column_stack(columns).astype("<f4").tobytes()
    chest = np.unwrap(R.from_matrix(q["DEF-spine.003"]).as_euler("YXZ")[:, 0])
    envelope = clean(np.array([chest.mean(), np.ptp(chest)]))
    HEADER["clips"].append(
        dict(
            chest=envelope,
            name=name,
            source=source,
            sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
            start=start,
            frames=n,
            fps=fps,
            contacts=clean(contacts),
            turn=round(float(turn), 7),
            distance=round(distance * SCALE, 6),
            digest=hashlib.sha256(block).hexdigest(),
        )
    )
    DATA.extend(block)
    if looping:
        down, duty, other, second = contacts
        stride = distance * SCALE
        if name in ("run_L", "run_R"):
            stride *= 0.715
        share, trajectory = stance(support, contacts, delta * stride / (distance * SCALE))
        MEASURES[name] = clean(np.array([stride, duration, down, duty, other, second, share, *trajectory]))
        print(name, *np.array([stride, stride / duration, down, duty, other, second]).round(2))


for index, direction in enumerate(DIRECTIONS):
    for tier, suffix in [
        ("walk", ["fwd", "fwd_l", "l", "bwd_l", "bwd", "bwd_r", "r", "fwd_r"]),
        ("run", ["fwd", "fwd_l", "left", "bwd_l", "bwd", "bwd_r", "right", "fwd_r"]),
        ("crouch", ["fwd", "fwd_l", "left", "bwd_l", "bwd", "bwd_r", "right", "fwd_r"]),
    ]:
        take = ("jog" if tier == "run" else tier) + "_" + suffix[index] + "_loop"
        name = tier + "_" + direction
        append(name, bvh(*LATERAL[name], index) if name in LATERAL else ual(take), index)
    append("jog_" + direction, bvh(*CYCLE[direction], index), index)
append("sprint_F", ual("sprint_loop"), 0)
for key in EXTRAS:
    append(key, ual(key))
for key, value in EVENT.items():
    append(key, bvh(*value, None))
header = json.dumps(HEADER, separators=(",", ":")).encode()
header += b" " * (-len(header) % 4)
Path("public/models/motion.bin").write_bytes(struct.pack("<I", len(header)) + header + DATA)
Path("sim/motion-data.ts").write_text(
    "export const MOTION_DATA = {\n"
    + "".join(f"  {k}: {v},\n" for k, v in sorted(MEASURES.items()))
    + "} as const;\n"
)


Path("src/world/open-world/crowd-samples.ts").write_text(
    "export const CROWD_SAMPLES = {\n"
    + "".join(
        f"  {name}: [\n" + "".join(f"    {row},\n" for row in values) + "  ],\n"
        for name, values in CROWD.items()
    )
    + "} as const;\n"
)
