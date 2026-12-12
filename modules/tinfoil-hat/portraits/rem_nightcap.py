"""Shade Rem's illustrated nightcap with the shared foil relief."""

from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw


@dataclass(frozen=True)
class Pose:
    crown: tuple
    fold: tuple
    neck: tuple
    tassel: tuple
    brim: tuple
    peak: tuple
    base: tuple


# Trace the raised, bent peak, buckled shoulders and hanging fold as one
# silhouette per pose. The cutout includes the whole original fabric outline.
# Brim points run left to right above the forehead, separately from the eye glow.
POSES = {
    "": Pose(
        crown=((80, 162), (85, 144), (94, 137), (91, 126), (109, 103),
               (108, 91), (127, 76), (126, 63), (156, 50), (165, 37),
               (164, 27), (153, 9), (178, 19), (187, 35), (203, 46),
               (205, 54), (219, 66), (219, 77), (229, 91), (224, 110),
               (230, 127), (225, 147), (221, 152), (215, 153), (206, 146), (199, 134),
               (196, 120), (196, 179), (190, 182), (171, 182), (149, 178),
               (120, 173), (97, 169), (84, 166)),
        fold=((194, 72), (199, 69), (205, 72), (211, 78), (229, 91), (238, 152),
              (211, 156), (198, 139), (195, 121), (193, 104)),
        neck=((215, 152), (222, 151), (227, 157), (227, 162), (221, 164), (215, 161)),
        tassel=((219, 162), (226, 162), (234, 174), (242, 190), (241, 194),
                (230, 196), (219, 196), (210, 193), (209, 186), (214, 175)),
        brim=((81, 161), (96, 167), (120, 170), (149, 175), (171, 179), (195, 180)),
        peak=(181, 44), base=(142, 180),
    ),
    "_critical": Pose(
        crown=((113, 161), (116, 145), (125, 138), (122, 126), (139, 113),
               (140, 101), (159, 88), (164, 73), (193, 66), (199, 57),
               (199, 48), (189, 31), (214, 41), (226, 58), (240, 65),
               (242, 77), (255, 91), (253, 103), (260, 114), (252, 131),
               (255, 141), (247, 160), (241, 161), (234, 155), (229, 145), (225, 136),
               (223, 153), (221, 185), (221, 195), (214, 204), (205, 208),
               (187, 208), (163, 201), (142, 189), (124, 177), (115, 167)),
        fold=((219, 96), (226, 95), (234, 96), (242, 104), (260, 106), (263, 161),
              (237, 163), (227, 147), (224, 136), (218, 116)),
        neck=((240, 158), (248, 159), (251, 165), (250, 170), (243, 171), (239, 167)),
        tassel=((242, 169), (250, 170), (254, 179), (261, 195), (261, 200),
                (256, 202), (245, 202), (235, 201), (229, 198), (233, 184)),
        brim=((113, 161), (125, 174), (143, 186), (163, 197), (188, 205), (206, 205), (222, 196)),
        peak=(214, 69), base=(172, 203),
    ),
    "_gloat": Pose(
        crown=((106, 165), (107, 143), (116, 136), (111, 123), (128, 108),
               (125, 98), (139, 87), (140, 76), (167, 62), (175, 50),
               (174, 41), (163, 23), (189, 35), (199, 51), (215, 63),
               (216, 73), (230, 86), (229, 96), (240, 111), (236, 126),
               (246, 142), (244, 162), (239, 168), (231, 170), (223, 166), (214, 160), (208, 152), (202, 139),
               (204, 154), (207, 179), (204, 182), (183, 183), (160, 179),
               (142, 174), (125, 173), (113, 173)),
        fold=((198, 85), (205, 84), (218, 92), (228, 103), (243, 111), (251, 166),
              (230, 172), (212, 163), (203, 148), (201, 132), (198, 112)),
        neck=((231, 165), (239, 165), (243, 170), (243, 174), (237, 177), (231, 174)),
        tassel=((233, 175), (241, 175), (249, 187), (252, 198), (248, 202),
                (240, 205), (233, 204), (228, 198), (227, 189)),
        brim=((108, 164), (118, 170), (140, 171), (161, 177), (184, 180), (205, 180)),
        peak=(186, 63), base=(155, 180),
    ),
}


def coverage(size, contour):
    # BOX only blends pixels touching the contour, keeping the rest byte-exact.
    scale = 4
    mask = Image.new("L", tuple(scale * axis for axis in size))
    ImageDraw.Draw(mask).polygon([(scale * x, scale * y) for x, y in contour], fill=255)
    return np.asarray(mask.resize(size, Image.Resampling.BOX), dtype=np.float32) / 255


def relief_tile(normal):
    tile = normal.resize((384, 384), Image.Resampling.BOX)
    return np.asarray(tile, dtype=np.float32)[:, :, :2] / 127.5 - 1


