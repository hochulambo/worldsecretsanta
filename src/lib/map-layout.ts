import type { MapWish } from "./map-data";

export type MapView = { x: number; y: number; w: number; h: number };

export type CountryLayout = {
  centroid: { x: number; y: number };
  bounds: MapView;
  area: number;
};

export type LayoutSpace = {
  view: MapView;
  stageW: number;
  stageH: number;
  compact: boolean;
};

export type PlacedWish = {
  wish: MapWish;
  countryCode: string;
  rank: number;
  x: number;
  y: number;
  size: number;
  fits: boolean;
};

export const MAX_ZOOM = 6;

export function iconScreenSize(count: number, compact: boolean): number {
  const sizes = compact ? [32, 27, 23, 19, 16] : [46, 38, 30, 24, 18];
  if (count >= 25) return sizes[4]!;
  if (count >= 12) return sizes[3]!;
  if (count >= 6) return sizes[2]!;
  if (count >= 3) return sizes[1]!;
  return sizes[0]!;
}

export function hitRadius(iconSize: number): number {
  return Math.max(22, iconSize * 0.72);
}

function wishOrder(a: MapWish, b: MapWish): number {
  const aTime = a.createdAt ?? "";
  const bTime = b.createdAt ?? "";
  if (aTime !== bTime) return aTime < bTime ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function stageScale(space: LayoutSpace): { sx: number; sy: number } {
  return {
    sx: space.stageW / Math.max(1, space.view.w),
    sy: space.stageH / Math.max(1, space.view.h),
  };
}

function screenToMap(x: number, y: number, space: LayoutSpace): { x: number; y: number } {
  return {
    x: space.view.x + (x / Math.max(1, space.stageW)) * space.view.w,
    y: space.view.y + (y / Math.max(1, space.stageH)) * space.view.h,
  };
}

function hexOffsets(spacing: number): Array<{ dx: number; dy: number }> {
  const rowH = spacing * (Math.sqrt(3) / 2);
  const points: Array<{ dx: number; dy: number; radius: number }> = [{ dx: 0, dy: 0, radius: 0 }];
  for (let row = -10; row <= 10; row += 1) {
    for (let col = -10; col <= 10; col += 1) {
      if (row === 0 && col === 0) continue;
      const dx = col * spacing + (Math.abs(row) % 2 === 1 ? spacing / 2 : 0);
      const dy = row * rowH;
      points.push({ dx, dy, radius: Math.hypot(dx, dy) });
    }
  }
  points.sort((a, b) => a.radius - b.radius || a.dy - b.dy || a.dx - b.dx);
  return points;
}

function countryScreenBox(country: CountryLayout, space: LayoutSpace): { left: number; top: number; right: number; bottom: number } {
  const { sx, sy } = stageScale(space);
  const left = (country.bounds.x - space.view.x) * sx;
  const top = (country.bounds.y - space.view.y) * sy;
  return {
    left,
    top,
    right: left + country.bounds.w * sx,
    bottom: top + country.bounds.h * sy,
  };
}

function fittedSize(count: number, country: CountryLayout, space: LayoutSpace): number {
  const min = space.compact ? 16 : 18;
  const stepped = iconScreenSize(count, space.compact);
  const box = countryScreenBox(country, space);
  const shortSide = Math.max(8, Math.min(box.right - box.left, box.bottom - box.top));
  return Math.max(min, Math.min(stepped, shortSide * 1.08));
}

function slotsFor(
  country: CountryLayout,
  space: LayoutSpace,
  size: number,
  spill: number,
): Array<{ x: number; y: number }> {
  const gap = space.compact ? 2 : 3;
  const spacing = size + gap;
  const box = countryScreenBox(country, space);
  const halo = {
    left: box.left - spill,
    top: box.top - spill,
    right: box.right + spill,
    bottom: box.bottom + spill,
  };
  const centroid = mapToStage(country.centroid.x, country.centroid.y, space.view, space.stageW, space.stageH);
  const margin = size / 2 + 2;
  const controls = {
    left: space.stageW - (space.compact ? 156 : 132),
    top: 0,
    right: space.stageW,
    bottom: space.compact ? 56 : 48,
  };
  const slots: Array<{ x: number; y: number }> = [];
  for (const offset of hexOffsets(spacing)) {
    const x = centroid.x + offset.dx;
    const y = centroid.y + offset.dy;
    if (x < halo.left || x > halo.right || y < halo.top || y > halo.bottom) continue;
    if (x < margin || y < margin || x > space.stageW - margin || y > space.stageH - margin) continue;
    const hitsControls =
      x + size / 2 > controls.left && x - size / 2 < controls.right && y + size / 2 > controls.top && y - size / 2 < controls.bottom;
    if (hitsControls) continue;
    slots.push({ x, y });
  }
  return slots;
}

export function placeCountryWishes(
  wishes: MapWish[],
  country: CountryLayout,
  space: LayoutSpace,
): PlacedWish[] {
  const ordered = wishes.slice().sort(wishOrder);
  const min = space.compact ? 16 : 18;
  let size = fittedSize(ordered.length, country, space);
  let spill = size * 0.38;
  let slots = slotsFor(country, space, size, spill);

  while (slots.length < ordered.length && size > min) {
    size = Math.max(min, size - 1);
    spill = size * 0.38;
    slots = slotsFor(country, space, size, spill);
  }
  if (slots.length < Math.min(ordered.length, 6)) {
    spill = size * 0.72;
    slots = slotsFor(country, space, size, spill);
  }

  return ordered.map((wish, rank) => {
    const slot = slots[rank];
    const screen = slot ?? mapToStage(country.centroid.x, country.centroid.y, space.view, space.stageW, space.stageH);
    const map = screenToMap(screen.x, screen.y, space);
    return {
      wish,
      countryCode: wish.countryCode,
      rank,
      x: map.x,
      y: map.y,
      size,
      fits: Boolean(slot),
    };
  });
}

export function clampMapView(view: MapView, base: MapView): MapView {
  const minW = base.w / MAX_ZOOM;
  const w = Math.min(base.w, Math.max(minW, view.w));
  const h = w * (base.h / base.w);
  const x = Math.min(base.x + base.w - w, Math.max(base.x, view.x));
  const y = Math.min(base.y + base.h - h, Math.max(base.y, view.y));
  return { x, y, w, h };
}

export function zoomMapView(
  view: MapView,
  base: MapView,
  factor: number,
  anchorX: number,
  anchorY: number,
): MapView {
  const nextW = view.w / factor;
  const nextH = view.h / factor;
  const mapX = view.x + anchorX * view.w;
  const mapY = view.y + anchorY * view.h;
  return clampMapView(
    {
      x: mapX - anchorX * nextW,
      y: mapY - anchorY * nextH,
      w: nextW,
      h: nextH,
    },
    base,
  );
}

export function panMapView(view: MapView, base: MapView, dx: number, dy: number): MapView {
  return clampMapView({ ...view, x: view.x + dx, y: view.y + dy }, base);
}

export function viewForCountry(
  base: MapView,
  centroid: { x: number; y: number },
  scale: number,
): MapView {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, scale));
  const w = base.w / zoom;
  const h = base.h / zoom;
  return clampMapView({ x: centroid.x - w / 2, y: centroid.y - h / 2, w, h }, base);
}

