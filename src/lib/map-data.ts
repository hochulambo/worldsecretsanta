export type MapWish = {
  id: string;
  text: string;
  nickname: string | null;
  countryCode: string;
  countryName: string;
  amountLamports: number | string;
  fundedLamports: number | string;
  status: "open" | "granted";
  createdAt?: string;
};

export type MapCountryGroup = {
  countryCode: string;
  countryName: string;
  open: MapWish[];
  granted: MapWish[];
};

export function groupMapWishes(wishes: MapWish[]): MapCountryGroup[] {
  const groups = new Map<string, MapCountryGroup>();
  for (const wish of wishes) {
    const current = groups.get(wish.countryCode) ?? {
      countryCode: wish.countryCode,
      countryName: wish.countryName,
      open: [],
      granted: [],
    };
    if (wish.status === "granted") current.granted.push(wish);
    else current.open.push(wish);
    groups.set(wish.countryCode, current);
  }
  return [...groups.values()];
}

export type MapCountryMarker = {
  countryCode: string;
  countryName: string;
  kind: "open" | "granted";
  wishes: MapWish[];
};

/** One marker per country so open letters and granted presents stay tappable together. */
export function countryMarkers(wishes: MapWish[]): MapCountryMarker[] {
  return groupMapWishes(wishes).map((group) => ({
    countryCode: group.countryCode,
    countryName: group.countryName,
    kind: group.open.length > 0 ? "open" : "granted",
    wishes: [...group.open, ...group.granted],
  }));
}

export function spreadMarkerPoints<T extends { x: number; y: number }>(
  markers: T[],
  minDistance = 52,
  width = 960,
  height = 600,
): T[] {
  const points = markers.map((marker) => ({ ...marker }));
  const pad = Math.max(24, Math.round(minDistance * 0.46));
  for (let step = 0; step < 90; step += 1) {
    for (let i = 0; i < points.length; i += 1) {
      for (let j = i + 1; j < points.length; j += 1) {
        const a = points[i]!;
        const b = points[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.1) {
          dx = ((i + j) % 2 === 0 ? 1 : -1);
          dy = 0.35;
          dist = Math.hypot(dx, dy);
        }
        if (dist >= minDistance) continue;
        const push = (minDistance - dist) / 2;
        const ux = dx / dist;
        const uy = dy / dist;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      }
    }
    for (const point of points) {
      point.x = Math.min(width - pad, Math.max(pad, point.x));
      point.y = Math.min(height - pad, Math.max(pad, point.y));
    }
  }
  return points;
}
