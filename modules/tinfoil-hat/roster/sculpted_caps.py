"""Hand-fitted caps that use the automatic head draw selection."""

HEAD_SCULPTS = {
    "hero_ratking": "rat-king",
    "hero_gigawatt": "seven",
    "hero_unicorn": "celeste",
}


def cap_path(root, name):
    return root / name / f"foil_single_{name.replace('-', '_')}.glb"