export function mapToStage(
  x: number,
  y: number,
  view: MapView,
  stageW: number,
  stageH: number,
): { x: number; y: number } {
  return {
    x: ((x - view.x) / view.w) * stageW,
    y: ((y - view.y) / view.h) * stageH,
  };
}

export function viewFillsStage(view: MapView, stageW: number, stageH: number): boolean {
  if (stageW < 8 || stageH < 8 || view.w <= 0 || view.h <= 0) return false;
  return Math.abs(view.w / view.h - stageW / stageH) < 0.01;
}

export type VisibleIcon = PlacedWish & { screenX: number; screenY: number };

export function visibleWishIcons(
  placed: PlacedWish[],
  view: MapView,
  stageW: number,
  stageH: number,
  compact: boolean,
): { shown: VisibleIcon[]; hidden: Map<string, PlacedWish[]> } {
  const projected = placed
    .map((item) => {
      const screen = mapToStage(item.x, item.y, view, stageW, stageH);
      return {
        ...item,
        screenX: screen.x,
        screenY: screen.y,
        size: item.size || iconScreenSize(1, compact),
      };
    })
    .filter((item) => item.screenX >= -8 && item.screenY >= -8 && item.screenX <= stageW + 8 && item.screenY <= stageH + 8)
    .sort((a, b) => a.rank - b.rank || (a.wish.id < b.wish.id ? -1 : 1));

  const shown: VisibleIcon[] = [];
  const hidden = new Map<string, PlacedWish[]>();
  const onStage = new Set(projected.map((item) => item.wish.id));
  const shownIds = new Set<string>();
  const cell = 28;
  const buckets = new Map<string, VisibleIcon[]>();

  const bucketKey = (x: number, y: number) => `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;

  const remember = (item: VisibleIcon) => {
    shown.push(item);
    shownIds.add(item.wish.id);
    const key = bucketKey(item.screenX, item.screenY);
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  };

  const hide = (item: PlacedWish) => {
    const list = hidden.get(item.countryCode) ?? [];
    list.push(item);
    hidden.set(item.countryCode, list);
  };

  const fits = (item: VisibleIcon) => {
    const cx = Math.floor(item.screenX / cell);
    const cy = Math.floor(item.screenY / cell);
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dy = -2; dy <= 2; dy += 1) {
        for (const other of buckets.get(`${cx + dx}:${cy + dy}`) ?? []) {
          const gap = (item.size + other.size) / 2 + 1;
          if (Math.hypot(item.screenX - other.screenX, item.screenY - other.screenY) < gap) return false;
        }
      }
    }
    return true;
  };

  for (const item of projected) {
    if (!item.fits) {
      hide(item);
      continue;
    }
    if (item.rank === 0 && fits(item)) remember(item);
    else if (item.rank === 0) hide(item);
  }
  for (const item of projected) {
    if (item.rank === 0 || !item.fits) continue;
    if (fits(item)) remember(item);
    else hide(item);
  }

  for (const item of placed) {
    if (!onStage.has(item.wish.id) && !shownIds.has(item.wish.id)) hide(item);
  }

  return { shown, hidden };
}

export type CountBubble = {
  id: string;
  countryCodes: string[];
  countryName: string;
  count: number;
  screenX: number;
  screenY: number;
  mapX: number;
  mapY: number;
};

export function clusterCountBubbles(
  bubbles: Array<{
    countryCode: string;
    countryName: string;
    count: number;
    screenX: number;
    screenY: number;
    mapX: number;
    mapY: number;
  }>,
  minDist = 36,
): CountBubble[] {
  const items: CountBubble[] = bubbles.map((bubble) => ({
    id: bubble.countryCode,
    countryCodes: [bubble.countryCode],
    countryName: bubble.countryName,
    count: bubble.count,
    screenX: bubble.screenX,
    screenY: bubble.screenY,
    mapX: bubble.mapX,
    mapY: bubble.mapY,
  }));
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < items.length && !merged; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i]!;
        const b = items[j]!;
        if (Math.hypot(a.screenX - b.screenX, a.screenY - b.screenY) >= minDist) continue;
        const count = a.count + b.count;
        const countryCodes = [...a.countryCodes, ...b.countryCodes].sort();
        items.splice(j, 1);
        items.splice(i, 1, {
          id: countryCodes.join("+"),
          countryCodes,
          countryName: a.count >= b.count ? a.countryName : b.countryName,
          count,
          screenX: (a.screenX * a.count + b.screenX * b.count) / count,
          screenY: (a.screenY * a.count + b.screenY * b.count) / count,
          mapX: (a.mapX * a.count + b.mapX * b.count) / count,
          mapY: (a.mapY * a.count + b.mapY * b.count) / count,
        });
        merged = true;
        break;
      }
    }
  }
  return items;
}

export function nearestHit<T extends { screenX: number; screenY: number; radius: number }>(
  items: T[],
  x: number,
  y: number,
): T | null {
  let best: T | null = null;
  let bestDist = Infinity;
  for (const item of items) {
    const dist = Math.hypot(x - item.screenX, y - item.screenY);
    if (dist <= item.radius && dist < bestDist) {
      best = item;
      bestDist = dist;
    }
  }
  return best;
}

function clampBox(
  box: { left: number; top: number },
  bubbleW: number,
  bubbleH: number,
  stageW: number,
  stageH: number,
  margin: number,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, stageW - margin - bubbleW);
  const maxTop = Math.max(margin, stageH - margin - bubbleH);
  return {
    left: Math.min(maxLeft, Math.max(margin, box.left)),
    top: Math.min(maxTop, Math.max(margin, box.top)),
  };
}

function coversIcon(
  box: { left: number; top: number },
  bubbleW: number,
  bubbleH: number,
  iconX: number,
  iconY: number,
  iconSize: number,
): boolean {
  const radius = iconSize / 2;
  return !(
    box.left + bubbleW < iconX - radius ||
    box.left > iconX + radius ||
    box.top + bubbleH < iconY - radius ||
    box.top > iconY + radius
  );
}

export function placeAnnotation(
  iconX: number,
  iconY: number,
  iconSize: number,
  bubbleW: number,
  bubbleH: number,
  stageW: number,
  stageH: number,
): { left: number; top: number } {
  const gap = 8;
  const margin = 6;
  const width = Math.min(bubbleW, Math.max(40, stageW - margin * 2));
  const height = Math.min(bubbleH, Math.max(40, stageH - margin * 2));
  const candidates = [
    { left: iconX - width / 2, top: iconY - iconSize / 2 - gap - height },
    { left: iconX - width / 2, top: iconY + iconSize / 2 + gap },
    { left: iconX + iconSize / 2 + gap, top: iconY - height / 2 },
    { left: iconX - iconSize / 2 - gap - width, top: iconY - height / 2 },
  ];
  const fits = (box: { left: number; top: number }) =>
    box.left >= margin &&
    box.top >= margin &&
    box.left + width <= stageW - margin &&
    box.top + height <= stageH - margin &&
    !coversIcon(box, width, height, iconX, iconY, iconSize);
  const open = candidates.find(fits);
  if (open) return open;

  let best = clampBox(candidates[0]!, width, height, stageW, stageH, margin);
  let bestScore = Infinity;
  for (const candidate of candidates) {
    const box = clampBox(candidate, width, height, stageW, stageH, margin);
    const overlap = coversIcon(box, width, height, iconX, iconY, iconSize) ? 1000 : 0;
    const dist = Math.hypot(box.left + width / 2 - iconX, box.top + height / 2 - iconY);
    const score = overlap + dist;
    if (score < bestScore) {
      best = box;
      bestScore = score;
    }
  }
  return best;
}
