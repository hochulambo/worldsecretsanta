"use client";

import { geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from "d3-geo";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import { SMALL_COUNTRY_CENTROIDS } from "@/lib/country-centroids";
import { countryByCode, countryByNumeric } from "@/lib/countries";
import { MIN_GIFT_SOL } from "@/lib/config";
import { formatSol } from "@/lib/format";
import { groupMapWishes, type MapWish } from "@/lib/map-data";
import {
  MAX_ZOOM,
  clampMapView,
  clusterCountBubbles,
  hitRadius,
  mapToStage,
  nearestHit,
  panMapView,
  placeAnnotation,
  placeCountryWishes,
  viewForCountry,
  visibleWishIcons,
  zoomMapView,
  type CountryLayout,
  type MapView,
  type PlacedWish,
  type VisibleIcon,
} from "@/lib/map-layout";
import { FundingBar } from "./funding-bar";
import { useLocale } from "./locale-provider";

type WorldTopology = Topology<{ countries: GeometryCollection }>;

const VIEW_W = 960;
const VIEW_H = 600;
const MAP_PAD = 18;
const DEFAULT_VIEW: MapView = { x: 0, y: 48, w: VIEW_W, h: 504 };
const TAP_SLOP = 8;

function largestLandmass(item: GeoPermissibleObjects, path: ReturnType<typeof geoPath>): GeoPermissibleObjects {
  if (!item || typeof item !== "object" || !("type" in item) || item.type !== "Feature" || !("geometry" in item)) return item;
  const geometry = item.geometry;
  if (!geometry || geometry.type !== "MultiPolygon") return item;
  let best: GeoPermissibleObjects = item;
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
      best = polygon;
    }
  }
  return best;
}

function EnvelopeIcon() {
  return (
    <svg className="map-marker-icon" viewBox="0 0 72 54" aria-hidden="true">
      <rect x="4" y="16" width="64" height="34" rx="6" fill="#ffffff" stroke="#1e272e" strokeWidth="4" />
      <path d="M8 46 L28 28 L8 20 Z" fill="#ffe98a" stroke="#1e272e" strokeWidth="3" strokeLinejoin="round" />
      <path d="M64 46 L44 28 L64 20 Z" fill="#ffe98a" stroke="#1e272e" strokeWidth="3" strokeLinejoin="round" />
      <path d="M6 18 L36 40 L66 18" fill="#fff4c2" stroke="#1e272e" strokeWidth="3.2" strokeLinejoin="round" />
      <path d="M5 17 L36 1.5 L67 17 L36 36 Z" fill="#ffe14a" stroke="#1e272e" strokeWidth="4" strokeLinejoin="round" />
      <circle cx="36" cy="24" r="9" fill="#ff2a3b" stroke="#1e272e" strokeWidth="3.4" />
      <circle cx="36" cy="24" r="3.2" fill="#ffe14a" />
    </svg>
  );
}