def smoothstep(low, high, values):
    t = np.clip((values - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def foil_reflections(relief, u, v, slope_x, slope_y):
    # Sample the prototype's own crinkle map in the direction the cap hangs.
    ty, tx = relief.shape[:2]
    ix = np.floor(u * tx).astype(int) % tx
    iy = np.floor(v * ty).astype(int) % ty
    micro_x, micro_y = relief[iy, ix].transpose(2, 0, 1)
    nx = slope_x + micro_x * 3.6
    ny = slope_y - micro_y * 3.6
    inv_length_squared = 1 / (1 + nx * nx + ny * ny)
    rx = 2 * nx * inv_length_squared
    ry = 2 * ny * inv_length_squared
    rz = 2 * inv_length_squared - 1

    # Broad reflected cards shape the silver. Tight edges make the wrinkles read
    # at HUD size and the cool fill ties into the surrounding blue fabric.
    key = smoothstep(0.57, 0.73, -0.56 * rx + 0.57 * ry + 0.60 * rz)
    fill = smoothstep(0.62, 0.84, 0.82 * rx + 0.28 * ry + 0.50 * rz)
    glint = smoothstep(0.81, 0.93, -0.40 * rx + 0.14 * ry + 0.90 * rz)
    return ((52 + 50 * smoothstep(-0.3, 0.7, ry))[..., None] + [0, 6, 17]
            + key[..., None] * [138, 132, 123] + fill[..., None] * [77, 90, 107]
            + glint[..., None] * [71, 69, 65])


def blend(base, layer, weight):
    return base + (layer - base) * weight[..., None]


def paint(original, suffix, relief):
    if original.size != (280, 380):
        raise ValueError("Rem's nightcap contours require 280 x 380 card art")
    pose = POSES[suffix]
    stock = np.asarray(original)
    y, x = np.mgrid[:original.height, :original.width].astype(np.float32) + 0.5
    along = (y - pose.peak[1]) / (pose.base[1] - pose.peak[1])
    center = pose.peak[0] + (pose.base[0] - pose.peak[0]) * along
    across = (x - center) / (25 + 48 * np.clip(along, 0, 1))
    u = 0.38 + (x - center) / 181
    v = 0.16 + along * 0.79

    # Three crossing pleats break up the reflected light at top-bar scale.
    # Offset the central ridge into the bent point and flatten it at the brim.
    dx, dy = x - pose.peak[0], y - pose.peak[1]
    diagonal = np.tanh(3 * np.sin((dy + 0.52 * dx + 0.0018 * dy * dx) / 8.5))
    cross = np.tanh(3 * np.sin((dy - 0.76 * dx) / 12.7))
    ridge = np.tanh((dx + 0.35 * dy + 0.9 * np.maximum(0, -dy)) / 3.5)
    across = np.clip(across, -1, 1)
    forward = foil_reflections(relief, u, v,
                               0.43 * across + 0.26 * ridge + 0.18 * diagonal - 0.18 * cross,
                               0.34 - 0.25 * along - 0.28 * diagonal - 0.25 * cross)
    tucked = foil_reflections(relief, u + 0.37, v, 0.51 + 0.32 * cross, 0.12 - 0.42 * diagonal)
    tucked = tucked * 0.57 + [3, 6, 12]
    foil = blend(forward, tucked, coverage(original.size, pose.fold))

    brim_x, brim_y = zip(*pose.brim)
    from_brim = np.interp(x, brim_x, brim_y) - y
    crease = np.exp(-((from_brim - 8.2) / 2.2) ** 2)
    upper_edge = np.exp(-((from_brim - 4.1) / 1.9) ** 2)
    turnover = np.exp(-((from_brim + 0.15) / 0.95) ** 2)
    foil = foil * (1 - 0.54 * crease - 0.24 * turnover)[..., None]
    foil += upper_edge[..., None] * [69, 68, 64]
    outline = coverage(original.size, pose.crown)
    rim = 1 - np.roll(outline, (2, 3), axis=(0, 1))
    foil += rim[..., None] * [89, 89, 83]

    tx, ty = pose.tassel[0]
    hanging = (y - ty + 4) / 40
    fan = (x - tx - 3 - 3 * hanging) / (3 + 12 * np.maximum(hanging, 0))
    crimp = foil_reflections(relief, u + 0.5, v - 0.18, fan * 0.75 + 0.43 * np.sin(fan * 12),
                              -0.24 + 0.45 * hanging) * 0.81
    collar = crimp * 0.56 + [5, 7, 10]

    # Keep the original contact edge over the face and around the tassel.
    rgb = stock[:, :, :3].astype(np.float32)
    blue_fabric = smoothstep(5, 28, rgb[:, :, 2] - rgb[:, :, 0]) * (stock[:, :, 3] != 0)
    for material, contour in ((collar, pose.neck), (crimp, pose.tassel)):
        rgb = blend(rgb, np.clip(material, 0, 255), coverage(original.size, contour) * blue_fabric)
    modified = stock.copy()
    modified[:, :, :3] = np.rint(rgb).astype(np.uint8)
    alpha = outline * np.maximum(blue_fabric, smoothstep(0, 6, from_brim))
    layer = np.dstack((foil, alpha * 255))
    return Image.alpha_composite(Image.fromarray(modified),
                                 Image.fromarray(np.rint(np.clip(layer, 0, 255)).astype(np.uint8)))
