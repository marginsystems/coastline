import hashlib
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from motion_import import (
    gltf,
    load,
    mat_to_quat,
    mat_to_rotvec,
    mat_yaw_yxz,
    rotvec_to_mat,
    smooth_1d,
    yaw_mat,
)
from motion_sources import LOCK, source_path, verify

DIRECTIONS = ["F", "FL", "L", "BL", "B", "BR", "R", "FR"]

WALK_CYCLE = {
    "F": ("Neutral_FW", 536, 616),
    "FL": ("Neutral_SW", 3287, 3367),
    "L": ("Neutral_SW", 608, 677),
    "BL": ("Neutral_BW", 4724, 4798),
    "B": ("Neutral_BW", 352, 426),
    "BR": ("Neutral_TR1", 5771, 5851),
    "R": ("Neutral_SW", 1556, 1627),
    "FR": ("Neutral_SW", 4130, 4204),
}

JOG_CYCLE = {
    "F": ("Neutral_FR", 500, 548),
    "FL": ("Neutral_TR1", 2309, 2353),
    "L": ("Neutral_SR", 568, 612),
    "BL": ("Neutral_BR", 480, 520),
    "B": ("Neutral_BR", 1312, 1352),
    "BR": ("Neutral_BR", 3208, 3248),
    "R": ("Neutral_SR", 2732, 2772),
    "FR": ("Neutral_SR", 1052, 1092),
}

RUN_CYCLE = {
    "F": ("Neutral_FR", 3065, 3113),
    "FL": ("Neutral_SR", 1439, 1481),
    "L": ("Neutral_SR", 1524, 1564),
    "BL": ("Neutral_BR", 3884, 3924),
    "B": ("Neutral_BR", 2472, 2512),
    "BR": ("Neutral_BR", 1468, 1508),
    "R": ("Neutral_SR", 1896, 1936),
    "FR": ("Neutral_SR", 2651, 2691),
}

CROUCH_LATERAL = {
    "crouch_L": ("Crouched_SR", 1935, 1976),
    "crouch_R": ("Crouched_SR", 2060, 2100),
}

