"""Attach both foil hats to the local Mo & Krill model from build 27334807."""

import argparse
import hashlib
from pathlib import Path
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "vyper"))
from compiled_model import patch_hats, read_hat


BODY_LODS = {"body": 1, "body_lod1": 2, "body_lod2": 4, "body_lod3": 8}
BODY_MATERIAL = "models/heroes_staging/digger/materials/digger_shape.vmat"
STOCK_SHA256 = "1f93d66141af2b7839c98eb459f4fb5df28544216aa9a151a0d995a54a560261"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stock-model", required=True, type=Path)
    parser.add_argument("--mo-fit", required=True, type=Path)
    parser.add_argument("--krill-fit", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if args.output.suffix != ".vmdl_c" or args.output.exists():
        parser.error("output must be a new .vmdl_c path")

    stock = args.stock_model.read_bytes()
    if hashlib.sha256(stock).hexdigest() != STOCK_SHA256:
        parser.error("expected the installed Mo & Krill model from Steam build 27334807")
    hats = {"head": read_hat(args.mo_fit), "rider_head": read_hat(args.krill_fit)}
    payload = patch_hats(stock, hats, BODY_LODS, BODY_MATERIAL)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("xb") as stream:
        stream.write(payload)
    print(f"Wrote two foil hats in {len(BODY_LODS)} LODs to {args.output}")


if __name__ == "__main__":
    main()
