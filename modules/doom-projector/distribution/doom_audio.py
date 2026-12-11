"""Build Deadlock sound resources from the bundled Freedoom data."""

from __future__ import annotations

from array import array
import json
from pathlib import Path
import re
import struct
import sys

from build import source2
import map_patch


EVENT_RESOURCE = "soundevents/ui_temp.vsndevts_c"
SOUND_DIRECTORY = "sounds/doom_projector"
EVENT_PREFIX = "DoomProjector."
WAD_ENTRY = struct.Struct("<II8s")
DMX_HEADER = struct.Struct("<HHI")


def wad_lumps(wad_path: Path):
    """Yield the named assets from the IWAD directory in lookup order."""
    wad = wad_path.read_bytes()
    magic, count, directory = struct.unpack_from("<4sII", wad)
    if magic != b"IWAD" or directory + count * WAD_ENTRY.size > len(wad):
        raise ValueError(f"invalid IWAD directory in {wad_path}")
    entries = wad[directory:directory + count * WAD_ENTRY.size]
    for offset, size, raw_name in WAD_ENTRY.iter_unpack(entries):
        if offset + size > len(wad):
            raise ValueError(f"IWAD lump exceeds the file: {raw_name!r}")
        yield raw_name.rstrip(b"\0").decode("ascii").upper(), wad[offset:offset + size]


def dmx_audio(name: str, data: bytes):
    """Decode a DMX unsigned eight-bit mono effect as little-endian PCM16."""
    format_id, rate, count = DMX_HEADER.unpack_from(data)
    if format_id != 3 or rate <= 0 or count <= 32 or count + DMX_HEADER.size > len(data):
        raise ValueError(f"unsupported sound effect in Freedoom: {name}")
    # Doom's DMX-compatible sample playback skips the outer 16 samples.
    start = DMX_HEADER.size
    samples = array("h", ((sample - 128) << 8 for sample in data[start + 16:start + count - 16]))
    if sys.byteorder == "big":
        samples.byteswap()
    return rate, len(samples), samples.tobytes()


def _scalar(kind, value):
    return {"kind": kind, "value": value}


def _array(items=()):
    return {"kind": "array", "items": list(items)}


def _vsnd(layout, audio, rate, frames, encoding):
    """Write a Source 2 v5 CVoiceContainerDefault with a separate audio stream."""
    control = layout._object_node([
        ("_class", layout._string_node("CVoiceContainerDefault")),
        ("m_vSound", layout._object_node([
            ("m_nRate", _scalar("int32", rate)),
            ("m_nFormat", layout._string_node(encoding)),
            ("m_nChannels", _scalar("uint32", 1)),
            ("m_nLoopStart", _scalar("int32", -1)),
            ("m_nSampleCount", _scalar("uint32", frames)),
            ("m_flDuration", _scalar("double", frames / rate)),
            ("m_Sentences", _array()),
            ("m_nStreamingSize", _scalar("uint32", len(audio))),
            ("m_nLoopEnd", _scalar("int32", 0)),
        ])),
    ])
    metadata = map_patch._EntityKV3Writer(layout).build(control)
    return map_patch._build_resource_blocks([(b"DATA", b""), (b"CTRL", metadata)], 5) + audio


def _event(layout, path, *, music, rate, frames, gain):
    return layout._object_node([
        ("base", layout._string_node("Base.Music.2d" if music else "Base.UI.2d")),
        ("vsnd_files", layout._string_node(path)),
        ("volume", _scalar("double", gain)),
        ("volume_fade_out", _scalar("double", 0.10 if music else 0.03)),
        ("vsnd_duration", _scalar("double", frames / rate)),
    ])


def _event_script(layout, stock, entries):
    # The current game's manifest already loads ui_temp. Its stock DATA is an
    # uncompressed empty v5 object. Treat that representation as empty while
    # still preserving events and dependencies if Valve adds them to this file.
    version, blocks = map_patch._resource_blocks(stock)
    old = dict(blocks)[b"DATA"]
    empty_v5 = (
        old[:4] == b"\x05\x33\x56\x4b"
        and old[20:24] == bytes(4)
        and len(old) == 133
        and old[120:] == struct.pack("<IiBI", 0, 0, 9, 0xFFEEDD00)
    )
    root = layout._object_node([]) if empty_v5 else map_patch._decode_entity_data(old)[0]
    existing_names = {item["name"] for item in root["items"]}
    if existing_names.intersection(entries):
        raise ValueError("the game already defines a Doom projector sound event")
    root["items"].extend({"name": name, "value": event} for name, event in entries.items())
    new_data = map_patch._EntityKV3Writer(layout).build(root)
    # Like stock UI and music events, the engine resolves the vsnd_files
    # strings when the event plays. This keeps tracks out of startup preloads.
    return map_patch._build_resource_blocks([
        (tag, new_data if tag == b"DATA" else data) for tag, data in blocks
    ], version)


def build_audio_resources(game_root: Path, wad_path: Path, music_dir: Path | None = None):
    """Return {VPK path: bytes} for effects, optional MP3 music, and events."""
    layout = map_patch._load_kv3_layout_patch()
    reader, _, _ = source2._helpers()
    resources = {}
    events = {}

    def add(name, audio, rate, frames, encoding, *, music):
        path = f"{SOUND_DIRECTORY}/{name.lower()}.vsnd"
        resources[path + "_c"] = _vsnd(layout, audio, rate, frames, encoding)
        name = EVENT_PREFIX + name.lower()
        levels = (("", -20.0),) if music else (("", -11.0), ("_mid", -16.2), ("_far", -23.0))
        for suffix, gain in levels:
            events[name + suffix] = _event(layout, path, music=music, rate=rate, frames=frames, gain=gain)

    for name, lump in wad_lumps(wad_path):
        if re.fullmatch(r"DS[A-Z0-9_]{1,6}", name):
            rate, frames, audio = dmx_audio(name, lump)
            add(name, audio, rate, frames, "PCM16", music=False)
    if not events:
        raise ValueError(f"no Freedoom sound effects in {wad_path}")

    if music_dir is not None:
        credits = Path(__file__).with_name("DMXOPL3-CREDITS.txt")
        resources["doom_projector/source/dmxopl3-credits.txt"] = credits.read_bytes()
        music_credits = credits.parent / "licenses" / "FREEDOOM-MUSIC-CREDITS.txt"
        resources["doom_projector/source/freedoom-music-credits.txt"] = music_credits.read_bytes()
        tracks = json.loads((music_dir / "index.json").read_text(encoding="utf-8"))
        for name, track in sorted(tracks.items()):
            if not re.fullmatch(r"D_[A-Z0-9_]{1,6}", name):
                raise ValueError(f"invalid rendered music name: {name}")
            audio = (music_dir / (name + ".mp3")).read_bytes()
            rate, frames = track["rate"], track["frames"]
            if rate <= 0 or frames <= 0 or not audio:
                raise ValueError(f"invalid rendered audio for {name}")
            add(name, audio, rate, frames, "MP3", music=True)
    stock = reader.read_stock_resource(game_root, EVENT_RESOURCE).data
    resources[EVENT_RESOURCE] = _event_script(layout, stock, events)
    return resources
