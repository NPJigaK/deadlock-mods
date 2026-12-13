# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Fit a slanted foil cap to Abrams' mismatched brow horns."""
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from billy.horn_wrap import run

REFERENCE = dict(parts=('abrams.abrams_model', 'abrams.abrams_face_model'),
                 material='abrams_head', bind=(0, 2.696763, -.058705),
                 horn_bounds=((-88.3, 2796.6, -30), (31.3, 2796.6, -29.8)))

# The broken horn sits outside the high side of the brim. The long horn
# catches the low side, drawing the gathered peak over to the left.
PROFILE = [
    (-8, 2825, -58, 112, 116), (-8, 2818, -58, 118, 120),
    (-8, 2816, -58, 126, 124), (-8, 2819, -58, 132, 127),
    (-8, 2825, -58, 134, 129), (-8, 2833, -58, 134, 129),
    (-8, 2839, -58, 133, 128), (-8, 2842, -58, 129, 125),
    (-9, 2847, -58, 130, 125), (-10, 2854, -58, 129, 124),
    (-11, 2861, -58, 128, 123), (-12, 2868, -58, 126, 121),
    (-13, 2875, -58, 124, 120), (-14, 2882, -58, 121, 119),
    (-15, 2889, -58, 118, 117), (-16, 2896, -58, 114, 115),
    (-17, 2903, -58, 109, 111), (-18, 2910, -58, 104, 107),
    (-19, 2917, -58, 98, 102), (-20, 2924, -58, 91, 96),
    (-21, 2931, -58, 83, 89), (-22, 2938, -58, 75, 82),
    (-23, 2945, -58, 66, 74), (-24, 2952, -58, 55, 63),
    (-25, 2959, -58, 42, 49), (-26, 2966, -58, 33, 37),
    (-27, 2973, -58, 26, 28), (-30, 2981, -58, 22, 22),
    (-35, 2990, -57, 19, 18), (-41, 3000, -55, 17, 15),
    (-46, 3010, -53, 15, 12), (-49, 3020, -50, 12, 9),
    (-48, 3029, -47, 9, 7), (-44, 3037, -45, 5, 4),
]


def shape(row, angle, scale):
    # Sweep back around the broken horn and leave the forelock showing.
    notch = np.exp(-((angle-.58)/.36)**2)
    row[:, 2] -= scale*(20*notch + 6)
    row[:, 1] += 15*notch*scale**3
    row[:, 0] += 4*scale*np.sin(angle)
    return row


DESIGN = dict(profile=PROFILE, peak=(-38, 3044, -44), slope=(.24, .12),
              width=134, height_limit=2930, seed=153, shape=shape)

if __name__ == '__main__':
    run('abrams', REFERENCE, DESIGN, (0, 2.81, -.05), .56)
