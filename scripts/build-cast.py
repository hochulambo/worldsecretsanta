#!/usr/bin/env python3
"""Split the approved cast art into puppet layers.

Each character keeps the original pixels. A moving part owns its fill, plus
the ink outline and sticker halo that sit closer to that fill than to the body.
The body keeps a short joint overlap so a small motion does not open a hole.
Where a part covered the body, the covered surface is painted back in.
"""

from __future__ import annotations

from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "public" / "art"
OUT = ART / "cast"
QA = Path("/tmp/cast-layers/qa")


def load(name: str) -> np.ndarray:
    return np.array(Image.open(ART / name).convert("RGBA"))


def channels(src: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    # int16 so colour tests such as ``g > r + 8`` cannot wrap around uint8.
    return (
        src[:, :, 0].astype(np.int16),
        src[:, :, 1].astype(np.int16),
        src[:, :, 2].astype(np.int16),
        src[:, :, 3].astype(np.int16),
    )


def dilate(mask: np.ndarray, k: int) -> np.ndarray:
    if k % 2 == 0:
        k += 1
    return np.array(Image.fromarray((mask.astype(np.uint8) * 255)).filter(ImageFilter.MaxFilter(k))) > 0


def erode(mask: np.ndarray, k: int) -> np.ndarray:
    if k % 2 == 0:
        k += 1
    return np.array(Image.fromarray((mask.astype(np.uint8) * 255)).filter(ImageFilter.MinFilter(k))) > 0


def flood(seed: np.ndarray, allowed: np.ndarray) -> np.ndarray:
    """4-connected flood from seed pixels, staying inside allowed."""
    h, w = allowed.shape
    seen = np.zeros((h, w), dtype=bool)
    ys, xs = np.where(seed & allowed)
    queue: deque[tuple[int, int]] = deque(zip(ys.tolist(), xs.tolist()))
    for y, x in list(queue):
        seen[y, x] = True
    while queue:
        y, x = queue.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and allowed[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                queue.append((ny, nx))
    return seen


def polygon_mask(shape: tuple[int, int], points: list[tuple[int, int]]) -> np.ndarray:
    h, w = shape
    im = Image.new("L", (w, h), 0)
    ImageDraw.Draw(im).polygon(points, fill=255)
    return np.array(im) > 0


def save_rgba(arr: np.ndarray, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr).save(path, optimize=True)


def layer_from(src: np.ndarray, mask: np.ndarray) -> np.ndarray:
    out = np.zeros_like(src)
    out[mask] = src[mask]
    return out


def ink_mask(src: np.ndarray) -> np.ndarray:
    r, g, b, a = (src[:, :, i].astype(np.int16) for i in range(4))
    return (a > 80) & (r < 105) & (g < 100) & (b < 100)


def dist_map(mask: np.ndarray, limit: int) -> np.ndarray:
    """Chebyshev distance to the nearest True pixel, capped at limit + 1."""
    dist = np.full(mask.shape, limit + 1, dtype=np.int16)
    if not mask.any():
        return dist
    dist[mask] = 0
    grown = mask.copy()
    for step in range(1, limit + 1):
        grown = dilate(grown, 3)
        newly = grown & (dist > step)
        if not newly.any():
            break
        dist[newly] = step
    return dist


def character_mask(src: np.ndarray) -> np.ndarray:
    """Pixels inside the sticker silhouette, including the art itself."""
    opaque = src[:, :, 3] > 8
    barrier = dilate(opaque, 2)
    h, w = opaque.shape
    seed = np.zeros((h, w), dtype=bool)
    seed[0, :] = True
    seed[-1, :] = True
    seed[:, 0] = True
    seed[:, -1] = True
    exterior = flood(seed, ~barrier)
    return ~exterior


def outer_sticker(src: np.ndarray) -> np.ndarray:
    """White sticker halo outside the ink outlines.

    The flood stops at the ink, then grows back by a couple of pixels so the
    halo sitting against the outline is included. Eye whites and beard stay
    inside their outlines, so they are not treated as sticker.
    """
    alpha = src[:, :, 3]
    dark = ink_mask(src)
    barrier = dilate(dark, 1)
    h, w = alpha.shape
    seed = np.zeros((h, w), dtype=bool)
    seed[0, :] = True
    seed[-1, :] = True
    seed[:, 0] = True
    seed[:, -1] = True
    exterior = flood(seed, ~barrier)
    outside = dilate(exterior, 3)
    return outside & (alpha > 4) & ~dark


def claim(
    src: np.ndarray,
    part_fill: np.ndarray,
    body_fill: np.ndarray,
    region: np.ndarray,
    reach: int = 22,
    slack: int = 2,
) -> np.ndarray:
    """Own the part fill, then outline, sticker and fringe closer to it than to the body."""
    if not part_fill.any():
        raise RuntimeError("part fill is empty")
    alpha = src[:, :, 3]
    dark = ink_mask(src)
    sticker = outer_sticker(src)
    d_part = dist_map(part_fill, reach + 4)
    d_body = dist_map(body_fill, reach + 4) if body_fill.any() else np.full(part_fill.shape, reach + 5, dtype=np.int16)
    fringe = region & (alpha > 0) & ~part_fill & ~body_fill
    nearer = d_part <= d_body + slack
    outline = fringe & nearer & (d_part <= reach) & (dark | sticker | (alpha < 250) | (d_part <= 4))
    owned = (part_fill | outline) & region
    # Keep a one-pixel anti-aliased rim so the cut edge does not sparkle.
    rim = dilate(owned, 3) & region & (alpha > 0) & ~body_fill & (dist_map(owned, 3) <= 2)
    return (owned | rim) & region


def joint_band(part: np.ndarray, anchor: np.ndarray, region: np.ndarray, radius: int) -> np.ndarray:
    return part & region & dilate(anchor, radius)


def lift_part(body: np.ndarray, part: np.ndarray, joint: np.ndarray) -> None:
    """Remove a moving part from the body, leaving the joint overlap in place."""
    body[part & ~joint] = 0


def absorb_fringe(
    src: np.ndarray,
    part: np.ndarray,
    part_fill: np.ndarray,
    body_fill: np.ndarray,
    region: np.ndarray,
    reach: int = 12,
) -> np.ndarray:
    """Give the moving part any outline or sticker the first claim left behind."""
    alpha = src[:, :, 3]
    dark = ink_mask(src)
    sticker = outer_sticker(src)
    fringe = region & (alpha > 0) & ~part & ~body_fill & (dark | sticker | (alpha < 250))
    d_part = dist_map(part | part_fill, reach + 2)
    d_body = dist_map(body_fill, reach + 2) if body_fill.any() else np.full(part.shape, reach + 3, dtype=np.int16)
    add = fringe & (d_part <= reach) & (d_part + 1 <= d_body)
    return part | add


def paint_hole(arr: np.ndarray, hole: np.ndarray, source: np.ndarray) -> None:
    """Fill hole pixels by copying the nearest source colour."""
    if not hole.any() or not source.any():
        return
    h, w = hole.shape
    known = source & (arr[:, :, 3] > 20) & ~hole
    if not known.any():
        return
    pending = hole & (arr[:, :, 3] < 20)
    queue: deque[tuple[int, int]] = deque()
    border = pending & dilate(known, 3)
    ys, xs = np.where(border)
    for y, x in zip(ys.tolist(), xs.tolist()):
        queue.append((y, x))
    filled = known.copy()
    guard = 0
    limit = int(pending.sum()) * 6 + 2000
    while queue and guard < limit:
        guard += 1
        y, x = queue.popleft()
        if not pending[y, x]:
            continue
        y0, y1 = max(0, y - 2), min(h, y + 3)
        x0, x1 = max(0, x - 2), min(w, x + 3)
        patch = filled[y0:y1, x0:x1]
        if not patch.any():
            queue.append((y, x))
            continue
        cols = arr[y0:y1, x0:x1][patch]
        arr[y, x] = np.median(cols, axis=0).astype(np.uint8)
        arr[y, x, 3] = 255
        pending[y, x] = False
        filled[y, x] = True
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and pending[ny, nx]:
                queue.append((ny, nx))
    leftover = hole & (arr[:, :, 3] < 20)
    if leftover.any() and known.any():
        sample = np.median(arr[known], axis=0).astype(np.uint8)
        arr[leftover] = sample
        arr[leftover, 3] = 255


def paint_hole_rows(arr: np.ndarray, hole: np.ndarray, source: np.ndarray) -> None:
    """Fill a covered region from the nearest kept pixel on the same row.

    A present lifted off a jacket leaves a wide hole. Copying sideways keeps
    the coat bands instead of flooding the box colour into the gap.
    """
    if not hole.any() or not source.any():
        paint_hole(arr, hole, source)
        return
    pending = hole & (arr[:, :, 3] < 20)
    h, _w = pending.shape
    for y in range(h):
        xs = np.where(pending[y])[0]
        if len(xs) == 0:
            continue
        src_xs = np.where(source[y] & (arr[y, :, 3] > 20))[0]
        if len(src_xs) == 0:
            continue
        for x in xs.tolist():
            right = src_xs[src_xs >= x]
            left = src_xs[src_xs <= x]
            if len(right):
                sx = int(right[0])
            elif len(left):
                sx = int(left[-1])
            else:
                continue
            arr[y, x] = arr[y, sx]
            arr[y, x, 3] = 255
    leftover = hole & (arr[:, :, 3] < 20)
    if leftover.any():
        paint_hole(arr, leftover, source & (arr[:, :, 3] > 20))


def seal_rest(src: np.ndarray, body: np.ndarray, parts: list[tuple[np.ndarray, np.ndarray]]) -> None:
    """Put missed source pixels back on the nearest owner.

    ``parts`` is a list of (layer, mask). A missed pixel closer to a part than
    to the body is restored on that part, so a moving outline does not stay
    behind as a ghost.
    """
    covered = body[:, :, 3] > 12
    for layer, _mask in parts:
        covered |= layer[:, :, 3] > 12
    missing = (src[:, :, 3] > 20) & ~covered
    if not missing.any():
        return
    body_known = body[:, :, 3] > 12
    d_body = dist_map(body_known, 18) if body_known.any() else np.full(missing.shape, 19, dtype=np.int16)
    claimed = np.zeros(missing.shape, dtype=bool)
    for layer, mask in parts:
        if not mask.any():
            continue
        d_part = dist_map(mask, 18)
        take = missing & ~claimed & (d_part <= 10) & (d_part <= d_body + 1)
        layer[take] = src[take]
        claimed |= take
    body[missing & ~claimed] = src[missing & ~claimed]


def composite(
    body: np.ndarray,
    parts: list[tuple[np.ndarray, float, tuple[float, float]]],
    shifts: list[tuple[float, float]] | None = None,
) -> Image.Image:
    canvas = Image.fromarray(body)
    for i, (part, angle, pivot) in enumerate(parts):
        layer = Image.fromarray(part)
        if angle:
            layer = layer.rotate(angle, resample=Image.Resampling.BICUBIC, center=pivot)
        if shifts and shifts[i] != (0, 0):
            dx, dy = shifts[i]
            layer = layer.transform(
                layer.size,
                Image.Transform.AFFINE,
                (1, 0, -dx, 0, 1, -dy),
                resample=Image.Resampling.BICUBIC,
            )
        canvas.alpha_composite(layer)
    return canvas


def qa_save(im: Image.Image, name: str, crop: tuple[int, int, int, int] | None = None) -> None:
    QA.mkdir(parents=True, exist_ok=True)
    bg = Image.new("RGBA", im.size, (90, 200, 230, 255))
    bg.alpha_composite(im)
    if crop:
        bg = bg.crop(crop)
    bg.convert("RGB").save(QA / name, quality=90)


def rest_mismatch(src: np.ndarray, rest: Image.Image) -> int:
    got = np.array(rest)
    src_on = src[:, :, 3] > 20
    got_on = got[:, :, 3] > 20
    missing = src_on & ~got_on
    extra = got_on & ~src_on
    delta = np.abs(src.astype(np.int16) - got.astype(np.int16)).sum(axis=2)
    changed = src_on & got_on & (delta > 40)
    return int(missing.sum() + extra.sum() + changed.sum())


def hole_report(src: np.ndarray, rest: Image.Image) -> int:
    got = np.array(rest)
    missing = (src[:, :, 3] > 20) & (got[:, :, 3] < 20)
    return int(missing.sum())


def overlay_mask(src: np.ndarray, mask: np.ndarray, name: str, crop: tuple[int, int, int, int] | None = None) -> None:
    vis = src.copy()
    vis[mask] = (np.array([255, 40, 80, 255]) * 0.55 + vis[mask] * 0.45).astype(np.uint8)
    qa_save(Image.fromarray(vis), name, crop)


def build_santa() -> tuple[float, float]:
    src = load("santa-full.png")
    h, w = src.shape[:2]
    r, g, b, al = channels(src)
    opaque = al > 12
    yy, xx = np.mgrid[:h, :w]
    sticker = outer_sticker(src)
    dark = ink_mask(src)
    fill = opaque & ~sticker & ~dark

    arm_poly = polygon_mask(
        (h, w),
        [
            (0, 190),
            (10, 150),
            (70, 140),
            (140, 150),
            (186, 186),
            (198, 240),
            (186, 310),
            (176, 350),
            (196, 400),
            (220, 460),
            (236, 510),
            (228, 556),
            (186, 568),
            (150, 530),
            (110, 470),
            (70, 410),
            (28, 350),
            (4, 280),
            (0, 230),
        ],
    )
    white = opaque & (r > 210) & (g > 210) & (b > 200)
    red = opaque & (r > 145) & (g < 130) & (b < 130)
    skin = opaque & (r > 180) & (g > 115) & (g < 230) & (b > 75) & (b < 190)
    beard = white & ~sticker & (xx > 200) & (yy > 340) & (yy < 580)
    face = fill & (xx > 210) & (yy > 210) & (yy < 400) & ~arm_poly
    torso = fill & (xx > 236) & (yy > 500)
    arm_fill = arm_poly & fill & (skin | red | white) & ~beard & ~face & ~torso
    arm_fill &= ~((xx > 220) & (yy > 500) & red)
    arm_fill = flood(arm_fill & (yy < 360) & (xx < 160), arm_poly & fill & (skin | red | white) & ~beard & ~torso)
    body_fill = fill & ~arm_fill
    arm = claim(src, arm_fill, body_fill, dilate(arm_poly, 20), reach=22, slack=2)
    arm = absorb_fringe(src, arm, arm_fill, body_fill & ~dilate(arm_fill, 1), dilate(arm_poly, 22), reach=14)
    arm &= ~beard & ~face & ~torso
    # The claim was biting into the chest. The sleeve ends at this inner seam.
    seam_y = np.array([430, 454, 470, 486, 502, 518, 540, 568], dtype=np.float32)
    seam_x = np.array([246, 255, 236, 228, 220, 214, 208, 204], dtype=np.float32)
    seam = np.interp(yy.astype(np.float32), seam_y, seam_x)
    arm &= ~((yy >= 430) & (yy <= 575) & (xx > seam + 1))

    overlay_mask(src, arm, "santa_mask.jpg", (0, 140, 320, 580))

    ex, ey = 206.0, 512.0
    joint = joint_band(arm, torso | (red & (xx > 188) & (yy > 470)), (yy > 448) & (xx > 140), 30)

    body = src.copy()
    # Lift the sleeve. The chest stays, and the inner sleeve stays on the body
    # so a small wave does not open a sky gap along the shoulder.
    lift_part(body, arm, np.zeros_like(arm))

    sil = character_mask(src)
    # Keep a band of the inner sleeve on the body, from the cuff down to the
    # shoulder. The moving arm still owns the same pixels, so the rest pose
    # stays sealed and a few degrees of wave stay covered.
    root = np.zeros_like(arm)
    for y in range(250, 575):
        xs = np.where(arm[y] & (src[y, :, 3] > 8) & ~face[y] & ~beard[y])[0]
        if len(xs) == 0:
            continue
        inner = int(xs.max())
        lo = max(0, inner - 32)
        root[y, lo : inner + 1] = True
    root &= sil & ~face & ~beard & (src[:, :, 3] > 8)
    root |= arm & sil & (yy > 430) & (yy < 580) & (xx >= seam - 28) & ~face & ~beard
    body[root] = src[root]
    bridge = np.zeros(arm.shape, dtype=bool)
    for y in range(300, 580):
        stay = np.where((body[y, :, 3] > 40) & (xx[y] > 150) & (face[y] | beard[y] | red[y] | white[y]))[0]
        arm_xs = np.where(arm[y] & (src[y, :, 3] > 8))[0]
        if len(stay) == 0 or len(arm_xs) == 0:
            continue
        left = int(stay.min())
        inner = int(arm_xs.max())
        if inner >= left - 1:
            continue
        sample = src[y, min(w - 1, inner)].copy()
        if int(sample[3]) < 20:
            sample = body[y, left].copy()
        for x in range(inner + 1, left):
            if face[y, x] or beard[y, x]:
                continue
            if body[y, x, 3] >= 20:
                continue
            body[y, x] = sample
            body[y, x, 3] = 255
            bridge[y, x] = True
    body[root] = src[root]

    part = layer_from(src, arm)
    seal_rest(src, body, [(part, arm)])
    # Sleeve pixels beyond the overlap band ghost when the arm waves.
    leftover = (body[:, :, 3] > 8) & dilate(arm, 3) & ~root & ~bridge & ~beard & ~face & (xx < 236) & (yy < 575)
    part[leftover & (src[:, :, 3] > 0)] = src[leftover & (src[:, :, 3] > 0)]
    body[leftover] = 0
    stray = (part[:, :, 3] > 8) & (beard | face)
    part[stray & (body[:, :, 3] > 8)] = 0
    missing = (src[:, :, 3] > 20) & (body[:, :, 3] < 12) & (part[:, :, 3] < 12)
    part[missing & arm] = src[missing & arm]
    body[missing & ~arm] = src[missing & ~arm]
    body[root] = src[root]
    # Close the contact line between the kept sleeve and the cheek. A wave
    # pulls the moving outline away, and a one-pixel rest gap becomes a slit.
    for y in range(250, 560):
        opaque = np.where(body[y, :, 3] > 20)[0]
        if len(opaque) < 2:
            continue
        left = int(opaque[0])
        if left > 230:
            continue
        x = left
        while x < 250:
            if body[y, x, 3] > 20:
                x += 1
                continue
            start = x
            while x < 250 and body[y, x, 3] <= 20:
                x += 1
            if x >= 250 or x - start > 8:
                break
            sample = src[y, start - 1].copy() if start > 0 else body[y, x].copy()
            for gx in range(start, x):
                if src[y, gx, 3] > 8 and not face[y, gx]:
                    body[y, gx] = src[y, gx]
                else:
                    body[y, gx] = sample
                    body[y, gx, 3] = 255
                if part[y, gx, 3] < 12 and arm[y, gx]:
                    part[y, gx] = src[y, gx]
    # The upper sleeve meets the ear. Keep that contact on the body so a
    # raised wave does not open a sky slit beside the cheek.
    for y in range(255, 430):
        stub = np.where((body[y, :, 3] > 20) & (xx[y] < 230) & ~face[y] & ~beard[y])[0]
        if len(stub) == 0:
            continue
        right = int(stub.max())
        ahead = np.where((src[y, :, 3] > 20) & (xx[y] > right) & (face[y] | beard[y] | skin[y] | (xx[y] > 200)))[0]
        if len(ahead) == 0:
            continue
        target = int(ahead.min())
        if target - right > 16:
            continue
        sample = body[y, right].copy()
        for x in range(right + 1, target + 1):
            if body[y, x, 3] > 20:
                continue
            if src[y, x, 3] > 8 and not skin[y, x]:
                body[y, x] = src[y, x]
            else:
                body[y, x] = sample
                body[y, x, 3] = 255
    # The kept sleeve stops short of the ear. A raised wave pulls the moving
    # outline away and the gap becomes a sky slit, so the body keeps a bridge
    # of sleeve and cuff under the arm.
    face_edge = face | beard | skin
    for y in range(248, 530):
        stub = np.where((body[y, :, 3] > 20) & (xx[y] < 250) & ~face[y] & ~beard[y])[0]
        if len(stub) == 0:
            continue
        right = int(stub.max())
        ahead = np.where((body[y, :, 3] > 20) & (xx[y] > right + 1) & (face_edge[y] | beard[y] | (xx[y] > 205)))[0]
        if len(ahead) == 0:
            continue
        target = int(ahead.min())
        gap = target - right
        if gap <= 1 or gap > 36:
            continue
        sample = body[y, right].copy()
        for x in range(right + 1, target):
            if body[y, x, 3] > 20:
                continue
            if src[y, x, 3] > 8 and not skin[y, x] and not face[y, x]:
                body[y, x] = src[y, x]
            else:
                body[y, x] = sample
                body[y, x, 3] = 255
            if part[y, x, 3] < 12 and src[y, x, 3] > 8 and arm[y, x]:
                part[y, x] = src[y, x]
    # The cuff beside the ear is only on the moving arm. A raised wave slides
    # it off the cheek and leaves a hole, so the body keeps that cuff band.
    for y in range(214, 268):
        arm_xs = np.where((part[y, :, 3] > 20) & (xx[y] < 230))[0]
        if len(arm_xs) == 0:
            continue
        inner = int(arm_xs.max())
        lo = max(0, inner - 36)
        for x in range(lo, min(w, inner + 8)):
            if skin[y, x] or face[y, x]:
                continue
            if src[y, x, 3] > 8 and (part[y, x, 3] > 8 or arm[y, x] or body[y, x, 3] < 20):
                if body[y, x, 3] < 20:
                    body[y, x] = src[y, x]
        # Close any remaining gap from the cuff to the ear.
        stub = np.where((body[y, :, 3] > 20) & (xx[y] < 230) & ~skin[y] & ~face[y])[0]
        if len(stub) == 0:
            continue
        right = int(stub.max())
        ahead = np.where((src[y, :, 3] > 20) & (xx[y] > right) & (skin[y] | face[y] | beard[y] | (xx[y] > 200)))[0]
        if len(ahead) == 0:
            continue
        target = int(ahead.min())
        if target - right <= 1 or target - right > 40:
            continue
        sample = body[y, right].copy()
        for x in range(right + 1, target):
            if body[y, x, 3] > 20 or skin[y, x] or face[y, x]:
                continue
            if src[y, x, 3] > 8:
                body[y, x] = src[y, x]
            else:
                body[y, x] = sample
                body[y, x, 3] = 255
    # A raised wave slides the cuff off the ear. Keep the inner cuff, and a
    # short bridge to the ear, on the body. Only pixels the resting arm covers
    # are painted, so the rest pose stays the same.
    arm_cover = part[:, :, 3] > 12
    face_zone = face | beard | skin | ((src[:, :, 3] > 20) & (xx > 198) & (yy > 190) & (yy < 430) & ~arm)
    near_face = dist_map(face_zone, 32) <= 26
    inner_cuff = arm_cover & near_face & (yy > 200) & (yy < 360) & (xx < 230) & ~skin & ~face
    body[inner_cuff] = part[inner_cuff]
    for y in range(220, 360):
        arm_xs = np.where(arm_cover[y] & (xx[y] < 230))[0]
        ear_xs = np.where(face_zone[y] & (xx[y] > 180))[0]
        if len(arm_xs) == 0 or len(ear_xs) == 0:
            continue
        right = int(arm_xs.max())
        ear_left = int(ear_xs.min())
        if ear_left <= right + 1 or ear_left - right > 30:
            continue
        sample = part[y, right].copy()
        if int(sample[3]) < 20:
            sample = np.array([255, 252, 250, 255], dtype=body.dtype)
        for x in range(right + 1, ear_left):
            if skin[y, x] or face[y, x] or body[y, x, 3] > 20:
                continue
            # Stay under the resting arm, including a one-pixel fringe.
            if not arm_cover[y, max(0, x - 1) : min(w, x + 2)].any() and src[y, x, 3] < 8:
                # The gap itself is sky in the source. Paint it only when the
                # resting arm covers this pixel or its neighbours.
                covered = False
                for dx in range(-2, 3):
                    nx = x + dx
                    if 0 <= nx < w and arm_cover[y, nx]:
                        covered = True
                        break
                if not covered:
                    continue
            if src[y, x, 3] > 8 and not skin[y, x]:
                body[y, x] = src[y, x]
            else:
                body[y, x] = sample
                body[y, x, 3] = 255
    # The waving hand must leave the body, or its outline ghosts when the arm
    # moves. The inner cuff stays, and a short bridge reaches the cheek, so a
    # wave up to about 10 degrees does not open a sky slit.
    # Palm and fingers travel with the arm. Only the cuff beside the cheek stays.
    waving_hand = (yy < 400) & (xx < 168) & ~face & ~beard & ~((xx >= 158) & white)
    body[waving_hand] = 0
    inner_cuff = (part[:, :, 3] > 12) & (yy >= 188) & (yy <= 410) & (xx >= 158) & (xx <= 216) & ~face & ~beard
    body[inner_cuff] = part[inner_cuff]
    for y in range(196, 400):
        stub = np.where((body[y, :, 3] > 20) & (xx[y] >= 158) & (xx[y] < 220) & ~face[y] & ~beard[y])[0]
        cheek = np.where((body[y, :, 3] > 20) & (xx[y] > 188) & (face[y] | beard[y] | skin[y] | (xx[y] >= 200)))[0]
        if len(stub) == 0 or len(cheek) == 0:
            continue
        right = int(stub.max())
        target = int(cheek.min())
        if target <= right + 1 or target - right > 34:
            continue
        sample = body[y, right].copy()
        for x in range(right + 1, target):
            if body[y, x, 3] > 20 or face[y, x] or beard[y, x]:
                continue
            # Stay under the resting arm so the rest pose does not grow a new edge.
            if part[y, x, 3] < 12 and src[y, x, 3] < 8:
                covered = part[y, max(0, x - 2) : min(w, x + 3), 3].max() > 12
                if not covered:
                    continue
            if src[y, x, 3] > 8 and not skin[y, x]:
                body[y, x] = src[y, x]
            else:
                body[y, x] = sample
                body[y, x, 3] = 255
    # Rest pose still has to match the approved drawing.
    missing = (src[:, :, 3] > 20) & (body[:, :, 3] < 12) & (part[:, :, 3] < 12)
    part[missing & (arm | (xx < 210) & (yy < 560))] = src[missing & (arm | (xx < 210) & (yy < 560))]
    body[missing & (body[:, :, 3] < 12) & (part[:, :, 3] < 12)] = src[missing & (part[:, :, 3] < 12)]

    save_rgba(body, OUT / "santa-body.png")
    save_rgba(part, OUT / "santa-arm.png")

    rest = composite(body, [(part, 0, (ex, ey))])
    print("santa rest mismatch", rest_mismatch(src, rest), "holes", hole_report(src, rest), "arm", int(arm.sum()), "joint", int(joint.sum()))
    qa_save(rest, "santa_rest.jpg", (0, 140, 380, 680))
    qa_save(Image.fromarray(body), "santa_body.jpg", (0, 140, 380, 680))
    qa_save(Image.fromarray(part), "santa_arm.jpg", (0, 140, 320, 620))
    for ang in (-8, 10):
        frame = composite(body, [(part, ang, (ex, ey))])
        qa_save(frame, f"santa_{ang}.jpg", (0, 140, 380, 680))
        qa_save(frame, f"santa_{ang}_zoom.jpg", (0, 160, 300, 580))
        qa_save(frame, f"santa_{ang}_shoulder.jpg", (140, 430, 280, 580))
    return ex, ey


def build_reindeer() -> dict[str, tuple[float, float]]:
    src = load("reindeer.png")
    h, w = src.shape[:2]
    r, g, b, al = channels(src)
    opaque = al > 12
    yy, xx = np.mgrid[:h, :w]
    sticker = outer_sticker(src)
    dark = ink_mask(src)
    fill = opaque & ~sticker & ~dark

    pink = opaque & (r > 200) & (g > 90) & (g < 210) & (b > 90) & (b < 200) & (r > g + 16) & ~sticker
    brown = opaque & (r > 90) & (r < 220) & (g > 35) & (g < 170) & (b < 120) & (r > g + 8) & ~sticker
    tongue_pink = opaque & (r > 185) & (g > 55) & (g < 180) & (b > 65) & (b < 180) & (r > g + 28) & ~sticker
    tongue_line = opaque & (b > r + 8) & (b > 90) & (g > 70) & ~sticker
    scarf = opaque & (g > 90) & (g > r + 8) & (b < 160) & ~sticker

    head = polygon_mask(
        (h, w),
        [
            (176, 236),
            (210, 214),
            (310, 212),
            (360, 236),
            (384, 286),
            (388, 360),
            (364, 420),
            (300, 444),
            (214, 440),
            (176, 396),
            (168, 330),
            (168, 268),
        ],
    )
    left_region = polygon_mask(
        (h, w),
        [(0, 250), (8, 200), (60, 186), (130, 196), (176, 226), (186, 270), (176, 318), (130, 348), (60, 350), (8, 324), (0, 286)],
    )
    right_region = polygon_mask(
        (h, w),
        [(338, 220), (352, 164), (404, 142), (468, 150), (512, 186), (518, 236), (496, 292), (440, 322), (368, 314), (338, 274), (334, 230)],
    )
    tongue_region = polygon_mask(
        (h, w),
        [(300, 400), (332, 392), (374, 402), (390, 428), (380, 464), (342, 476), (306, 460), (294, 428)],
    )
    tail_region = polygon_mask(
        (h, w),
        [(2, 450), (28, 412), (86, 408), (128, 444), (136, 516), (112, 562), (48, 572), (6, 534), (0, 480)],
    )

    head_core = erode(head & fill & brown, 8)
    left_seed = (pink | brown) & left_region & (xx < 150)
    left_allowed = dilate(left_region, 10) & opaque & ~head_core & (xx < 188)
    left_fill = flood(left_seed, left_allowed & fill & (pink | brown))
    right_seed = (pink | brown) & right_region & (xx > 380)
    right_allowed = dilate(right_region, 10) & opaque & ~head_core & (xx > 330)
    right_fill = flood(right_seed, right_allowed & fill & (pink | brown))

    tongue_seed = (tongue_pink | tongue_line) & tongue_region
    tongue_allowed = dilate(tongue_region, 5) & opaque & ~scarf & ~(brown & ~tongue_region) & (yy > 396) & (yy < 474)
    tongue_fill = flood(tongue_seed, tongue_allowed & (tongue_pink | tongue_line | dark))
    tongue_fill &= tongue_pink | tongue_line

    tail_seed = brown & tail_region & (xx < 100) & (yy > 450) & (yy < 540)
    tail_allowed = dilate(tail_region, 8) & opaque & (xx < 140) & ~scarf
    body_core = erode(brown & (xx > 128) & (yy > 450) & (yy < 620), 6)
    tail_fill = flood(tail_seed, tail_allowed & fill & brown & ~body_core)

    body_fill = fill & ~left_fill & ~right_fill & ~tongue_fill & ~tail_fill
    left_ear = claim(src, left_fill, body_fill | head_core, dilate(left_region, 16), reach=20)
    left_ear = absorb_fringe(src, left_ear, left_fill, body_fill | head_core, dilate(left_region, 18), reach=12)
    left_ear &= ~head_core & (xx < 196)
    right_ear = claim(src, right_fill, body_fill | head_core, dilate(right_region, 16), reach=20)
    right_ear = absorb_fringe(src, right_ear, right_fill, body_fill | head_core, dilate(right_region, 18), reach=12)
    right_ear &= ~head_core & (xx > 322)
    tongue = claim(src, tongue_fill, body_fill | scarf | (brown & ~tongue_region), dilate(tongue_region, 8), reach=12, slack=1)
    tongue &= dilate(tongue_region, 6) & ~scarf & ~(brown & ~dilate(tongue_fill, 4))
    leg = brown & (xx > 126) & (yy > 548)
    tail = claim(src, tail_fill, body_fill | leg | body_core, dilate(tail_region, 14), reach=18)
    tail = absorb_fringe(src, tail, tail_fill, body_fill | leg | body_core, dilate(tail_region, 16), reach=12)
    tail &= ~leg & ~body_core & (xx < 138)

    overlay_mask(src, left_ear, "reindeer_mask_l.jpg", (0, 180, 210, 360))
    overlay_mask(src, right_ear, "reindeer_mask_r.jpg", (310, 140, 520, 340))
    overlay_mask(src, tongue, "reindeer_mask_t.jpg", (280, 380, 400, 490))
    overlay_mask(src, tail, "reindeer_mask_tail.jpg", (0, 400, 160, 580))

    body = src.copy()
    left_joint = joint_band(left_ear, head_core | (brown & head), (xx > 124) & (xx < 206), 34)
    right_joint = joint_band(right_ear, head_core | (brown & head), (xx > 312) & (xx < 394), 32)
    tail_joint = joint_band(tail, brown & (xx > 108) & (yy > 460) & (yy < 560) & ~tail_fill, (xx > 96), 22)
    lift_part(body, left_ear, left_joint)
    lift_part(body, right_ear, right_joint)
    lift_part(body, tail, tail_joint)
    # Paint the head back under each ear so a small flap does not open a white notch.
    head_brown = (brown & head & (src[:, :, 3] > 8)) | head_core
    for ear in (left_ear, right_ear):
        hole = dilate(ear, 4) & dilate(head, 6) & character_mask(src) & (body[:, :, 3] < 20)
        paint_hole(body, hole, head_brown & (body[:, :, 3] > 40))

    body[tongue] = 0
    mouth_hole = dilate(tongue, 2) & character_mask(src) & (body[:, :, 3] < 20)
    mouth_src = (body[:, :, 3] > 40) & brown & ~tongue & ~tongue_region
    paint_hole(body, mouth_hole, mouth_src)
    mouth_rim = dilate(tongue_region, 8) & dark & ~tongue_fill & (src[:, :, 3] > 0)
    body[mouth_rim] = src[mouth_rim]

    left_layer = layer_from(src, left_ear)
    right_layer = layer_from(src, right_ear)
    tongue_layer = layer_from(src, tongue)
    tail_layer = layer_from(src, tail)
    seal_rest(
        src,
        body,
        [(left_layer, left_ear), (right_layer, right_ear), (tongue_layer, tongue), (tail_layer, tail)],
    )
    # The tongue has to leave the muzzle, or a wag shows two tongues. The mouth
    # rim stays, and the hole under the tongue is painted with the muzzle.
    tongue_move = (tongue_layer[:, :, 3] > 8) & ~mouth_rim
    body[tongue_move] = 0
    mouth_hole = dilate(tongue_move, 2) & character_mask(src) & (body[:, :, 3] < 20) & ~mouth_rim
    paint_hole(body, mouth_hole, (body[:, :, 3] > 40) & brown & ~tongue_region)
    body[mouth_rim] = src[mouth_rim]

    save_rgba(body, OUT / "reindeer-body.png")
    save_rgba(left_layer, OUT / "reindeer-ear-left.png")
    save_rgba(right_layer, OUT / "reindeer-ear-right.png")
    save_rgba(tongue_layer, OUT / "reindeer-tongue.png")
    save_rgba(tail_layer, OUT / "reindeer-tail.png")

    pivots = {
        "left": (158.0, 276.0),
        "right": (362.0, 246.0),
        "tongue": (342.0, 408.0),
        "tail": (112.0, 498.0),
    }
    rest_parts = [
        (tail_layer, 0, pivots["tail"]),
        (left_layer, 0, pivots["left"]),
        (right_layer, 0, pivots["right"]),
        (tongue_layer, 0, pivots["tongue"]),
    ]
    rest = composite(body, rest_parts)
    print(
        "reindeer rest mismatch",
        rest_mismatch(src, rest),
        "holes",
        hole_report(src, rest),
        "counts",
        int(left_ear.sum()),
        int(right_ear.sum()),
        int(tongue.sum()),
        int(tail.sum()),
    )
    qa_save(rest, "reindeer_rest.jpg")
    qa_save(
        composite(
            body,
            [
                (tail_layer, 12, pivots["tail"]),
                (left_layer, -10, pivots["left"]),
                (right_layer, 10, pivots["right"]),
                (tongue_layer, 0, pivots["tongue"]),
            ],
            shifts=[(0, 0), (0, 0), (0, 0), (0, 6)],
        ),
        "reindeer_moved.jpg",
    )
    qa_save(Image.fromarray(body), "reindeer_body.jpg")
    qa_save(Image.fromarray(left_layer), "reindeer_ear_left.jpg", (0, 170, 210, 360))
    qa_save(Image.fromarray(right_layer), "reindeer_ear_right.jpg", (310, 140, 520, 340))
    qa_save(Image.fromarray(tongue_layer), "reindeer_tongue.jpg", (280, 380, 410, 500))
    qa_save(Image.fromarray(tail_layer), "reindeer_tail.jpg", (0, 400, 160, 580))
    qa_save(Image.fromarray(body), "reindeer_body_head.jpg", (120, 200, 420, 480))
    return pivots


def rebuild_cane_under_hand(src: np.ndarray, cane: np.ndarray, hand: np.ndarray) -> np.ndarray:
    """Paint the candy-cane shaft back in where the gripping hand covers it."""
    layer = layer_from(src, cane)
    h, w = cane.shape
    r, g, b, al = channels(src)
    cane_colour = cane & (((r > 140) & (g < 140) & (b < 150)) | ((r > 190) & (g > 190) & (b > 180)) | ink_mask(src) | outer_sticker(src))
    hidden = hand & dilate(cane | cane_colour, 18)
    visible = cane_colour & ~hand
    for y, x in zip(*np.where(hidden)):
        best = None
        for dy in range(1, 90):
            for yy in (y - dy, y + dy):
                if 0 <= yy < h and visible[yy, x]:
                    best = (yy, x)
                    break
            if best:
                break
        if best is None:
            ys, xs = np.where(visible)
            if len(ys) == 0:
                continue
            i = int(np.argmin((ys - y) ** 2 + (xs - x) ** 2))
            best = (int(ys[i]), int(xs[i]))
        layer[y, x] = src[best]
    shaft = layer[:, :, 3] > 20
    gap = dilate(shaft, 5) & ~shaft & dilate(hand, 8) & (src[:, :, 3] > 0)
    for y, x in zip(*np.where(gap)):
        ys, xs = np.where(shaft[max(0, y - 6) : y + 7, max(0, x - 6) : x + 7])
        if len(ys) == 0:
            continue
        yy = int(ys[0] + max(0, y - 6))
        xx = int(xs[0] + max(0, x - 6))
        layer[y, x] = layer[yy, xx]
    return layer


def build_elf_grin() -> tuple[float, float]:
    src = load("elf-grin.png")
    h, w = src.shape[:2]
    r, g, b, al = channels(src)
    opaque = al > 12
    yy, xx = np.mgrid[:h, :w]
    sticker = outer_sticker(src)
    dark = ink_mask(src)

    red = opaque & (r > 145) & (g < 130) & (b < 140)
    white = opaque & (r > 190) & (g > 190) & (b > 180)
    green = opaque & (g > 78) & (g > r + 3) & (b < 175)
    pale = opaque & (g > 130) & (r > 120) & (b < 195) & (g + 10 > r)
    skin = opaque & (r > 175) & (g > 110) & (g < 215) & (b > 70) & (b < 185) & (r > g + 6) & ~green

    hand_poly = polygon_mask(
        (h, w),
        [(68, 372), (114, 358), (180, 372), (202, 414), (192, 482), (148, 514), (86, 510), (62, 466), (60, 404)],
    )
    ear_poly = polygon_mask(
        (h, w),
        [
            (112, 246),
            (154, 226),
            (216, 230),
            (268, 254),
            (286, 304),
            (278, 360),
            (246, 404),
            (194, 420),
            (144, 406),
            (112, 366),
            (102, 316),
            (104, 268),
        ],
    )
    cane_poly = polygon_mask(
        (h, w),
        [
            (0, 268),
            (4, 208),
            (46, 190),
            (108, 196),
            (146, 232),
            (150, 292),
            (138, 352),
            (164, 396),
            (184, 440),
            (186, 510),
            (176, 590),
            (170, 668),
            (156, 708),
            (92, 712),
            (78, 660),
            (90, 560),
            (94, 468),
            (80, 396),
            (48, 352),
            (8, 342),
            (0, 308),
        ],
    )

    elf_green = flood(green & (xx > 175) & (yy > 250), (green | pale) & (xx > 150))
    hand_fill = flood(hand_poly & (green | pale) & (xx < 196), dilate(hand_poly, 8) & (green | pale) & (xx < 204) & ~elf_green)
    ear_fill = flood(ear_poly & skin & (xx > 118), dilate(ear_poly, 6) & skin & (xx > 108) & ~cane_poly)
    if not ear_fill.any():
        ear_fill = ear_poly & skin

    cane_seed = cane_poly & (red | white) & ~hand_fill & (xx < 176) & (yy > 196) & (yy < 710)
    cane_allowed = dilate(cane_poly, 10) & opaque & ~hand_fill & ~ear_fill & ~elf_green & (xx < 192) & (yy > 188) & (yy < 716)
    cane_fill = flood(cane_seed, cane_allowed & (red | white | dark))
    # Outline and sticker belong to whichever fill they sit closer to.
    fringe = cane_allowed & (dark | sticker | (al < 250) | red | white) & ~hand_fill & ~ear_fill & ~elf_green
    d_cane = dist_map(cane_fill, 20)
    d_keep = dist_map(hand_fill | ear_fill | elf_green, 20)
    cane = cane_fill | (fringe & (d_cane <= 14) & (d_cane <= d_keep + 1))
    cane &= ~hand_fill & ~ear_fill & ~elf_green

    hand = flood(hand_fill, dilate(hand_poly, 10) & opaque & ~cane_fill & ~elf_green & (xx < 206))
    hand &= ~cane & ~ear_fill & (xx < 206)
    # Keep the green grip, including its outline, off the cane.
    hand |= dilate(hand_fill, 4) & opaque & ~cane_fill & ~ear_fill & (xx < 206) & ~elf_green
    # The grip is wider than the first flood. Any green finger beside the shaft
    # belongs to the hand, otherwise it rides along when the cane swings.
    grip = dilate(hand_fill | hand, 12) & opaque & (green | pale | dark | sticker) & (xx < 208) & ~elf_green & ~cane_fill
    grip &= dist_map(hand_fill | hand, 16) <= dist_map(cane_fill, 16) + 3
    hand |= grip
    hand &= ~cane & ~ear_fill

    ear = dilate(ear_fill | (ear_poly & skin), 8) & opaque & (xx > 100) & (yy > 216) & (yy < 426)
    ear &= ~cane_fill & ~hand_fill
    ear &= dist_map(ear_fill | (ear_poly & skin), 16) <= dist_map(cane_fill, 16) + 2
    ear |= ear_poly & opaque & ~cane_fill & ~hand & (xx > 108) & (yy > 220) & (yy < 420)
    cane &= ~ear
    hand &= ~ear

    overlay_mask(src, cane, "elf_grin_mask_cane.jpg", (0, 200, 220, 720))
    overlay_mask(src, hand, "elf_grin_mask_hand.jpg", (50, 350, 210, 520))
    overlay_mask(src, ear, "elf_grin_mask_ear.jpg", (90, 210, 300, 430))

    body = src.copy()
    body[cane & ~hand & ~ear] = 0
    body[ear] = src[ear]
    body[hand] = src[hand]
    # Sleeve and torso stay put even where the cane passes in front.
    sleeve = opaque & (xx > 168) & (yy > 350) & (yy < 545) & ~cane
    body[sleeve] = src[sleeve]

    grip_colour = (green | pale) & dilate(hand, 8) & (xx < 208) & ~elf_green
    # Clear the grip first, then paint the shaft back in. Clearing afterwards
    # would punch the rebuilt shaft out again.
    cane_layer = layer_from(src, cane)
    cane_layer[ear | hand | grip_colour] = 0
    cane_layer = rebuild_cane_under_hand(src, cane_layer[:, :, 3] > 8, hand | grip_colour)
    cane_layer[ear | hand | grip_colour] = 0
    cane_layer = rebuild_cane_under_hand(src, (cane_layer[:, :, 3] > 8) | cane, hand | grip_colour)
    cane_layer[ear | hand | grip_colour] = 0
    # Drop stray crumbs that are not part of the cane.
    cane_keep = flood(cane_fill & (cane_layer[:, :, 3] > 8), cane_layer[:, :, 3] > 8)
    cane_layer[~cane_keep] = 0
    hand_layer = layer_from(src, hand | grip_colour)

    # Anything still missing from the rest pose goes back on the body, unless it is cane.
    covered = (body[:, :, 3] > 12) | (cane_layer[:, :, 3] > 12) | (hand_layer[:, :, 3] > 12)
    missing = (src[:, :, 3] > 20) & ~covered
    miss_cane = missing & cane
    cane_layer[miss_cane] = src[miss_cane]
    body[missing & ~miss_cane] = src[missing & ~miss_cane]
    body[ear] = src[ear]
    body[hand] = src[hand]
    cane_layer[ear | hand | grip_colour] = 0
    # Hand covers the grip. Cane pixels and the cane halo must leave the body,
    # otherwise a dashed outline stays behind when the cane swings.
    cane_on = cane_layer[:, :, 3] > 8
    halo = dilate(cane_on | cane, 4) & (body[:, :, 3] > 0) & ~hand & ~ear & ~elf_green & (xx < 190)
    halo &= dist_map(cane_on | cane, 8) <= dist_map(elf_green | ear | hand, 8) + 1
    body[cane & ~hand & ~ear] = 0
    body[halo] = 0
    faint = (body[:, :, 3] > 0) & (body[:, :, 3] < 48) & dilate(cane_on | cane, 6) & ~hand & ~ear & ~elf_green & (xx < 190)
    body[faint] = 0
    # Dashed cane crumbs sit left of the elf and are not part of the hand or ear.
    crumb = (body[:, :, 3] > 0) & (xx < 168) & (yy > 190) & (yy < 720) & ~hand & ~ear & ~elf_green
    crumb &= ~dilate(elf_green | skin | ear, 3)
    body[crumb] = 0
    body[ear] = src[ear]
    body[hand] = src[hand]
    # The dashed cane outline sits left of the elf. If it stays on the body it
    # shows as a ghost when the cane swings, so it moves onto the cane layer.
    cane_on = (cane_layer[:, :, 3] > 8) | cane
    elf_keep = elf_green | ear | hand | skin | grip_colour | (xx >= 176)
    near_cane = dist_map(cane_on, 18) <= 14
    ghost = (body[:, :, 3] > 0) & near_cane & ~elf_keep & (xx < 176) & (yy > 188) & (yy < 716)
    ghost &= dist_map(cane_on, 18) + 1 <= dist_map(elf_green | ear | hand | skin, 18)
    cane_layer[ghost & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)] = src[ghost & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)]
    body[ghost] = 0
    body[ear] = src[ear]
    body[hand] = src[hand]
    # Rest pose: any source pixel the cleanup dropped goes back on its owner.
    covered = (body[:, :, 3] > 12) | (cane_layer[:, :, 3] > 12) | (hand_layer[:, :, 3] > 12)
    missing = (src[:, :, 3] > 20) & ~covered
    cane_owner = missing & ~elf_keep & (xx < 176) & (dist_map((cane_layer[:, :, 3] > 8) | cane, 18) <= 14)
    cane_layer[cane_owner] = src[cane_owner]
    hand_layer[missing & (hand | grip_colour)] = src[missing & (hand | grip_colour)]
    still = (src[:, :, 3] > 20) & (body[:, :, 3] < 12) & (cane_layer[:, :, 3] < 12) & (hand_layer[:, :, 3] < 12)
    body[still & ~cane_owner & (elf_keep | (xx >= 176))] = src[still & ~cane_owner & (elf_keep | (xx >= 176))]
    leftover = (src[:, :, 3] > 20) & (body[:, :, 3] < 12) & (cane_layer[:, :, 3] < 12) & (hand_layer[:, :, 3] < 12)
    cane_layer[leftover & ~elf_keep & (xx < 176)] = src[leftover & ~elf_keep & (xx < 176)]
    body[leftover & (elf_keep | (xx >= 176))] = src[leftover & (elf_keep | (xx >= 176))]
    cane_layer[ear | hand | grip_colour] = 0
    # Drop cane crumbs that are not connected to the shaft.
    cane_keep = flood(cane_fill & (cane_layer[:, :, 3] > 8), cane_layer[:, :, 3] > 8)
    cane_layer[~cane_keep] = 0
    # Anything the flood dropped that the rest pose still needs goes back on the body
    # only when it is part of the elf, never the cane outline.
    rest_missing = (src[:, :, 3] > 20) & (body[:, :, 3] < 12) & (cane_layer[:, :, 3] < 12) & (hand_layer[:, :, 3] < 12)
    body[rest_missing & (elf_keep | (xx >= 176))] = src[rest_missing & (elf_keep | (xx >= 176))]
    cane_layer[rest_missing & ~elf_keep & (xx < 176) & (dist_map(cane_layer[:, :, 3] > 8, 8) <= 6)] = src[
        rest_missing & ~elf_keep & (xx < 176) & (dist_map(cane_layer[:, :, 3] > 8, 8) <= 6)
    ]
    # A second pass catches outline crumbs the first distance test left on the
    # body beside the ear. The hand and the ear themselves stay put.
    cane_on = cane_layer[:, :, 3] > 8
    hand_keep = hand | grip_colour | (hand_layer[:, :, 3] > 8)
    ear_keep = ear | (skin & (yy > 210) & (yy < 430) & (xx > 100))
    crumbs = (body[:, :, 3] > 0) & (dist_map(cane_on, 12) <= 8) & ~hand_keep & ~ear_keep & ~elf_green & (xx < 176) & (yy > 188) & (yy < 716)
    cane_layer[crumbs & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)] = src[crumbs & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)]
    body[crumbs] = 0
    body[ear_keep & (src[:, :, 3] > 0)] = src[ear_keep & (src[:, :, 3] > 0)]
    body[hand_keep & (src[:, :, 3] > 0)] = src[hand_keep & (src[:, :, 3] > 0)]
    cane_layer[hand_keep | ear_keep] = 0
    sealed = (src[:, :, 3] > 20) & (body[:, :, 3] < 12) & (cane_layer[:, :, 3] < 12) & (hand_layer[:, :, 3] < 12)
    body[sealed & (ear_keep | hand_keep | elf_green | skin | (xx >= 176))] = src[sealed & (ear_keep | hand_keep | elf_green | skin | (xx >= 176))]
    cane_layer[sealed & ~ear_keep & ~hand_keep & ~elf_green & (xx < 176)] = src[sealed & ~ear_keep & ~hand_keep & ~elf_green & (xx < 176)]
    # The rest restore above can put cane crumbs back on the body. Clear them
    # again, and do not restore them a second time.
    # Cane outline crumbs sit apart from the elf. Anything left of the suit
    # that is not connected to the ear, hand or coat is cane, not body.
    anchor = (body[:, :, 3] > 8) & (
        ear_fill | elf_green | hand | grip_colour | (skin & (xx > 110) & (yy > 210) & (yy < 430)) | (xx >= 178)
    )
    connected = flood(anchor, body[:, :, 3] > 8)
    orphan = (body[:, :, 3] > 0) & ~connected & (xx < 190) & (yy > 180) & (yy < 730)
    orphan &= ~hand & ~grip_colour & ~ear_fill
    cane_layer[orphan & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)] = src[
        orphan & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)
    ]
    body[orphan] = 0
    # Outline pixels that still touch the ear stay on the body only when they
    # belong to the ear. Cane outline closer to the shaft than to the ear goes.
    cane_on = cane_layer[:, :, 3] > 8
    d_cane = dist_map(cane_on | cane_fill, 22)
    d_ear = dist_map(ear_fill | (skin & (yy > 220) & (yy < 420) & (xx > 118)), 22)
    touch = (
        (body[:, :, 3] > 0)
        & (xx < 176)
        & (yy > 188)
        & (yy < 430)
        & ~hand
        & ~grip_colour
        & ~ear_fill
        & ~elf_green
        & (d_cane <= 14)
        & (d_cane + 1 < d_ear)
    )
    cane_layer[touch & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)] = src[touch & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)]
    body[touch] = 0
    body[ear_fill & (src[:, :, 3] > 0)] = src[ear_fill & (src[:, :, 3] > 0)]
    body[(hand | grip_colour) & (src[:, :, 3] > 0)] = src[(hand | grip_colour) & (src[:, :, 3] > 0)]
    cane_layer[hand | grip_colour | ear_fill] = 0
    # Rest pose still has to match the approved drawing.
    covered = (body[:, :, 3] > 12) | (cane_layer[:, :, 3] > 12) | (hand_layer[:, :, 3] > 12)
    missing = (src[:, :, 3] > 20) & ~covered
    cane_layer[missing & (xx < 176) & ~ear_fill & ~hand & ~grip_colour & ~elf_green & (d_cane <= 16)] = src[
        missing & (xx < 176) & ~ear_fill & ~hand & ~grip_colour & ~elf_green & (d_cane <= 16)
    ]
    still = (src[:, :, 3] > 20) & (body[:, :, 3] < 12) & (cane_layer[:, :, 3] < 12) & (hand_layer[:, :, 3] < 12)
    elf_side = ear_fill | elf_green | hand | grip_colour | (skin & (xx > 110)) | (xx >= 176)
    body[still & elf_side] = src[still & elf_side]
    cane_layer[still & ~elf_side & (xx < 176)] = src[still & ~elf_side & (xx < 176)]
    # Final crumb sweep. Specks beside the ear are cane outline, not the elf.
    cane_on = cane_layer[:, :, 3] > 8
    anchor = (body[:, :, 3] > 8) & elf_side
    connected = flood(anchor, body[:, :, 3] > 8)
    speck = (body[:, :, 3] > 0) & ~connected & (xx < 190) & ~hand & ~grip_colour & ~ear_fill
    speck |= (
        (body[:, :, 3] > 0)
        & (xx < 168)
        & (yy > 190)
        & (yy < 520)
        & ~ear_fill
        & ~hand
        & ~grip_colour
        & ~elf_green
        & (dist_map(cane_on | cane_fill, 16) <= 10)
        & (dist_map(cane_on | cane_fill, 16) + 1 < dist_map(ear_fill | (skin & (xx > 118)), 16))
    )
    cane_layer[speck & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)] = src[speck & (src[:, :, 3] > 0) & (cane_layer[:, :, 3] < 12)]
    body[speck] = 0
    body[ear_fill & (src[:, :, 3] > 0)] = src[ear_fill & (src[:, :, 3] > 0)]
    # Body must not keep cane pixels, or they ghost when the cane swings.
    ghost = (body[:, :, 3] > 8) & (cane_layer[:, :, 3] > 8) & ~hand & ~grip_colour & ~ear_fill & ~elf_green & (xx < 176)
    body[ghost] = 0
    sealed = (src[:, :, 3] > 20) & (body[:, :, 3] < 12) & (cane_layer[:, :, 3] < 12) & (hand_layer[:, :, 3] < 12)
    body[sealed & elf_side] = src[sealed & elf_side]
    cane_layer[sealed & ~elf_side] = src[sealed & ~elf_side]
    # Cleanup kept tearing the ear and the grip. Put those source pixels back
    # on the body and the hand, and take them off the cane so a swing cannot
    # drag the ear or leave a broken fist.
    ear_full = (ear_fill | ear) & (src[:, :, 3] > 0) & ~cane_fill
    hand_full = dilate(hand | grip_colour | hand_fill, 3) & (src[:, :, 3] > 0) & (xx < 210) & ~ear_full & ~elf_green
    hand_full &= dist_map(hand_fill | hand, 10) <= 6
    body[ear_full] = src[ear_full]
    hand_layer = layer_from(src, hand_full)
    cane_layer[ear_full | hand_full] = 0
    cane_on = cane_layer[:, :, 3] > 8
    body[cane_on & ~ear_full & ~hand_full & ~elf_green & (xx < 178)] = 0
    # The wrist stays on the body so the arm does not detach from the grip.
    wrist = hand_full & (xx >= 168)
    body[wrist] = src[wrist]
    body[ear_full] = src[ear_full]
    covered = (body[:, :, 3] > 12) | (cane_layer[:, :, 3] > 12) | (hand_layer[:, :, 3] > 12)
    missing = (src[:, :, 3] > 20) & ~covered
    cane_layer[missing & (xx < 176) & ~ear_full & ~hand_full & ~elf_green] = src[
        missing & (xx < 176) & ~ear_full & ~hand_full & ~elf_green
    ]
    body[missing & (ear_full | elf_green | skin | (xx >= 176))] = src[missing & (ear_full | elf_green | skin | (xx >= 176))]

    save_rgba(body, OUT / "elf-grin-body.png")
    save_rgba(cane_layer, OUT / "elf-grin-cane.png")
    save_rgba(hand_layer, OUT / "elf-grin-hand.png")

    pivot = (132.0, 432.0)
    rest = composite(body, [(cane_layer, 0, pivot), (hand_layer, 0, pivot)])
    print("elf grin rest mismatch", rest_mismatch(src, rest), "holes", hole_report(src, rest), "cane", int(cane.sum()), "hand", int(hand.sum()), "ear", int(ear.sum()))
    qa_save(rest, "elf_grin_rest.jpg")
    qa_save(Image.fromarray(body), "elf_grin_body.jpg")
    qa_save(Image.fromarray(cane_layer), "elf_grin_cane.jpg", (0, 210, 210, 720))
    qa_save(Image.fromarray(hand_layer), "elf_grin_hand.jpg", (50, 350, 210, 520))
    for ang in (-7, 7):
        frame = composite(body, [(cane_layer, ang, pivot), (hand_layer, 0, pivot)])
        qa_save(frame, f"elf_grin_{ang}.jpg")
        qa_save(frame, f"elf_grin_{ang}_zoom.jpg", (0, 220, 240, 720))
    return pivot


