"""Stage the pinned Freedoom Phase 1 IWAD and notices for a developer build."""

import argparse
import hashlib
from pathlib import Path
import shutil
import tempfile
from urllib.request import urlopen
from zipfile import ZipFile


RELEASE = "freedoom-0.13.0"
RELEASE_URL = f"https://github.com/freedoom/freedoom/releases/download/v0.13.0/{RELEASE}.zip"
RELEASE_SHA256 = "3f9b264f3e3ce503b4fb7f6bdcb1f419d93c7b546f4df3e874dd878db9688f59"
DESTINATION = Path(__file__).resolve().parent.parent / "web" / "assets" / "doom"
ASSETS = {
    "freedoom1.wad": "freedoom1.wad",
    "COPYING.txt": "FREEDOOM-COPYING.txt",
    "CREDITS.txt": "FREEDOOM-CREDITS.txt",
}


def stage(archive, output):
    with archive.open("rb") as handle:
        if hashlib.file_digest(handle, "sha256").hexdigest() != RELEASE_SHA256:
            raise ValueError(f"Freedoom release archive checksum mismatch: {archive}")
        with ZipFile(handle) as bundle:
            output.mkdir(parents=True, exist_ok=True)
            for member, filename in ASSETS.items():
                with bundle.open(f"{RELEASE}/{member}") as source, (output / filename).open("wb") as target:
                    shutil.copyfileobj(source, target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="Use a previously downloaded official release ZIP.")
    parser.add_argument("--output-dir", type=Path, default=DESTINATION)
    args = parser.parse_args()
    if args.archive:
        stage(args.archive, args.output_dir)
    else:
        with tempfile.TemporaryDirectory(prefix="freedoom-") as temporary:
            archive = Path(temporary) / f"{RELEASE}.zip"
            with urlopen(RELEASE_URL, timeout=60) as source, archive.open("wb") as target:
                shutil.copyfileobj(source, target)
            stage(archive, args.output_dir)
    print(f"Staged {RELEASE} Phase 1 in {args.output_dir.resolve()}")


if __name__ == "__main__":
    main()