EVENT = {
    "idle": ("Neutral_ID", 600, 840),
    "walkStart": ("Neutral_FW", 257, 310),
    "walkStop": ("Neutral_FW", 169, 219),
    "turn45_l": ("Neutral_TR1", 5596, 5656),
    "turn45_r": ("Neutral_TR1", 3502, 3562),
    "runStart": ("Neutral_FR", 285, 365),
    "runStop": ("Neutral_FR", 3465, 3540),
    "reverseF": ("Neutral_TR1", 830, 922),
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
REST_TOE_Y = float(BIND["DEF-toe.L"][0, 1])
HEADER = {"bones": list(MAPPING), "clips": []}
DATA = bytearray()
MEASURES = {}
CROWD = {}


def rotate(r, v):
    return (r @ v[..., None])[..., 0]


def clean(a):
    return np.round(a, 6).tolist()


def align(v, w):
    a = v / np.linalg.norm(v)
    b = w / np.linalg.norm(w)
    cross = np.cross(a, b)
    cn = np.linalg.norm(cross)
    if cn < 1e-8:
        return np.eye(3)
    angle = np.arccos(np.clip(a @ b, -1.0, 1.0))
    return rotvec_to_mat(cross * (angle / cn))


def fk_positions(hip, q):
    world = {"DEF-hips": hip}
    for k in MAPPING:
        par = PARENT[k]
        if par in q:
            world[k] = world[par] + rotate(q[par] @ REST[par][0].T, (BIND[k] - BIND[par])[0])
    return world


def ground_hip(hip, q):
    world = fk_positions(hip, q)
    lowest = min(
        float(world["DEF-toe.L"][:, 1].min()),
        float(world["DEF-toe.R"][:, 1].min()),
    )
    shift = REST_TOE_Y - lowest
    hip[:, 1] += shift
    return hip


def bvh(take, start, stop, index):
    path = source_path(take + ".bvh")
    x, g, _, _ = load(path)
    sl = slice(start, stop + 1)
    hip = x[sl, 0].copy()
    heading = g[sl, 4, :, 2].mean(axis=0)
    turn = -np.arctan2(heading[0], heading[2])
    scale = (
        sum(
            np.linalg.norm(BIND["DEF-" + k + ".L"] - BIND[PARENT["DEF-" + k + ".L"]])
            for k in ("shin", "foot")
        )
        / 0.869581
    )
    turn_m = yaw_mat(turn)
    hip = rotate(turn_m, hip) * scale
    hip[:, [0, 2]] -= hip[0, [0, 2]]
    if index is not None:
        hip[:, [0, 2]] -= (hip - np.linspace(hip[0], hip[-1], len(hip))).mean(axis=0)[[0, 2]]
    hip[:, 2] -= 0.043
    r = {}
    for k, (_, i) in MAPPING.items():
        fix = np.eye(3)
        if "shin" in k:
            end = k.replace("shin", "foot")
            fix = align((BIND[end] - BIND[k])[0], np.array([0.0, -1.0, 0.0]))
        r[k] = turn_m @ g[sl, i] @ fix @ REST[k]
    hip = ground_hip(hip, r)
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
    diff_m = q[-1].T @ q[0]
    difference = mat_to_rotvec(diff_m)
    correction = rotvec_to_mat(np.linspace(-0.5, 0.5, len(q))[:, None] * difference)
    return q @ correction


def contact(x, v, travel):
    foot = x["foot"][:-1]
    toe = x["toe"][:-1]
    n = len(foot)
    height = np.minimum(foot[:, 1] - foot[:, 1].min(), toe[:, 1] - toe[:, 1].min())
    error = np.linalg.norm(
        (np.roll(toe, -1, axis=0) - np.roll(toe, 1, axis=0))[:, [0, 2]] * n * 0.5 + v[[0, 2]],
        axis=1,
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
    length = max(1e-4, float(np.linalg.norm(delta)))
    mids = []
    for side, foot in enumerate(feet):
        t = np.linspace(0, 1, len(foot))
        v = foot @ delta / length
        down, span = contacts[side * 2 : side * 2 + 2]
        times = down + np.linspace(0, span, 90)
        track = np.interp(times % 1, t, v)
        center = (track.max() + track.min()) * 0.5
        mids.append((center, track[0] - track[-1], times, track))
    span = max(0.12, min(0.46, min(max(0.05, m[1]) for m in mids) / length * 0.98))
    for _ in range(48):
        result = []
        for center, _, times, track in mids:
            queries = center + np.linspace(0.5, -0.5, 15) * span * length
            samples = np.interp(-queries, -np.minimum.accumulate(track), times)
            result.extend(samples.tolist())
        first = result[0]
        other = (result[15] - first) % 1
        end = other + result[-1] - result[15]
        if other > result[14] - first + 0.02 and end < 0.98:
            break
        span *= 0.92
    else:
        span = 0.25
        result = []
        for side in range(2):
            down, dur = contacts[side * 2 : side * 2 + 2]
            result.extend((down + np.linspace(0, min(dur, 0.35), 15)).tolist())
    return span, result


def append(name, raw, index=None):
    hip, q, path, fps, start = raw
    looping = index is not None
    n = len(hip)
    t = np.linspace(0, 1, n)
    duration = (n - 1) / fps
    delta = hip[-1] - hip[0]
    delta[1] = 0
    distance = float(np.linalg.norm(delta))
    turn = 0.0
    if name.startswith("turn"):
        turn = float(np.deg2rad((1 if name.endswith("l") else -1) * int(name[4:-2])))
        axis = np.unwrap(mat_yaw_yxz(q["DEF-hips"] @ REST["DEF-hips"][0].T))
        denom = axis[-1] - axis[0]
        rotation = (axis - axis[0]) / denom if abs(denom) > 1e-4 else t
        if fps == 60:
            hip[:, [0, 2]] -= np.linspace(hip[0], hip[-1], n)[:, [0, 2]]
        offset = yaw_mat(-rotation * turn - (axis[0] if fps == 60 else 0.0))
        hip = rotate(offset, hip)
        q = {k: offset @ v for k, v in q.items()}
    else:
        rotation = t * 0.0
    if looping:
        pathroot = np.outer(t, delta)
        hip[:, 1] -= (hip[-1, 1] - hip[0, 1]) * (t - 0.5)
        q = {k: seam(v) for k, v in q.items()}
    elif name == "idle":
        pathroot = np.zeros_like(hip)
        hip[:, [0, 2]] -= hip[:, [0, 2]].mean(axis=0)
        hip[:, 2] -= 0.043
        hip[:, 1] -= (hip[-1, 1] - hip[0, 1]) * (t - 0.5)
        q = {k: seam(v) for k, v in q.items()}
    elif fps == 60 or name.startswith("sprint"):
        pathroot = smooth_1d(hip, fps * 0.075)
        pathroot[:, 1] = 0
        pathroot -= pathroot[0].copy()
    else:
        pathroot = np.zeros_like(hip)
    hip -= pathroot
    world = fk_positions(hip, q)
    columns = [rotate(REST["root"][0].T, hip - BIND["root"][0])]
    for k in MAPPING:
        par = PARENT[k]
        local = q.get(par, REST[par]).transpose(0, 2, 1) @ q[k]
        values = mat_to_quat(local)
        values *= np.cumprod(np.r_[1, np.where((values[1:] * values[:-1]).sum(axis=1) < 0, -1, 1)])[:, None]
        if looping or name == "idle":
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
    chest = np.unwrap(mat_yaw_yxz(q["DEF-spine.003"]))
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
        share, trajectory = stance(support, contacts, delta)
        MEASURES[name] = clean(np.array([stride, duration, down, duty, other, second, share, *trajectory]))
        print(f"{name:12s} src={source:22s} dist={stride:.2f}m dur={duration:.2f}s spd={stride/duration:.2f}m/s")


for index, direction in enumerate(DIRECTIONS):
    append("walk_" + direction, bvh(*WALK_CYCLE[direction], index), index)
    append("jog_" + direction, bvh(*JOG_CYCLE[direction], index), index)
    append("run_" + direction, bvh(*RUN_CYCLE[direction], index), index)
    crouch_name = "crouch_" + direction
    crouch_suffix = ["fwd", "fwd_l", "left", "bwd_l", "bwd", "bwd_r", "right", "fwd_r"][index]
    append(
        crouch_name,
        bvh(*CROUCH_LATERAL[crouch_name], index) if crouch_name in CROUCH_LATERAL else ual("crouch_" + crouch_suffix + "_loop"),
        index,
    )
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
