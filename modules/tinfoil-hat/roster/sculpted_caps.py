"""Hand-fitted caps that use the automatic head draw selection."""

HEAD_SCULPTS = {
    "hero_haze": "haze",
    "hero_bookworm": "paige",
    "hero_ratking": "rat-king",
}


def cap_path(root, name):
    return root / name / f"foil_single_{name.replace('-', '_')}.glb"
