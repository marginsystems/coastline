from hashlib import sha256
from pathlib import Path
import json
import os
import subprocess

LOCK = json.loads(Path(__file__).with_name("motion-sources.json").read_text())
CACHE = Path(os.environ["COASTLINE_CAPTURE"]).expanduser().resolve()


def source_path(name):
    if name not in LOCK or Path(name).name != name:
        raise ValueError(f"Unapproved source {name}")
    entry = LOCK[name]
    rig = entry["rig"]
    if rig == "UAL" and entry["license"] == "CC0-1.0" and name.endswith(".glb"):
        return CACHE / "ual" / name
    if rig == "100STYLE" and entry["license"] == "CC-BY-4.0" and name.endswith(".bvh"):
        return CACHE / name
    raise ValueError(f"Check the license and skeleton of {name}")


def verify(name, source):
    if sha256(source.read_bytes()).hexdigest() != LOCK[name]["sha256"]:
        raise ValueError(f"Unrecognized motion file {name}. Verify its provenance before updating the lock.")


def fetch():
    for name, entry in LOCK.items():
        source = source_path(name)
        if not source.exists():
            source.parent.mkdir(parents=True, exist_ok=True)
            pending = source.with_suffix(".partial")
            try:
                subprocess.run(
                    [
                        "curl",
                        "--proto",
                        "=https",
                        "-fsSL",
                        "--max-time",
                        "75",
                        "--retry",
                        "2",
                        entry["url"],
                        "-o",
                        str(pending),
                    ],
                    check=True,
                )
                verify(name, pending)
                pending.replace(source)
            finally:
                pending.unlink(missing_ok=True)
        verify(name, source)


if __name__ == "__main__":
    fetch()
