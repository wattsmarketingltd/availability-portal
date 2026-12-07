/*
 * A rep's cover is a list of tokens: a whole postcode area ("G") or one district ("BS4").
 * People type it the way the sales team writes it: "G/ AB/ BS1-12/ EX3/4/5/7, NR 1-5".
 */

const NUMBERS = /^(\d{1,2})(?:-(\d{1,2}))?$/;

/** A token as the API accepts it: an area, or an area and a district number. */
export const AREA_TOKEN = /^[A-Z]{1,2}\d{0,2}$/;

/** The 124 UK postcode areas. A rep's cover can use only these letters. */
const UK_AREAS = new Set(
  ("AB AL B BA BB BD BH BL BN BR BS BT CA CB CF CH CM CO CR CT CV CW DA DD DE DG DH DL DN DT DY E EC EH EN EX FK FY G GL GU GY "
    + "HA HD HG HP HR HS HU HX IG IM IP IV JE KA KT KW KY L LA LD LE LL LN LS LU M ME MK ML N NE NG NN NP NR NW OL OX PA PE PH PL PO PR "
    + "RG RH RM S SA SE SG SK SL SM SN SO SP SR SS ST SW SY TA TD TF TN TQ TR TS TW UB W WA WC WD WF WN WR WS WV YO ZE").split(" "),
);

export const isUkArea = (code: string) => UK_AREAS.has(code);

/** The real areas that start with the same letter, to offer after a wrong code. */
export const areasLike = (code: string) => [...UK_AREAS].filter((area) => area[0] === code[0]);

/** Why a typed piece was not kept. */
export interface AreaProblem {
  piece: string;
  reason: "not-a-code" | "unknown-area" | "range" | "no-area" | "district-letter";
}

/** "BS4" -> "BS", "G" -> "G". */
export function areaOf(token: string): string {
  return token.match(/^[A-Z]{1,2}/)?.[0] ?? "";
}

/**
 * "N / EX3/4/5-7" -> ["N", "EX3", "EX4", "EX5", "EX6", "EX7"]. Letters with no number after them
 * mean the whole area; bare numbers belong to the area before them. What cannot be read, or is
 * not a real UK area, is reported with the reason and not kept.
 */
export function parseAreas(text: string): { areas: string[]; invalid: string[]; problems: AreaProblem[] } {
  const problems: AreaProblem[] = [];
  const order: string[] = [];
  const whole = new Set<string>();
  const districts = new Map<string, Set<number>>();
  let area = "";
  let noNumbersYet = false;
  const seen = (code: string) => { if (!order.includes(code)) order.push(code); };
  const closeArea = () => {
    if (noNumbersYet) { whole.add(area); seen(area); }
    noNumbersYet = false;
  };

  for (const piece of text.toUpperCase().split(/[\s,;/]+/).filter(Boolean)) {
    const parts = piece.match(/^([A-Z]{1,2})?(\d.*)?$/);
    // After a piece that cannot be read, a bare number has no area to belong to.
    if (!parts) { problems.push({ piece, reason: "not-a-code" }); closeArea(); area = ""; continue; }
    const [, letters, numbers] = parts;
    if (letters) {
      closeArea();
      if (!isUkArea(letters)) { problems.push({ piece, reason: "unknown-area" }); area = ""; continue; }
      area = letters;
      noNumbersYet = !numbers;
    }
    if (!numbers) continue;
    const range = numbers.match(NUMBERS);
    const from = Number(range?.[1]);
    const to = Number(range?.[2] ?? range?.[1]);
    if (!area) { problems.push({ piece, reason: "no-area" }); continue; }
    if (!range) { problems.push({ piece, reason: /^\d{1,2}[A-Z]$/.test(numbers) ? "district-letter" : "not-a-code" }); continue; }
    if (to < from) { problems.push({ piece, reason: "range" }); continue; }
    noNumbersYet = false;
    seen(area);
    const set = districts.get(area) ?? new Set<number>();
    districts.set(area, set);
    for (let n = from; n <= to; n++) set.add(n);
  }
  closeArea();

  const areas = order.flatMap((code) => (whole.has(code) ? [code] : [...(districts.get(code) ?? [])].sort((a, b) => a - b).map((n) => `${code}${n}`)));
  return { areas, invalid: problems.map((problem) => problem.piece), problems };
}

/** The short form of the tokens, which parseAreas reads back: "N, EX3-7, TR1/10/30-32". */
export function formatAreas(areas: string[]): string {
  const groups = new Map<string, number[] | null>(); // null = the whole area
  for (const token of areas) {
    const code = areaOf(token);
    const number = token.slice(code.length);
    if (!number) groups.set(code, null);
    else if (groups.get(code) !== null) groups.set(code, [...(groups.get(code) ?? []), Number(number)]);
  }
  return [...groups].map(([code, numbers]) => {
    if (!numbers) return code;
    const sorted = [...numbers].sort((a, b) => a - b);
    const runs: string[] = [];
    for (let i = 0; i < sorted.length; i++) {
      let j = i;
      while (sorted[j + 1] === sorted[j]! + 1) j++;
      runs.push(j > i ? `${sorted[i]}-${sorted[j]}` : `${sorted[i]}`);
      i = j;
    }
    return code + runs.join("/");
  }).join(", ");
}

/** One entry for each area in a rep's cover: "BS" with the label "BS1-12" and 12 districts; 0 districts = the whole area. */
export function groupAreas(areas: string[]): Array<{ code: string; label: string; districts: number }> {
  return [...new Set(areas.map(areaOf))].map((code) => {
    const tokens = areas.filter((token) => areaOf(token) === code);
    return { code, label: formatAreas(tokens), districts: tokens.includes(code) ? 0 : tokens.length };
  });
}

/** The cover with more tokens added. A whole area replaces its districts, and nothing repeats. */
export function mergeAreas(existing: string[], added: string[]): string[] {
  return parseAreas(`${formatAreas(existing)}, ${formatAreas(added)}`).areas;
}
