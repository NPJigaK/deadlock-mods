# Source 2 build tools

The build tools read the installed game resources and write the compiled layouts, scripts, and VPKs used by the projector. The packager reads the stock files from the game install at build time.

- `read_stock.py` reads the stock VPK index and selected compiled resources.
- `kv3_base.py` and `kv3_layout_patch.py` decode and write BinaryKV3 v5 and Panorama layout data.
- `panorama_resource.py` wraps Panorama script sources as compiled resources.
- `pack_vpk.py` and `source2.py` pack the VPK and check its index.

These files adapt the generic parts of the Deadlock Build Translator build tools. The BinaryKV3 layout follows the format documented by ValveResourceFormat.
