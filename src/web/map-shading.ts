import type { Geometry, Position } from "geojson";
import type { RepInfo } from "../shared/protocol";
import { resolveCandidates } from "../shared/routing";

/*
 * How the availability map colours a postcode area.
 * coverage map (src/lib/coverage/map-shading.ts): one continuous ramp, red for the bad end and
 * green for the good end, and a flat neutral for an answer of a different kind.
 */

export interface Fill {
  color: string;
  /** 0-1 fill opacity. */
  opacity: number;
}

/** Worst first. A straight red-to-green blend goes through khaki; the orange stop keeps it saturated. */
const RAMP = [[220, 38, 38], [249, 115, 22], [22, 163, 74]] as const;

/** Flat, so a red area does not look like an empty one. */
export const FILL_OPACITY = 0.72;
/** No rep serves the area. That is not "no free slots", so it is off the ramp. */
export const NO_REP_FILL: Fill = { color: "#94a3b8", opacity: 0.18 };
/** Every rep for the area waits for a fresh check, so the map gives no verdict. */
export const CHECKING_FILL: Fill = { color: "#64748b", opacity: 0.45 };

/** The ramp colour at `fraction` (0 = no free slots, 1 = the most free slots of any area). */
export function rampColor(fraction: number): string {
  const position = Math.min(1, Math.max(0, fraction)) * (RAMP.length - 1);
  const lower = Math.floor(position);
  const upper = Math.min(lower + 1, RAMP.length - 1);
  const mix = (i: number) => Math.round(RAMP[lower]![i]! + (RAMP[upper]![i]! - RAMP[lower]![i]!) * (position - lower));
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}

/** The legend bar, sampled from rampColor so it cannot show a different ramp from the map. */
export const RAMP_GRADIENT = `linear-gradient(to right, ${Array.from({ length: 11 }, (_, i) => rampColor(i / 10)).join(", ")})`;

export interface AreaRep {
  id: string;
  name: string;
  /** Confirmed free slots, or null while the rep waits for a fresh check. */
  free: number | null;
}

export interface AreaSummary {
  area: string;
  reps: AreaRep[];
  /** Confirmed free slots of every rep who serves the area. */
  free: number;
  /** Reps who wait for a fresh check; their slots are not counted. */
  checking: number;
}

/** The reps who serve an area (the same rule as a postcode lookup) and their confirmed free slots. */
export function summarise(area: string, reps: RepInfo[], freeByRep: Record<string, number | null>): AreaSummary {
  const { repIds } = resolveCandidates(reps, area);
  const serving = repIds.map((id) => ({ id, name: reps.find((rep) => rep.id === id)?.name ?? id, free: freeByRep[id] ?? null }));
  return {
    area,
    reps: serving,
    free: serving.reduce((sum, rep) => sum + (rep.free ?? 0), 0),
    checking: serving.filter((rep) => rep.free === null).length,
  };
}

/** Full green: more than 21 free slots in the next 7 days. A fixed point, so a colour means the same every day. */
export const GREEN_FROM = 22;

/** The ramp runs from 0 free (red) to GREEN_FROM free (green). */
export function areaFill(summary: AreaSummary): Fill {
  if (summary.reps.length === 0) return NO_REP_FILL;
  if (summary.checking === summary.reps.length) return CHECKING_FILL;
  return { color: rampColor(summary.free / GREEN_FROM), opacity: FILL_OPACITY };
}

/**
 * Where to write an area's code: the centroid of its largest outer ring, as [lat, lon].
 * Not the first polygon, which can be a small island.
 */
export function labelPoint(geometry: Geometry): [number, number] | null {
  const rings = geometry.type === "Polygon" ? [geometry.coordinates[0]] : geometry.type === "MultiPolygon" ? geometry.coordinates.map((polygon) => polygon[0]) : [];
  let best: { size: number; lat: number; lon: number } | null = null;
  for (const ring of rings) {
    const centroid = ring ? ringCentroid(ring) : null;
    if (centroid && (!best || centroid.size > best.size)) best = centroid;
  }
  return best ? [best.lat, best.lon] : null;
}

function ringCentroid(ring: Position[]): { size: number; lat: number; lon: number } | null {
  let twiceArea = 0;
  let lon = 0;
  let lat = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0 = 0, y0 = 0] = ring[j]!;
    const [x1 = 0, y1 = 0] = ring[i]!;
    const cross = x0 * y1 - x1 * y0;
    twiceArea += cross;
    lon += (x0 + x1) * cross;
    lat += (y0 + y1) * cross;
  }
  return twiceArea ? { size: Math.abs(twiceArea), lon: lon / (3 * twiceArea), lat: lat / (3 * twiceArea) } : null;
}

/** Leaflet sets tooltip content as innerHTML, and rep names come from the diary. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
