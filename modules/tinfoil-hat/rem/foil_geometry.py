"""Fold Rem's nightcap in glTF bind space (metres, Y up) before skinning."""

from math import hypot


def _ramp(start, end, value):
    t = min(1., max(0., (value - start) / (end - start)))
    return t * t * (3 - 2 * t)


def _pleat(phase):
    return 4 * abs(phase % 1 - .5) - 1


def foil_position(position, seasonal_trim):
    """Use one continuous fold field across UV splits, trim and crown."""
    x, y, z = position
    # Preserve the contact edge over the eyes. The dangling end needs
    # shallower creases where the cloth narrows around the tassel.
    if y <= 1.323:
        return position
    strength = _ramp(1.323, 1.395, y) * (1 - .72 * _ramp(.125, .212, x))
    fold = strength * (
        .068 * _pleat(8 * y - 4 * x + 3 * z)
        + .054 * _pleat(9 * x + 5 * y - 6 * z)
        + .036 * _pleat(10 * z - 11 * y - 3 * x)
    )
    x_folded, z_folded = x + fold * (x - .04), z + fold * (z - .054)
    if seasonal_trim:
        # Both the cuff and pom-pom are entirely below the pinched area.
        return x_folded, y, z_folded

    # Pull a facet above the bend. The centre vertex survives simplification
    # in both garment variants, even at LOD3. Unequal slopes and a second
    # bend near the point give the pinched metal a broken silhouette.
    u, v = x - .083541, z - .091821
    radius = max(abs(u + .23 * v), abs(.88 * v - .29 * u), .68 * abs(u - v),
                 .75 * abs(u + v))
    lift = .121 * max(0., 1 - radius / .081) ** 1.45 * _ramp(1.505, 1.565, y)
    # Shear horizontal slices after lifting so the hook cannot fold back
    # through itself when the peak bends past its base.
    height = max(0., y + lift - 1.585)
    bend = -.21 * height - .69 * max(0., height - .068)
    return x_folded + bend, y + lift, z_folded + .1 * height


def _cross(a, b):
    x, y, z = a
    i, j, k = b
    return y * k - z * j, z * i - x * k, x * j - y * i


def _unit(vector):
    length = hypot(*vector)
    return tuple(axis / length for axis in vector)


def foil_frame(position, normal, tangent, seasonal_trim):
    """Map the tangent plane through the fold, retaining the UV orientation."""
    def direction(axis):
        # Centre the difference across a few millimetres to round sharp
        # creases slightly. Normalization removes the common step length.
        before = foil_position(tuple(p - .003 * d for p, d in zip(position, axis)), seasonal_trim)
        after = foil_position(tuple(p + .003 * d for p, d in zip(position, axis)), seasonal_trim)
        return tuple(b - a for a, b in zip(before, after))

    along = direction(tangent)
    across = direction(_cross(normal, tangent[:3]))
    return _unit(_cross(along, across)), _unit(along)
