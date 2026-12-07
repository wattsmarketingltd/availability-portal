import { useQuery } from "@tanstack/react-query";
import type { Feature, FeatureCollection } from "geojson";
import type { GeoJSON, LeafletMouseEvent, Map as LeafletMap, PathOptions, Tooltip } from "leaflet";
import { RefreshCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { WEEK_DAYS } from "../../shared/time";
import { repCells, useLive, useServerNow } from "../live";
import {
  areaFill,
  CHECKING_FILL,
  escapeHtml,
  FILL_OPACITY,
  GREEN_FROM,
  labelPoint,
  NO_REP_FILL,
  RAMP_GRADIENT,
  summarise,
  type AreaSummary,
  type Fill,
} from "../map-shading";
import { teamPlaceholder } from "../TeamState";
import { Alert, Button, cn, Page, PageHeader, Skeleton } from "../ui";

/** Postcode area outlines (public/geo; the source and licence are in the README). Keyed by area code in `properties.a`. */
const AREAS_FILE = "/geo/postcode-areas.geojson";
/** CC BY-SA 3.0 requires this credit wherever the boundaries are drawn. */
const BOUNDARY_CREDIT = 'Postcode areas &copy; Wikipedia contributors, <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>';
const STROKE: PathOptions = { color: "#334155", weight: 1, opacity: 0.7 };
/** Leaflet paints tooltips white in both themes, so the muted colour is a literal, not a theme token. */
const TOOLTIP_MUTED = "#64748b";

export function AvailabilityMap() {
  const { state, recheck } = useLive();
  const now = useServerNow(state.offset);
  const geometry = useQuery({
    queryKey: ["geo", AREAS_FILE],
    queryFn: async () => {
      const response = await fetch(AREAS_FILE);
      if (!response.ok) throw new Error(`The boundary file returned ${response.status}`);
      return (await response.json()) as FeatureCollection;
    },
    staleTime: Infinity,
  });

  const reps = state.weekIds.flatMap((id) => (state.reps[id] ? [state.reps[id]] : []));
  const dates = state.dates.slice(0, WEEK_DAYS);
  // A rep whose data is older than the freshness limit counts as null, never as its old free slots.
  const freeByRep = Object.fromEntries(reps.map((rep) => {
    const cells = repCells(state.cells[rep.id], dates, now);
    return [rep.id, cells.some((cell) => cell.state === "checking") ? null : cells.filter((cell) => cell.state === "free").length];
  }));
  const codes = (geometry.data?.features ?? []).map((feature) => String(feature.properties?.a ?? ""));
  const summaries = new Map(codes.map((code) => [code, summarise(code, reps, freeByRep)]));
  const checkingReps = Object.values(freeByRep).filter((free) => free === null).length;

  const fillFor = (code: string) => {
    const summary = summaries.get(code);
    return summary ? areaFill(summary) : NO_REP_FILL;
  };
  // Repaint only when a colour or a tooltip would change, not on every clock tick.
  const paintKey = JSON.stringify([...summaries.values()].map((s) => [s.free, s.checking, s.reps.map((rep) => rep.free)]));

  return (
    <Page wide>
      <PageHeader
        crumbs={["Availability", "Availability map"]}
        title="Availability map"
        description="Free 2-hour slots in each postcode area over the next 7 days, from the reps who cover it. Red has no free slots; green has more than 21."
        actions={
          <>
            <p role="status" className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", checkingReps ? "bg-warning" : "animate-pulse bg-brand")} />
              {checkingReps ? `Checking ${checkingReps} of ${reps.length} reps` : `Live · all ${reps.length} reps checked`}
            </p>
            <Button variant="secondary" onClick={recheck}>
              <RefreshCw aria-hidden className="h-4 w-4" />Re-check all
            </Button>
          </>
        }
      />
      {teamPlaceholder(state) ?? (geometry.isError ? (
        <Alert tone="error">The map could not be loaded: {geometry.error.message}.</Alert>
      ) : (
        <section aria-label="Availability by postcode area" className="relative min-h-[480px] flex-1 overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
          {geometry.data ? (
            <AreaMap
              geometry={geometry.data}
              fillFor={fillFor}
              tooltipFor={(code) => tooltip(summaries.get(code), code)}
              paintKey={paintKey}
              legend={<Legend />}
            />
          ) : (
            <Skeleton className="absolute inset-0 h-full w-full" />
          )}
        </section>
      ))}
    </Page>
  );
}

function tooltip(summary: AreaSummary | undefined, code: string): string {
  const line = (text: string, muted = false) => `<div${muted ? ` style="color:${TOOLTIP_MUTED}"` : ""}>${escapeHtml(text)}</div>`;
  const parts = [`<div style="font-weight:600">${escapeHtml(code)}</div>`];
  if (!summary || summary.reps.length === 0) {
    parts.push(line("No rep covers this area", true));
  } else {
    const counted = summary.reps.length - summary.checking;
    if (counted > 0) parts.push(line(`${summary.free} free ${summary.free === 1 ? "slot" : "slots"} in the next 7 days`));
    for (const rep of summary.reps) parts.push(line(`${rep.name}: ${rep.free === null ? "checking" : `${rep.free} free`}`, true));
  }
  return `<div style="line-height:1.45">${parts.join("")}</div>`;
}

function Legend() {
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-ink">Free slots, next 7 days</p>
      <div className="space-y-1">
        <div aria-hidden className="h-2.5 w-48 rounded-sm border border-border" style={{ backgroundImage: RAMP_GRADIENT, opacity: FILL_OPACITY }} />
        <div className="flex w-48 justify-between text-2xs text-ink-muted"><span>0 free</span><span>{GREEN_FROM}+ free</span></div>
      </div>
      <div className="flex gap-3 text-2xs text-ink-muted">
        <LegendKey fill={NO_REP_FILL} label="No rep" />
        <LegendKey fill={CHECKING_FILL} label="Checking" />
      </div>
    </div>
  );
}