function PresentIcon() {
  return (
    <svg className="map-marker-icon" viewBox="0 0 40 40" aria-hidden="true">
      <rect x="5" y="14" width="30" height="22" rx="4" fill="#ff2a3b" stroke="#1e272e" strokeWidth="3" />
      <rect x="17" y="14" width="6" height="22" fill="#ffe14a" stroke="#1e272e" strokeWidth="2" />
      <rect x="5" y="22" width="30" height="6" fill="#ffe14a" stroke="#1e272e" strokeWidth="2" />
      <path d="M20 14 C12 4 6 10 14 16" fill="#2ed573" stroke="#1e272e" strokeWidth="2.5" />
      <path d="M20 14 C28 4 34 10 26 16" fill="#2ed573" stroke="#1e272e" strokeWidth="2.5" />
      <circle cx="15" cy="28" r="1.6" fill="#1e272e" />
      <circle cx="25" cy="28" r="1.6" fill="#1e272e" />
      <path d="M16 32 Q20 35 24 32" fill="none" stroke="#1e272e" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function DeliveryMap({
  wishes,
  selectedWishId = null,
  onSelectWish,
}: {
  wishes: MapWish[];
  selectedWishId?: string | null;
  onSelectWish?: (wishId: string | null) => void;
}) {
  const { t, plural: pluralMessage, locale, country, href } = useLocale();
  const [topology, setTopology] = useState<WorldTopology | null>(null);
  const [activeWishId, setActiveWishId] = useState<string | null>(null);
  const [listCountry, setListCountry] = useState<string | null>(null);
  const [listIds, setListIds] = useState<string[] | null>(null);
  const [listPage, setListPage] = useState(0);
  const [arriving, setArriving] = useState<Set<string>>(new Set());
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });
  const [annotationSize, setAnnotationSize] = useState({ w: 220, h: 168 });
  const [view, setView] = useState<MapView>(DEFAULT_VIEW);
  const seen = useRef<Set<string> | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  const baseRef = useRef<MapView>(DEFAULT_VIEW);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ x: 0, y: 0, moved: false, pinch: 0, panning: false });
  viewRef.current = view;

  useEffect(() => {
    void fetch("/countries-110m.json")
      .then((response) => response.json())
      .then((data: WorldTopology) => setTopology(data));
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => {
      const rect = stage.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) return;
      setStageSize({ w: rect.width, h: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [topology]);

  useEffect(() => {
    const ids = wishes.map((wish) => wish.id);
    if (seen.current === null) {
      seen.current = new Set(ids);
      return;
    }
    const fresh = ids.filter((id) => !seen.current?.has(id));
    seen.current = new Set(ids);
    if (fresh.length === 0) return;
    setArriving(new Set(fresh));
    const timer = window.setTimeout(() => setArriving(new Set()), 900);
    return () => window.clearTimeout(timer);
  }, [wishes]);

  const chart = useMemo(() => {
    if (!topology) {
      return {
        paths: [],
        points: new Map<string, { x: number; y: number }>(),
        layouts: new Map<string, CountryLayout>(),
        view: DEFAULT_VIEW,
      };
    }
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
    const points = new Map<string, { x: number; y: number }>();
    const layouts = new Map<string, CountryLayout>();
    const paths = collection.features.map((item) => {
      const numeric = String(item.id ?? "").padStart(3, "0");
      const mainland = largestLandmass(item, path);
      const centroid = path.centroid(mainland);
      const found = countryByNumeric(numeric);
      if (found && Number.isFinite(centroid[0]) && Number.isFinite(centroid[1])) {
        const point = { x: centroid[0], y: centroid[1] };
        points.set(found.code, point);
        const box = path.bounds(mainland);
        layouts.set(found.code, {
          centroid: point,
          bounds: {
            x: box[0][0],
            y: box[0][1],
            w: Math.max(1, box[1][0] - box[0][0]),
            h: Math.max(1, box[1][1] - box[0][1]),
          },
          area: Math.abs(path.area(mainland)),
        });
      }
      return { d: path(item) ?? "", numeric };
    });
    for (const [numeric, lonLat] of Object.entries(SMALL_COUNTRY_CENTROIDS)) {
      const found = countryByNumeric(numeric);
      const projected = projection(lonLat);
      if (!found || !projected) continue;
      if (!points.has(found.code)) {
        const point = { x: projected[0], y: projected[1] };
        points.set(found.code, point);
        layouts.set(found.code, {
          centroid: point,
          bounds: { x: point.x - 6, y: point.y - 6, w: 12, h: 12 },
          area: 80,
        });
      }
    }
    const bounds = path.bounds(land);
    const x = Math.max(0, bounds[0][0] - MAP_PAD);
    const y = Math.max(0, bounds[0][1] - MAP_PAD);
    const right = Math.min(VIEW_W, bounds[1][0] + MAP_PAD);
    const bottom = Math.min(VIEW_H, bounds[1][1] + MAP_PAD);
    return {
      paths,
      points,
      layouts,
      view: { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) },
    };
  }, [topology]);

  useEffect(() => {
    baseRef.current = chart.view;
    setView((current) => {
      const zoom = chart.view.w / current.w;
      if (!Number.isFinite(zoom) || zoom <= 1.02) return chart.view;
      return clampMapView(current, chart.view);
    });
  }, [chart.view]);

  const compact = stageSize.w > 0 && stageSize.w < 640;
  const placed = useMemo(() => {
    if (stageSize.w < 8 || stageSize.h < 8) return [] as PlacedWish[];
    const next: PlacedWish[] = [];
    const space = { view, stageW: stageSize.w, stageH: stageSize.h, compact };
    for (const group of groupMapWishes(wishes)) {
      const layout = chart.layouts.get(group.countryCode);
      if (!layout) continue;
      next.push(...placeCountryWishes([...group.open, ...group.granted], layout, space));
    }
    return next;
  }, [chart.layouts, compact, stageSize.h, stageSize.w, view, wishes]);
  const visible = useMemo(() => {
    if (stageSize.w < 8) return { shown: [] as VisibleIcon[], hidden: new Map<string, PlacedWish[]>() };
    return visibleWishIcons(placed, view, stageSize.w, stageSize.h, compact);
  }, [placed, view, stageSize, compact]);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const activeWish = wishes.find((wish) => wish.id === activeWishId) ?? null;
  const activePlaced = placed.find((item) => item.wish.id === activeWishId) ?? null;
  const zoom = chart.view.w / view.w;
  const zoomed = zoom > 1.02;

  function closeAnnotation() {
    setActiveWishId(null);
    setListCountry(null);
    setListIds(null);
    onSelectWish?.(null);
  }

  function openWish(wishId: string) {
    setListCountry(null);
    setListIds(null);
    setActiveWishId(wishId);
    onSelectWish?.(wishId);
  }

  function revealWish(wishId: string) {
    const item = placed.find((entry) => entry.wish.id === wishId);
    if (!item || stageSize.w < 8) {
      openWish(wishId);
      return;
    }
    const screen = mapToStage(item.x, item.y, viewRef.current, stageSize.w, stageSize.h);
    const margin = 36;
    const outside =
      screen.x < margin || screen.y < margin || screen.x > stageSize.w - margin || screen.y > stageSize.h - margin;
    const hidden = !visibleRef.current.shown.some((entry) => entry.wish.id === wishId);
    if (outside || hidden) {
      const nextScale = Math.min(MAX_ZOOM, Math.max(2.4, chart.view.w / viewRef.current.w));
      setView(viewForCountry(chart.view, { x: item.x, y: item.y }, nextScale));
    }
    openWish(wishId);
  }

  useEffect(() => {
    if (!selectedWishId) return;
    if (!wishes.some((wish) => wish.id === selectedWishId)) {
      setActiveWishId(null);
      return;
    }
    revealWish(selectedWishId);
    // revealWish reads the latest view and placement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWishId, wishes, placed, stageSize.w]);

  useEffect(() => {
    if (!activeWishId) return;
    if (!wishes.some((wish) => wish.id === activeWishId)) setActiveWishId(null);
  }, [activeWishId, wishes]);

  useEffect(() => {
    if (!activeWishId) return;
    previewRef.current?.focus({ preventScroll: true });
  }, [activeWishId]);

  useLayoutEffect(() => {
    const node = previewRef.current;
    if (!node || !activeWishId) return;
    const rect = node.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;
    setAnnotationSize((current) =>
      Math.abs(current.w - rect.width) < 1 && Math.abs(current.h - rect.height) < 1
        ? current
        : { w: rect.width, h: rect.height },
    );
  }, [activeWishId, locale, stageSize.w, annotationSize.w, annotationSize.h]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeAnnotation();
        return;
      }
      const stage = stageRef.current;
      if (!stage || (document.activeElement !== stage && !stage.contains(document.activeElement))) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setView((current) => zoomMapView(current, baseRef.current, 1.25, 0.5, 0.5));
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        setView((current) => zoomMapView(current, baseRef.current, 0.8, 0.5, 0.5));
      } else if (event.key === "0") {
        event.preventDefault();
        setView(baseRef.current);
      } else if (event.key.startsWith("Arrow") && chart.view.w / viewRef.current.w > 1.02) {
        event.preventDefault();
        const stepX = viewRef.current.w * 0.08;
        const stepY = viewRef.current.h * 0.08;
        const dx = event.key === "ArrowLeft" ? -stepX : event.key === "ArrowRight" ? stepX : 0;
        const dy = event.key === "ArrowUp" ? -stepY : event.key === "ArrowDown" ? stepY : 0;
        setView((current) => panMapView(current, baseRef.current, dx, dy));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // closeAnnotation is stable enough for this listener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart.view.w]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    function onWheel(event: WheelEvent) {
      // Trackpad pinch arrives as ctrl/meta wheel. A plain wheel keeps scrolling the page.
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = stage!.getBoundingClientRect();
      const anchorX = (event.clientX - rect.left) / rect.width;
      const anchorY = (event.clientY - rect.top) / rect.height;
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      setView((current) => zoomMapView(current, baseRef.current, factor, anchorX, anchorY));
    }
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [topology]);

  function stagePoint(clientX: number, clientY: number) {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top, rect };
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest(".map-annotation, .map-more-list, .map-zoom-controls")) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) {
      gesture.current = { x: event.clientX, y: event.clientY, moved: false, pinch: 0, panning: false };
    }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      gesture.current.moved = true;
    }
    if (zoomed || pointers.current.size === 2) event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (gesture.current.pinch > 0 && stageSize.w > 0) {
        const rect = stageRef.current!.getBoundingClientRect();
        const midX = (a!.x + b!.x) / 2;
        const midY = (a!.y + b!.y) / 2;
        const factor = dist / gesture.current.pinch;
        setView((current) =>
          zoomMapView(current, baseRef.current, factor, (midX - rect.left) / rect.width, (midY - rect.top) / rect.height),
        );
      }
      gesture.current.pinch = dist;
      gesture.current.moved = true;
      return;
    }
    const dx = event.clientX - gesture.current.x;
    const dy = event.clientY - gesture.current.y;
    if (Math.hypot(dx, dy) > TAP_SLOP) gesture.current.moved = true;
    if (!zoomed || !gesture.current.moved || stageSize.w < 8) return;
    gesture.current.panning = true;
    const mapDx = (-dx / stageSize.w) * viewRef.current.w;
    const mapDy = (-dy / stageSize.h) * viewRef.current.h;
    gesture.current.x = event.clientX;
    gesture.current.y = event.clientY;
    setView((current) => panMapView(current, baseRef.current, mapDx, mapDy));
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const start = pointers.current.get(event.pointerId);
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current.pinch = 0;
    if (!start || gesture.current.moved || gesture.current.panning) return;
    if ((event.target as HTMLElement).closest(".map-annotation, .map-more-list, .map-zoom-controls")) return;
    const point = stagePoint(event.clientX, event.clientY);
    const hits = [
      ...visible.shown.map((item) => ({
        kind: "wish" as const,
        id: item.wish.id,
        screenX: item.screenX,
        screenY: item.screenY,
        radius: hitRadius(item.size),
      })),
      ...bubbles.map((bubble) => ({
        kind: "bubble" as const,
        id: bubble.id,
        screenX: bubble.screenX,
        screenY: bubble.screenY,
        radius: 18,
      })),
    ];
    const hit = nearestHit(hits, point.x, point.y);
    if (!hit) {
      closeAnnotation();
      return;
    }
    if (hit.kind === "wish") openWish(hit.id);
    else openBubble(hit.id);
  }

  function openBubble(bubbleId: string) {
    const bubble = bubbles.find((item) => item.id === bubbleId);
    if (!bubble) return;
    if (zoom < MAX_ZOOM - 0.05) {
      setView(viewForCountry(chart.view, { x: bubble.mapX, y: bubble.mapY }, Math.min(MAX_ZOOM, Math.max(zoom * 2, 2.2))));
      setListCountry(null);
      setListIds(null);
      return;
    }
    const ids = bubble.countryCodes.flatMap((code) => (visible.hidden.get(code) ?? []).map((item) => item.wish.id));
    setActiveWishId(null);
    setListCountry(bubble.countryCodes.length === 1 ? bubble.countryCodes[0]! : bubble.countryName);
    setListIds(ids);
    setListPage(0);
  }

  const bubbles = useMemo(() => {
    const next: Array<{
      countryCode: string;
      countryName: string;
      count: number;
      screenX: number;
      screenY: number;
      mapX: number;
      mapY: number;
    }> = [];
    if (stageSize.w < 8) return [];
    for (const [countryCode, hidden] of visible.hidden) {
      if (hidden.length === 0) continue;
      const centroid = chart.points.get(countryCode);
      if (!centroid) continue;
      const screen = mapToStage(centroid.x, centroid.y, view, stageSize.w, stageSize.h);
      if (screen.x < 0 || screen.y < 0 || screen.x > stageSize.w || screen.y > stageSize.h) continue;
      const sample = hidden[0]!.wish;
      next.push({
        countryCode,
        countryName: sample.countryName,
        count: hidden.length,
        screenX: screen.x,
        screenY: Math.min(stageSize.h - 16, screen.y + 16),
        mapX: centroid.x,
        mapY: centroid.y,
      });
    }
    return clusterCountBubbles(next, compact ? 32 : 38);
  }, [visible.hidden, chart.points, view, stageSize, compact]);

  const lit = new Set(wishes.map((wish) => countryByCode(wish.countryCode)?.numeric).filter(Boolean));
  const selectedCountry = wishes.find((wish) => wish.id === (activeWishId ?? selectedWishId))?.countryCode ?? null;
  const selectedNumeric = selectedCountry ? countryByCode(selectedCountry)?.numeric : null;

  const annotation = (() => {
    if (!activeWish || !activePlaced || stageSize.w < 8) return null;
    const screen = mapToStage(activePlaced.x, activePlaced.y, view, stageSize.w, stageSize.h);
    const shown = visible.shown.find((item) => item.wish.id === activeWish.id);
    const size = shown?.size ?? 22;
    const bubbleW = Math.min(compact ? 168 : 220, stageSize.w - 12);
    const bubbleH = annotationSize.h;
    return {
      screen,
      size,
      box: placeAnnotation(screen.x, screen.y, size, bubbleW, bubbleH, stageSize.w, stageSize.h),
      bubbleW,
    };
  })();

  const listWishes = listIds
    ? placed.filter((item) => listIds.includes(item.wish.id))
    : listCountry
      ? (visible.hidden.get(listCountry) ?? [])
      : [];
  const listPageSize = 6;
  const listSlice = listWishes.slice(listPage * listPageSize, listPage * listPageSize + listPageSize);

  return (
    <div className="delivery-map">
      <div className="delivery-map-stage">
        <div
          ref={stageRef}
          className={`delivery-map-canvas ${zoomed ? "delivery-map-zoomed" : ""}`}
          style={{ aspectRatio: `${chart.view.w} / ${chart.view.h}` }}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={(event) => {
            pointers.current.delete(event.pointerId);
            gesture.current.moved = true;
          }}
        >
          <svg
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            className="delivery-map-svg"
            aria-hidden="true"
            preserveAspectRatio="xMidYMid meet"
          >
            <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="#49d7f2" />
            {chart.paths.map((item) =>
              item.numeric === "010" ? null : (
                <path
                  key={item.numeric + item.d.slice(0, 12)}
                  d={item.d}
                  fill={lit.has(item.numeric) ? "#ffe14a" : "#3dff7a"}
                  stroke={selectedNumeric === item.numeric ? "#ff2a3b" : "#1e272e"}
                  strokeWidth={selectedNumeric === item.numeric ? 2.6 : 1.8}
                  strokeLinejoin="round"
                />
              ),
            )}
          </svg>
          <div className="delivery-map-markers" role="list" aria-label={t("map.aria")}>
            {visible.shown.map((item) => {
              const place = country(item.wish.countryCode, item.wish.countryName);
              const label =
                item.wish.status === "granted"
                  ? t("map.previewAria", { country: place })
                  : t("map.fromIn", {
                      name: item.wish.nickname || t("card.friend"),
                      country: place,
                    });
              return (
                <button
                  key={item.wish.id}
                  type="button"
                  className={`map-marker ${item.wish.status === "granted" ? "map-marker-present" : "map-marker-letter"} ${
                    arriving.has(item.wish.id) ? "map-marker-arrive" : ""
                  } ${activeWishId === item.wish.id || selectedWishId === item.wish.id ? "map-marker-selected" : ""}`}
                  style={{
                    left: `${item.screenX}px`,
                    top: `${item.screenY}px`,
                    width: `${Math.max(28, item.size + 8)}px`,
                    height: `${Math.max(28, item.size + 6)}px`,
                  }}
                  aria-label={label}
                  tabIndex={0}
                  aria-expanded={activeWishId === item.wish.id}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (event.detail === 0) openWish(item.wish.id);
                  }}
                >
                  <span className="map-marker-art" style={{ width: item.size, height: item.size * 0.78 }}>
                    {item.wish.status === "granted" ? <PresentIcon /> : <EnvelopeIcon />}
                  </span>
                </button>
              );
            })}
            {bubbles.map((bubble) => (
              <button
                key={`more-${bubble.id}`}
                type="button"
                className="map-count-bubble"
                style={{ left: `${bubble.screenX}px`, top: `${bubble.screenY}px` }}
                aria-label={
                  bubble.countryCodes.length === 1
                    ? pluralMessage(bubble.count, "map.moreAria", {
                        country: country(bubble.countryCodes[0]!, bubble.countryName),
                      })
                    : pluralMessage(bubble.count, "map.moreNearby")
                }
                tabIndex={0}
                onClick={(event) => {
                  event.stopPropagation();
                  if (event.detail === 0) openBubble(bubble.id);
                }}
              >
                +{bubble.count}
              </button>
            ))}
          </div>
          {annotation && activeWish ? (
            <div
              ref={previewRef}
              className="map-annotation"
              role="dialog"
              aria-label={t("map.previewAria", { country: country(activeWish.countryCode, activeWish.countryName) })}
              tabIndex={-1}
              style={{ left: annotation.box.left, top: annotation.box.top, width: annotation.bubbleW }}
            >
              <button type="button" className="map-preview-close" onClick={closeAnnotation}>
                {t("map.close")}
              </button>
              <p className="map-annotation-text">{activeWish.text}</p>
              <p className="map-annotation-meta">
                {t("map.fromIn", {
                  name: activeWish.nickname || t("card.friend"),
                  country: country(activeWish.countryCode, activeWish.countryName),
                })}
              </p>
              {activeWish.status === "open" ? (
                <FundingBar
                  fundedLamports={activeWish.fundedLamports}
                  amountLamports={activeWish.amountLamports}
                  minGiftSol={MIN_GIFT_SOL}
                  compact
                />
              ) : (
                <p className="map-annotation-amount">
                  {t("card.progress", {
                    funded: formatSol(activeWish.fundedLamports, locale),
                    amount: formatSol(activeWish.amountLamports, locale),
                  })}
                </p>
              )}
              <Link
                href={href(activeWish.status === "granted" ? `/granted/${activeWish.id}` : `/wish/${activeWish.id}`)}
                className="btn-red tap map-annotation-action"
              >
                {activeWish.status === "granted" ? t("map.openPresent") : t("map.giftWish")}
              </Link>
            </div>
          ) : null}
          <div className="map-zoom-controls">
            <button type="button" aria-label={t("map.zoomIn")} onClick={() => setView((current) => zoomMapView(current, chart.view, 1.35, 0.5, 0.5))}>
              +
            </button>
            <button type="button" aria-label={t("map.zoomOut")} onClick={() => setView((current) => zoomMapView(current, chart.view, 1 / 1.35, 0.5, 0.5))}>
              −
            </button>
            <button type="button" aria-label={t("map.reset")} onClick={() => setView(chart.view)}>
              ↺
            </button>
          </div>
          {listCountry && listSlice.length > 0 ? (
            <div className="map-more-list" role="dialog" aria-label={t("map.moreList", { country: country(listCountry, listWishes[0]?.wish.countryName) })}>
              <div className="map-more-list-head">
                <p>{t("map.moreList", { country: country(listCountry, listWishes[0]?.wish.countryName) })}</p>
                <button type="button" className="map-preview-close" onClick={() => setListCountry(null)}>
                  {t("map.close")}
                </button>
              </div>
              <ul>
                {listSlice.map((item) => (
                  <li key={item.wish.id}>
                    <button type="button" onClick={() => openWish(item.wish.id)}>
                      {item.wish.text}
                    </button>
                  </li>
                ))}
              </ul>
              {listWishes.length > listPageSize ? (
                <div className="map-more-list-nav">
                  <button type="button" className="btn-pine tap" onClick={() => setListPage((page) => Math.max(0, page - 1))}>
                    {t("map.previous")}
                  </button>
                  <span>
                    {t("map.of", {
                      current: listPage + 1,
                      total: Math.ceil(listWishes.length / listPageSize),
                    })}
                  </span>
                  <button
                    type="button"
                    className="btn-pine tap"
                    onClick={() => setListPage((page) => Math.min(Math.ceil(listWishes.length / listPageSize) - 1, page + 1))}
                  >
                    {t("map.next")}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
