import os
import sys
from pathlib import Path

ML_BLENDER = Path(os.environ['MOVEMENT_LAB_BLENDER']).expanduser().resolve()
sys.path.insert(0, str(ML_BLENDER))

import mocap_retarget as mr
import mocap_sources as ms
import skeleton_maps as sm

COASTLINE = Path(__file__).resolve().parent.parent
CHARACTER_GLB = COASTLINE / 'public' / 'models' / 'character.glb'
OUT_GLB = Path(os.environ['COASTLINE_CAPTURE']).expanduser().resolve() / 'ual2-action-subset.glb'
UAL2_DIR = Path(os.environ['UAL2_DIR']).expanduser().resolve()
UAL2_GLB = UAL2_DIR / 'UAL2_Standard.glb'
UAL2_RM_GLB = UAL2_DIR / 'UAL2_Standard_RM.glb'

CLIPS = [
    'Slide_Loop',
    'Slide_Start',
    'Slide_Exit',
    'Chest_Open',
    'Consume',
    'Hit_Knockback',
]


def main() -> None:
    if OUT_GLB.resolve().is_relative_to(COASTLINE):
        raise SystemExit('Choose an external COASTLINE_CAPTURE directory for the action subset')
    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    if not CHARACTER_GLB.exists():
        raise SystemExit(f'Missing {CHARACTER_GLB}')
    if not UAL2_GLB.exists():
        raise SystemExit(f'Missing {UAL2_GLB}')

    rig = mr.Rig(CHARACTER_GLB)
    rig.order = [name for name in rig.order if name == 'root' or name in rig.joints]
    sm.check_map('ue', rig.joints)
    raw = ms.read_gltf_source(UAL2_GLB, 'ue', sorted({*CLIPS, 'A_TPose'}))
    rest = raw['A_TPose'][1][0]
    with_rest = {k: (rest, v[1]) for k, v in raw.items()}
    scale = rig.leg_length / mr.mx_leg_length(with_rest['A_TPose'])
    print(f'UAL2->DEF retarget scale={scale:.4f}', flush=True)

    built = {}
    built['Slide_Loop'] = ms.make_slide(rig, with_rest['Slide_Loop'], scale, 'Slide_Loop')
    built['Slide_Start'] = mr.make_once(rig, with_rest['Slide_Start'], scale, 'Slide_Start', 'fit')
    built['Slide_Exit'] = mr.make_once(rig, with_rest['Slide_Exit'], scale, 'Slide_Exit', 'fit')
    built['Chest_Open'] = mr.make_once(rig, with_rest['Chest_Open'], scale, 'Chest_Open', 'start')
    built['Consume'] = mr.make_once(rig, with_rest['Consume'], scale, 'Consume', 'start')
    built['Hit_Knockback'] = mr.make_once(rig, with_rest['Hit_Knockback'], scale, 'Hit_Knockback', 'start')

    if UAL2_RM_GLB.exists():
        raw_rm = ms.read_gltf_source(UAL2_RM_GLB, 'ue', ['A_TPose', 'ClimbUp_1m'])
        rest_rm = raw_rm['A_TPose'][1][0]
        scale_rm = rig.leg_length / mr.mx_leg_length((rest_rm, raw_rm['A_TPose'][1]))
        built['Mantle_1m'] = ms.make_climb(
            rig, (rest_rm, raw_rm['ClimbUp_1m'][1]), scale_rm, 'Mantle_1m',
            1.0, ms.MANTLE_1M_FORWARD, ms.MANTLE_1M_SECONDS, ms.PLAYER_CLIMB_TIMING,
        )

    builder = mr.GlbBuilder(rig)
    for clip in built.values():
        builder.add_clip(clip)
    builder.write(OUT_GLB)
    print(f'Wrote {OUT_GLB} ({OUT_GLB.stat().st_size} bytes) with {len(built)} DEF-* CC0 UAL2 clips', flush=True)


if __name__ == '__main__':
    main()