function LegendKey({ fill, label }: { fill: Fill; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="h-3 w-3 rounded-sm border border-border" style={{ backgroundColor: fill.color, opacity: fill.opacity }} />
      {label}
    </span>
  );
}

const codeOf = (source: unknown) => String((source as { feature?: Feature } | null)?.feature?.properties?.a ?? "");

/**
 * Plain Leaflet, built once and repainted with setStyle.
 * Leaflet is imported inside the effect, so it loads only on this page.
 */
function AreaMap({ geometry, fillFor, tooltipFor, paintKey, legend }: {
  geometry: FeatureCollection;
  fillFor: (code: string) => Fill;
  tooltipFor: (code: string) => string;
  paintKey: string;
  legend: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const layer = useRef<GeoJSON | null>(null);
  const hover = useRef<{ tooltip: Tooltip | null; source: unknown }>({ tooltip: null, source: null });
  // Leaflet keeps the callbacks it was given, so they read the latest paint through a ref.
  const paint = useRef({ fillFor, tooltipFor });
  useLayoutEffect(() => {
    paint.current = { fillFor, tooltipFor };
  });
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [tilesFailed, setTilesFailed] = useState(false);

  const styleFor = (code: string): PathOptions => {
    const fill = paint.current.fillFor(code);
    return { ...STROKE, fillColor: fill.color, fillOpacity: fill.opacity };
  };

  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | null = null;
    let observer: ResizeObserver | null = null;
    void (async () => {
      try {
        const L = await import("leaflet");
        if (cancelled || !container.current) return;
        // A fixed view, not fitBounds: with maxBounds set, Leaflet clamps a fit to maxZoom.
        map = L.map(container.current, { center: [54.6, -3.0], zoom: 6, minZoom: 5, maxZoom: 12, maxBounds: [[49, -11], [61.5, 3]], maxBoundsViscosity: 0.8 });
        map.attributionControl.addAttribution(BOUNDARY_CREDIT);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        })
          .on("tileerror", () => setTilesFailed(true))
          .on("tileload", () => setTilesFailed(false))
          .addTo(map);

        // One tooltip for the map, not one per area: neighbours share edges, so per-area tooltips stack up.
        const tooltip = L.tooltip({ direction: "top", offset: [0, -6] });
        hover.current = { tooltip, source: null };
        const follow = (event: LeafletMouseEvent) => {
          if (event.propagatedFrom !== hover.current.source) {
            hover.current.source = event.propagatedFrom;
            tooltip.setContent(paint.current.tooltipFor(codeOf(event.propagatedFrom)));
          }
          tooltip.setLatLng(event.latlng);
          map?.openTooltip(tooltip);
        };
        layer.current = L.geoJSON(geometry, { style: (feature) => styleFor(codeOf({ feature })) })
          .on({
            mouseover: follow,
            mousemove: follow,
            mouseout: (event) => {
              if (event.propagatedFrom !== hover.current.source) return;
              hover.current.source = null;
              map?.closeTooltip(tooltip);
            },
          })
          .addTo(map);

        L.layerGroup(geometry.features.flatMap((feature) => {
          const point = feature.geometry ? labelPoint(feature.geometry) : null;
          const code = String(feature.properties?.a ?? "");
          return point ? [L.marker(point, { interactive: false, keyboard: false, icon: L.divIcon({ className: "map-area-label", html: escapeHtml(code), iconSize: [28, 14], iconAnchor: [14, 7] }) })] : [];
        })).addTo(map);

        observer = new ResizeObserver(() => map?.invalidateSize());
        observer.observe(container.current);
        setStatus("ready");
      } catch (error) {
        console.error("The availability map could not be built", error);
        if (!cancelled) setStatus("failed");
      }
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      map?.remove();
      layer.current = null;
      hover.current = { tooltip: null, source: null };
    };
  }, [geometry]);

  // New data repaints the areas in place; an open tooltip gets the new figures instead of closing.
  useEffect(() => {
    layer.current?.setStyle((feature) => styleFor(codeOf({ feature })));
    const { tooltip, source } = hover.current;
    if (tooltip && source) tooltip.setContent(paint.current.tooltipFor(codeOf(source)));
  }, [paintKey, status]);

  return (
    <div className="absolute inset-0">
      {/* Leaflet adds classes to this node, so React must never rewrite its class attribute. */}
      <div ref={container} aria-label="Map of free slots by postcode area" className="z-0 h-full w-full" />
      {status === "loading" ? <Skeleton className="absolute inset-0 z-[500] h-full w-full" /> : null}
      {status === "failed" ? (
        <div className="absolute inset-0 z-[500] flex items-center bg-surface p-4"><Alert tone="error">The map could not be built. Reload the page to try again.</Alert></div>
      ) : null}
      {tilesFailed ? (
        <p className="pointer-events-none absolute inset-x-0 top-3 z-[400] mx-auto w-fit max-w-md rounded-md border border-warning bg-surface/95 px-3 py-2 text-xs shadow-sm">
          The base map could not be loaded from tile.openstreetmap.org. The area colours are still correct.
        </p>
      ) : null}
      {status === "ready" ? (
        // Top right on a phone, so it never covers the boundary credit, which the licence requires.
        <div className="pointer-events-none absolute top-3 right-3 z-[400] rounded-md sm:top-auto sm:right-auto sm:bottom-3 sm:left-3 border border-border bg-surface/95 px-3 py-2 shadow-sm">{legend}</div>
      ) : null}
    </div>
  );
}