def build_elf_shock() -> tuple[float, float]:
    src = load("elf-shock.png")
    h, w = src.shape[:2]
    r, g, b, al = channels(src)
    opaque = al > 12
    yy, xx = np.mgrid[:h, :w]
    sticker = outer_sticker(src)
    dark = ink_mask(src)
    fill = opaque & ~sticker & ~dark

    blue = opaque & (b > 100) & (r < 170) & (b > r + 10) & (g < 250)
    red = opaque & (r > 125) & (g < 125) & (b < 135)
    white = opaque & (r > 175) & (g > 175) & (b > 165) & ~sticker
    skin = opaque & (r > 165) & (g > 95) & (g < 235) & (b > 65) & (b < 205) & (r > g + 4)
    jacket = opaque & (r > 125) & (g < 100) & (b < 110)

    present_poly = polygon_mask(
        (h, w),
        [
            (0, 510),
            (0, 390),
            (16, 332),
            (70, 300),
            (160, 296),
            (236, 312),
            (280, 356),
            (300, 420),
            (322, 490),
            (330, 556),
            (314, 630),
            (276, 678),
            (190, 700),
            (50, 696),
            (0, 656),
            (0, 590),
        ],
    )
    hat = blue & (yy < 300)
    face = (skin | dark) & (yy < 400) & (xx > 80) & (yy > 170)
    pants = (red | white) & (yy > 688)
    sleeve = (xx > 318) & (yy > 450) & (yy < 670) & ~present_poly
    jacket_keep = jacket & (xx > 300) & (yy > 400) & ~present_poly

    box = present_poly & blue & ~hat & (yy > 360)
    bow = red & present_poly & (yy < 500) & (xx < 290) & ~jacket_keep
    snow = white & present_poly & (yy > 390) & (xx < 320) & (yy < 680) & ~hat
    hands = skin & present_poly & (yy > 470) & (yy < 640) & (xx < 320) & ~face
    interior = (box | bow | snow | hands) & ~face & ~hat & ~pants
    interior = flood(interior, present_poly & fill & ~face & ~hat & ~pants & ~jacket_keep)

    body_fill = fill & ~interior
    present = claim(src, interior, body_fill | jacket_keep | face | sleeve, present_poly | dilate(interior, 18), reach=18)
    present &= ~face & ~hat & ~pants & ~jacket_keep & (present_poly | dilate(interior, 14))
    present &= ~((xx > 322) & jacket)

    overlay_mask(src, present, "elf_shock_mask.jpg", (0, 300, 360, 700))

    # Grow the present through its own outline and sticker, but stop at the face,
    # hat, trousers and the jacket that stays on the body.
    present_edge = dilate(interior, 16) & opaque & ~face & ~hat & ~pants & ~jacket_keep
    d_present = dist_map(interior, 20)
    d_keep = dist_map(jacket_keep | face | hat | pants | sleeve, 20)
    present = interior | (present_edge & (present_poly | dilate(interior, 12)) & (d_present <= 14) & (d_present <= d_keep + 1))
    present &= ~face & ~hat & ~pants & ~jacket_keep
    # Hands gripping the box travel with the present.
    present |= hands & dilate(interior, 8)
    present &= ~face & ~hat & ~pants

    body = src.copy()
    body[present] = 0
    # Anything left of the jacket that still looks like the gift is part of the present.
    leftover_box = present_poly & (body[:, :, 3] > 0) & ~hat & ~face & ~pants & (yy > 340) & (xx < 308)
    leftover_box &= blue | bow | snow | hands | (dark & dilate(interior | blue | bow, 6)) | (sticker & dilate(interior, 10))
    leftover_box &= ~jacket_keep
    body[leftover_box] = 0
    present |= leftover_box

    # Paint the jacket back from the torso on the right. Do not sample the gift.
    jacket_src = (body[:, :, 3] > 40) & (xx > 300) & jacket & ~blue
    if not jacket_src.any():
        jacket_src = (src[:, :, 3] > 40) & (xx > 310) & jacket & ~present
    hole = dilate(present, 2) & character_mask(src) & (body[:, :, 3] < 20) & ~pants & ~hat & ~face
    # Only the part of the hole that sits over the torso needs coat. The gift
    # also covered sky and the elf's left side, which the present still covers at rest.
    torso_hole = hole & (xx > 150) & (yy > 400) & (yy < 690)
    paint_hole_rows(body, torso_hole, jacket_src)
    # A thin coat rim just inside the gift keeps a small bob from flashing sky.
    body[src[:, :, 3] < 8] = 0
    # Restore everything the present does not own.
    stay = (src[:, :, 3] > 0) & ~present
    body[stay] = src[stay]
    body[present] = 0
    paint_hole_rows(body, torso_hole & (body[:, :, 3] < 20), jacket_src & (body[:, :, 3] > 40))
    body[pants | hat | face] = src[pants | hat | face]
    body[jacket_keep & ~present] = src[jacket_keep & ~present]
    # Present colours must not remain on the body. The bow is red like the
    # jacket, so it is identified by position rather than colour alone.
    cheek = skin & (yy < 410) & (xx > 90)
    bow_left = (red | dark | sticker | blue | white) & (yy > 300) & (yy < 500) & (xx < 312) & ~hat & ~cheek & ~pants
    bow_left &= dilate(present | bow | box | interior, 16)
    still_gift = (body[:, :, 3] > 0) & ~hat & ~cheek & ~pants & ~jacket_keep & (xx < 316) & (yy > 300)
    still_gift &= bow_left | ((present_poly | dilate(present, 6)) & (blue | bow | snow | hands | dark | sticker))
    if still_gift.any():
        body[still_gift] = 0
        present |= still_gift & (src[:, :, 3] > 0)
    # Paint only a jacket rim under the gift. The present still covers the
    # middle during a small bob, and a full rectangle would show as a slab.
    rim = dilate(present, 2) & ~erode(present, 18) & character_mask(src) & (xx > 150) & (yy > 400) & (yy < 690) & ~pants & ~hat & ~cheek
    body[rim & (body[:, :, 3] < 20)] = 0
    jacket_src = (body[:, :, 3] > 40) & (xx > 318) & jacket & ~blue
    paint_hole(body, rim & (body[:, :, 3] < 20), jacket_src)
    body[src[:, :, 3] < 8] = 0
    body[hat | cheek | pants] = src[hat | cheek | pants]

    layer = layer_from(src, present)
    # Rest pose must still match. Missing gift pixels go on the present layer.
    covered = (body[:, :, 3] > 12) | (layer[:, :, 3] > 12)
    missing = (src[:, :, 3] > 20) & ~covered
    layer[missing & present] = src[missing & present]
    body[missing & ~present] = src[missing & ~present]
    body[src[:, :, 3] < 8] = 0
    layer[src[:, :, 3] < 8] = 0
    # A small bob uncovers the rim of the gift. Paint the jacket and cheek back
    # under that rim so the swing does not flash sky or a blue smear.
    sil = character_mask(src)
    under = sil & (layer[:, :, 3] > 8) & (body[:, :, 3] < 20) & ~hat & ~pants
    paint_hole(body, under & (yy > 400), (body[:, :, 3] > 40) & jacket & (xx > 280))
    paint_hole(body, under & (body[:, :, 3] < 20), (body[:, :, 3] > 40) & ~hat)
    body[cheek & (layer[:, :, 3] < 12) & (src[:, :, 3] > 0)] = src[cheek & (layer[:, :, 3] < 12) & (src[:, :, 3] > 0)]
    body[src[:, :, 3] < 8] = 0
    save_rgba(body, OUT / "elf-shock-body.png")
    save_rgba(layer, OUT / "elf-shock-present.png")

    pivot = (158.0, 501.0)
    rest = composite(body, [(layer, 0, pivot)])
    print("elf shock rest mismatch", rest_mismatch(src, rest), "holes", hole_report(src, rest), "present", int(present.sum()))
    qa_save(rest, "elf_shock_rest.jpg")
    qa_save(Image.fromarray(body), "elf_shock_body.jpg")
    qa_save(Image.fromarray(layer), "elf_shock_present.jpg")
    for ang in (-4, 4):
        frame = composite(body, [(layer, ang, pivot)])
        qa_save(frame, f"elf_shock_{ang}.jpg")
        qa_save(frame, f"elf_shock_{ang}_zoom.jpg", (0, 300, 340, 720))
    return pivot


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    QA.mkdir(parents=True, exist_ok=True)
    build_santa()
    build_reindeer()
    build_elf_grin()
    build_elf_shock()
    print("wrote", OUT)


if __name__ == "__main__":
    main()
