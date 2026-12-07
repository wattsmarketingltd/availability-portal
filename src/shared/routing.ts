import { areaOf } from "./areas";
import type { RepInfo } from "./protocol";

/** The postcode area: the leading 1-2 letters ("SO10 1AA" -> "SO", "B1" -> "B"). */
export function postcodePrefix(postcode: string): string {
  return postcode.trim().toUpperCase().replace(/\s+/g, "").match(/^[A-Z]{1,2}/)?.[0] ?? "";
}

/** The district: the area and its number ("BS4 1AA" -> "BS4", "EC1A 1BB" -> "EC1"). Empty when only the area is given. */
export function postcodeDistrict(postcode: string): string {
  // A full postcode ends in digit-letter-letter; the part before it is the outward code.
  const outward = postcode.trim().toUpperCase().replace(/\s*\d[A-Z]{2}$/, "").split(/\s+/)[0] ?? "";
  return outward.match(/^[A-Z]{1,2}\d{1,2}/)?.[0] ?? "";
}

/**
 * The reps who cover a postcode: the whole area, or its district. With no district in the
 * postcode ("BS", or an area on the map), a rep who covers a part of the area counts.
 */
export function resolveCandidates(reps: RepInfo[], postcode: string): { prefix: string; repIds: string[] } {
  const prefix = postcodePrefix(postcode);
  if (!prefix) return { prefix, repIds: [] };
  const district = postcodeDistrict(postcode);
  const covers = (token: string) => token === prefix || (district ? token === district : areaOf(token) === prefix);
  return { prefix, repIds: reps.filter((rep) => rep.areas.some(covers)).map((rep) => rep.id) };
}
