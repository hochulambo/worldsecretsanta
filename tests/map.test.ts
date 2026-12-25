import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import { Keypair } from "@solana/web3.js";
import { countryByNumeric } from "../src/lib/countries";
import { countryMarkers, groupMapWishes, spreadMarkerPoints } from "../src/lib/map-data";
import {
  clampMapView,
  clusterCountBubbles,
  iconScreenSize,
  nearestHit,
  placeAnnotation,
  placeCountryWishes,
  viewFillsStage,
  viewForCountry,
  visibleWishIcons,
  zoomMapView,
  type CountryLayout,
  type LayoutSpace,
  type MapView,
} from "../src/lib/map-layout";
import { sql } from "../src/lib/db";
import { createPersonalWish, deliveryMap } from "../src/lib/wishes";

describe("delivery map data", () => {
  it("groups several wishes that share a country", () => {
    const groups = groupMapWishes([
      {
        id: "a",
        text: "Boots",
        nickname: "Ada",
        countryCode: "BR",
        countryName: "Brazil",
        amountLamports: 20_000_000,
        fundedLamports: 0,
        status: "open",
      },
      {
        id: "b",
        text: "Rice",
        nickname: null,
        countryCode: "BR",
        countryName: "Brazil",
        amountLamports: 10_000_000,
        fundedLamports: 0,
        status: "open",
      },
      {
        id: "c",
        text: "Books",
        nickname: "Lucia",
        countryCode: "BR",
        countryName: "Brazil",
        amountLamports: 30_000_000,
        fundedLamports: 30_000_000,
        status: "granted",
      },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.open.map((wish) => wish.id)).toEqual(["a", "b"]);
    expect(groups[0]?.granted.map((wish) => wish.id)).toEqual(["c"]);
    const markers = countryMarkers([
      {
        id: "a",
        text: "Boots",
        nickname: "Ada",
        countryCode: "BR",
        countryName: "Brazil",
        amountLamports: 20_000_000,
        fundedLamports: 0,
        status: "open",
      },
      {
        id: "c",
        text: "Books",
        nickname: "Lucia",
        countryCode: "BR",
        countryName: "Brazil",
        amountLamports: 30_000_000,
        fundedLamports: 30_000_000,
        status: "granted",
      },
    ]);
    expect(markers).toHaveLength(1);
    expect(markers[0]?.kind).toBe("open");
    expect(markers[0]?.wishes.map((wish) => wish.id)).toEqual(["a", "c"]);
    const spread = spreadMarkerPoints([
      { x: 100, y: 100 },
      { x: 104, y: 101 },
    ]);
    expect(Math.hypot(spread[0]!.x - spread[1]!.x, spread[0]!.y - spread[1]!.y)).toBeGreaterThan(20);
  });

  it("keeps wishes without a country off the map and drops hidden wishes", async () => {
    const mappedWallet = Keypair.generate().publicKey.toBase58();
    const plainWallet = Keypair.generate().publicKey.toBase58();
    const hiddenWallet = Keypair.generate().publicKey.toBase58();
    const grantedWallet = Keypair.generate().publicKey.toBase58();
    const secondBrazil = Keypair.generate().publicKey.toBase58();
    const thirdBrazil = Keypair.generate().publicKey.toBase58();

    const mapped = await createPersonalWish({
      wallet: mappedWallet,
      text: "A lantern for the night market",
      amountLamports: 20_000_000,
      nickname: "Noor",
      countryCode: "MA",
    });
    const plain = await createPersonalWish({
      wallet: plainWallet,
      text: "Warm socks for the early bus",
      amountLamports: 15_000_000,
      nickname: "Sam",
      countryCode: null,
    });
    const hidden = await createPersonalWish({
      wallet: hiddenWallet,
      text: "A hidden letter that must leave the map",
      amountLamports: 15_000_000,
      nickname: "Hide",
      countryCode: "FR",
    });
    const granted = await createPersonalWish({
      wallet: grantedWallet,
      text: "Flour for the holiday bread",
      amountLamports: 12_000_000,
      nickname: "Ines",
      countryCode: "PT",
    });
    const brazil = await createPersonalWish({
      wallet: secondBrazil,
      text: "A second letter from Brazil",
      amountLamports: 18_000_000,
      nickname: "Bia",
      countryCode: "BR",
    });
    const brazilAgain = await createPersonalWish({
      wallet: thirdBrazil,
      text: "A third letter from Brazil",
      amountLamports: 16_000_000,
      nickname: "Caio",
      countryCode: "BR",
    });
    expect(
      "wish" in mapped &&
        "wish" in plain &&
        "wish" in hidden &&
        "wish" in granted &&
        "wish" in brazil &&
        "wish" in brazilAgain,
    ).toBe(true);
    if (
      !("wish" in mapped) ||
      !("wish" in plain) ||
      !("wish" in hidden) ||
      !("wish" in granted) ||
      !("wish" in brazil) ||
      !("wish" in brazilAgain)
    ) {
      return;
    }

    await sql("update wishes set status = 'hidden' where id = $1", [hidden.wish.id]);
    await sql("update wishes set status = 'granted', granted_at = now(), funded_lamports = amount_lamports where id = $1", [
      granted.wish.id,
    ]);

    const snapshot = await deliveryMap();
    const ids = snapshot.wishes.map((wish) => wish.id);
    expect(ids).toContain(mapped.wish.id);
    expect(ids).toContain(brazil.wish.id);
    expect(ids).toContain(brazilAgain.wish.id);
    expect(ids).toContain(granted.wish.id);
    expect(ids).not.toContain(plain.wish.id);
    expect(ids).not.toContain(hidden.wish.id);
    expect(snapshot.wishes.find((wish) => wish.id === granted.wish.id)?.status).toBe("granted");
    expect(snapshot.unmappedOpenCount).toBeGreaterThanOrEqual(1);

    const groups = groupMapWishes(snapshot.wishes);
    const brazilGroup = groups.find((group) => group.countryCode === "BR");
    expect(brazilGroup?.open.filter((wish) => wish.id === brazil.wish.id || wish.id === brazilAgain.wish.id)).toHaveLength(
      2,
    );
    expect(groups.some((group) => group.open.some((wish) => wish.id === hidden.wish.id))).toBe(false);
  });
});

function wish(id: string, createdAt: string, countryCode = "FR") {
  return {
    id,
    text: "A warm coat",
    nickname: "Ada",
    countryCode,
    countryName: "France",
    amountLamports: 20_000_000,
    fundedLamports: 0,
    status: "open" as const,
    createdAt,
  };
}

function wishList(count: number, countryCode: string, countryName: string) {
  return Array.from({ length: count }, (_, index) => ({
    ...wish(`w${index}`, `2026-12-01T00:00:${String(index).padStart(2, "0")}.000Z`, countryCode),
    countryName,
  }));
}

function desktopChart(): { view: MapView; layouts: Map<string, CountryLayout>; stage: { w: number; h: number } } {
  const topology = JSON.parse(readFileSync(new URL("../public/countries-110m.json", import.meta.url), "utf8")) as Topology<{
    countries: GeometryCollection;
  }>;
  const collection = feature(topology, topology.objects.countries);
  const land = {
    type: "FeatureCollection" as const,
    features: collection.features.filter((item) => String(item.id ?? "").padStart(3, "0") !== "010"),
  };
  const projection = geoNaturalEarth1().fitExtent(
    [
      [6, 12],
      [954, 588],
    ],
    land,
  );
  const path = geoPath(projection);
  const layouts = new Map<string, CountryLayout>();
  for (const item of collection.features) {
    const numeric = String(item.id ?? "").padStart(3, "0");
    const found = countryByNumeric(numeric);
    if (!found) continue;
    const geometry = item.geometry;
    let mainland: GeoPermissibleObjects = item;
    if (geometry?.type === "MultiPolygon") {
      let bestArea = -1;
      for (const coordinates of geometry.coordinates) {
        const polygon: GeoPermissibleObjects = {
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates },
        };
        const area = Math.abs(path.area(polygon));
        if (area > bestArea) {
          bestArea = area;
          mainland = polygon;
        }
      }
    }
    const centroid = path.centroid(mainland);
    const box = path.bounds(mainland);
    layouts.set(found.code, {
      centroid: { x: centroid[0], y: centroid[1] },
      bounds: { x: box[0][0], y: box[0][1], w: Math.max(1, box[1][0] - box[0][0]), h: Math.max(1, box[1][1] - box[0][1]) },
      area: Math.abs(path.area(mainland)),
    });
  }
  const bounds = path.bounds(land);
  const x = Math.max(0, bounds[0][0] - 18);
  const y = Math.max(0, bounds[0][1] - 18);
  const right = Math.min(960, bounds[1][0] + 18);
  const bottom = Math.min(600, bounds[1][1] + 18);
  const view = { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
  const stageW = 648;
  return { view, layouts, stage: { w: stageW, h: stageW * (view.h / view.w) } };
}

function showCountry(
  chart: ReturnType<typeof desktopChart>,
  countryCode: string,
  count: number,
  view: MapView,
) {
  const layout = chart.layouts.get(countryCode);
  if (!layout) throw new Error(`missing ${countryCode}`);
  const space: LayoutSpace = { view, stageW: chart.stage.w, stageH: chart.stage.h, compact: false };
  const placed = placeCountryWishes(wishList(count, countryCode, countryCode), layout, space);
  return { placed, visible: visibleWishIcons(placed, view, chart.stage.w, chart.stage.h, false) };
}

describe("map layout", () => {
  it("shrinks icons as a country fills up and stops at a readable minimum", () => {
    const one = iconScreenSize(1, false);
    const three = iconScreenSize(3, false);
    const six = iconScreenSize(6, false);
    const twelve = iconScreenSize(12, false);
    const many = iconScreenSize(25, false);
    expect(three).toBeLessThan(one);
    expect(six).toBeLessThan(three);
    expect(twelve).toBeLessThan(six);
    expect(many).toBeLessThan(twelve);
    expect(many).toBeGreaterThanOrEqual(18);
    expect(iconScreenSize(200, true)).toBeGreaterThanOrEqual(16);
  });

  it("shows all 6 wishes in a large country at the default zoom", () => {
    const chart = desktopChart();
    for (const code of ["US", "BR", "IN", "AU"]) {
      const { visible } = showCountry(chart, code, 6, chart.view);
      expect(visible.shown, code).toHaveLength(6);
      expect(visible.hidden.get(code) ?? [], code).toHaveLength(0);
      expect(visible.shown[0]!.size).toBeLessThan(iconScreenSize(1, false));
    }
  });

  it("shrinks a large country's icons as the wish count steps up", () => {
    const chart = desktopChart();
    const sizes = [1, 3, 6, 12, 25].map((count) => showCountry(chart, "US", count, chart.view).placed[0]!.size);
    for (let index = 1; index < sizes.length; index += 1) {
      expect(sizes[index]!).toBeLessThan(sizes[index - 1]!);
    }
  });

  it("shows more icons after zooming in", () => {
    const chart = desktopChart();
    const layout = chart.layouts.get("FR");
    if (!layout) throw new Error("missing FR");
    const crowded = showCountry(chart, "FR", 12, chart.view);
    expect(crowded.visible.shown.length).toBeLessThan(12);
    const zoomedView = viewForCountry(chart.view, layout.centroid, 3.2);
    const opened = showCountry(chart, "FR", 12, zoomedView);
    expect(opened.visible.shown.length).toBeGreaterThan(crowded.visible.shown.length);
  });

  it("keeps a zoomed view filling the whole frame", () => {
    const chart = desktopChart();
    const zoomed = zoomMapView(chart.view, chart.view, 2.4, 0.35, 0.72);
    expect(zoomed.w / zoomed.h).toBeCloseTo(chart.view.w / chart.view.h, 5);
    expect(viewFillsStage(zoomed, chart.stage.w, chart.stage.h)).toBe(true);
    const topLeft = {
      x: ((zoomed.x - zoomed.x) / zoomed.w) * chart.stage.w,
      y: ((zoomed.y - zoomed.y) / zoomed.h) * chart.stage.h,
    };
    const bottomRight = {
      x: ((zoomed.x + zoomed.w - zoomed.x) / zoomed.w) * chart.stage.w,
      y: ((zoomed.y + zoomed.h - zoomed.y) / zoomed.h) * chart.stage.h,
    };
    expect(topLeft).toEqual({ x: 0, y: 0 });
    expect(bottomRight.x).toBeCloseTo(chart.stage.w);
    expect(bottomRight.y).toBeCloseTo(chart.stage.h);
  });

  it("keeps earlier wishes in place when a later wish arrives", () => {
    const chart = desktopChart();
    const layout = chart.layouts.get("US")!;
    const space: LayoutSpace = { view: chart.view, stageW: chart.stage.w, stageH: chart.stage.h, compact: false };
    const first = placeCountryWishes([wish("a", "2026-12-01T00:00:00.000Z", "US")], layout, space);
    const next = placeCountryWishes(
      [wish("a", "2026-12-01T00:00:00.000Z", "US"), wish("b", "2026-12-02T00:00:00.000Z", "US")],
      layout,
      space,
    );
    expect(next.find((item) => item.wish.id === "a")).toMatchObject({ x: first[0]!.x, y: first[0]!.y });
    const again = placeCountryWishes(
      [wish("b", "2026-12-02T00:00:00.000Z", "US"), wish("a", "2026-12-01T00:00:00.000Z", "US")],
      layout,
      space,
    );
    expect(again.map((item) => item.wish.id)).toEqual(["a", "b"]);
    expect(again[0]).toMatchObject({ x: next[0]!.x, y: next[0]!.y });
    expect(again[1]).toMatchObject({ x: next[1]!.x, y: next[1]!.y });
  });

  it("clamps zoom and pan so the map stays on screen", () => {
    const base = { x: 10, y: 20, w: 900, h: 500 };
    const zoomed = zoomMapView(base, base, 20, 0.5, 0.5);
    expect(zoomed.w).toBeCloseTo(base.w / 6);
    expect(zoomed.x).toBeGreaterThanOrEqual(base.x);
    expect(zoomed.y).toBeGreaterThanOrEqual(base.y);
    expect(zoomed.x + zoomed.w).toBeLessThanOrEqual(base.x + base.w + 0.001);
    const panned = clampMapView({ x: -400, y: 900, w: 300, h: 160 }, base);
    expect(panned.x).toBe(base.x);
    expect(panned.y + panned.h).toBeLessThanOrEqual(base.y + base.h + 0.001);
  });

  it("shows a count of wishes that do not fit at the current zoom", () => {
    const chart = desktopChart();
    const crowded = showCountry(chart, "FR", 30, chart.view);
    expect(crowded.visible.shown.length).toBeLessThan(30);
    expect(crowded.visible.hidden.get("FR")?.length ?? 0).toBeGreaterThan(0);
    const layout = chart.layouts.get("FR")!;
    const zoomed = showCountry(chart, "FR", 30, viewForCountry(chart.view, layout.centroid, 3.4));
    expect(zoomed.visible.shown.length).toBeGreaterThan(crowded.visible.shown.length);
  });

  it("keeps edge-country icons inside the map and picks the nearest hit", () => {
    const chart = desktopChart();
    const placed = showCountry(chart, "NZ", 3, chart.view).placed;
    for (const item of placed.filter((entry) => entry.fits)) {
      expect(item.x).toBeGreaterThanOrEqual(chart.view.x);
      expect(item.y).toBeGreaterThanOrEqual(chart.view.y);
      expect(item.x).toBeLessThanOrEqual(chart.view.x + chart.view.w);
      expect(item.y).toBeLessThanOrEqual(chart.view.y + chart.view.h);
    }
    const hit = nearestHit(
      [
        { id: "left", screenX: 40, screenY: 40, radius: 22 },
        { id: "right", screenX: 70, screenY: 40, radius: 22 },
      ],
      62,
      40,
    );
    expect(hit?.id).toBe("right");
  });

  it("keeps the annotation inside the map and off the icon near each edge", () => {
    const stage = { w: 360, h: 220 };
    const corners = [
      { x: 18, y: 18 },
      { x: 342, y: 18 },
      { x: 18, y: 202 },
      { x: 342, y: 202 },
    ];
    for (const icon of corners) {
      const box = placeAnnotation(icon.x, icon.y, 22, 200, 120, stage.w, stage.h);
      expect(box.left).toBeGreaterThanOrEqual(6);
      expect(box.top).toBeGreaterThanOrEqual(6);
      expect(box.left + 200).toBeLessThanOrEqual(stage.w - 6);
      expect(box.top + 120).toBeLessThanOrEqual(stage.h - 6);
      const overlaps =
        box.left < icon.x + 11 &&
        box.left + 200 > icon.x - 11 &&
        box.top < icon.y + 11 &&
        box.top + 120 > icon.y - 11;
      expect(overlaps).toBe(false);
    }
  });

  it("clusters overlapping country counts so neighbouring bubbles stay readable", () => {
    const clustered = clusterCountBubbles(
      [
        { countryCode: "FR", countryName: "France", count: 13, screenX: 100, screenY: 80, mapX: 480, mapY: 200 },
        { countryCode: "DE", countryName: "Germany", count: 12, screenX: 112, screenY: 84, mapX: 500, mapY: 190 },
        { countryCode: "NZ", countryName: "New Zealand", count: 5, screenX: 300, screenY: 180, mapX: 900, mapY: 500 },
      ],
      36,
    );
    expect(clustered).toHaveLength(2);
    expect(clustered.find((item) => item.countryCodes.includes("FR"))?.count).toBe(25);
    expect(clustered.find((item) => item.countryCodes.includes("NZ"))?.count).toBe(5);
  });
});
