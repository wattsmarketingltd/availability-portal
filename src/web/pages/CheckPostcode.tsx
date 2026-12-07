import { COMPANY } from "../../shared/config";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { postcodeDistrict, postcodePrefix, resolveCandidates } from "../../shared/routing";
import { bookingHoursForDate, slotLabel, WEEK_DAYS } from "../../shared/time";
import { ageSeconds, dayLabel, repCells, useLive, useServerNow, type Cell } from "../live";
import { Alert, Badge, Button, Card, cn, EmptyState, FieldShell, Input, Page, PageHeader, SectionLabel, Skeleton } from "../ui";

/**
 * Slot buttons are all one width. When the list is wide enough for five, each start time keeps its
 * own column (10:00 first, 18:00 last), so the same time lines up from day to day.
 */
const SLOT_GRID = "grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 @min-[39.5rem]:grid-cols-5";
const HOUR_COLUMN: Record<number, string> = {
  10: "@min-[39.5rem]:col-start-1",
  12: "@min-[39.5rem]:col-start-2",
  14: "@min-[39.5rem]:col-start-3",
  16: "@min-[39.5rem]:col-start-4",
  18: "@min-[39.5rem]:col-start-5",
};

const RECENTS_KEY = "portal.recentPostcodes";

function loadRecents(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECENTS_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

interface FreeSlot {
  key: string;
  date: string;
  hour: number;
  reps: Array<{ id: string; name: string }>;
  /** No rep is confirmed free: the reps are free in the diary, but the day is not confirmed yet. */
  unconfirmed: boolean;
}

export function CheckPostcode() {
  const { state, setPostcode, recheck } = useLive();
  const now = useServerNow(state.offset);
  const [value, setValue] = useState("");
  const [week, setWeek] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [recents, setRecents] = useState(loadRecents);

  const postcode = value.trim().toUpperCase();
  const prefix = postcodePrefix(postcode);
  const invalid = postcode !== "" && !prefix;
  /** What the reps are found by: the district when the postcode has one ("BS4"), else the area. */
  const place = postcodeDistrict(postcode) || prefix;

  useEffect(() => {
    const timer = setTimeout(() => setPostcode(postcode), 150);
    return () => clearTimeout(timer);
  }, [postcode, setPostcode]);

  const remember = () => {
    if (!prefix) return;
    const next = [postcode, ...recents.filter((item) => item !== postcode)].slice(0, 5);
    setRecents(next);
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  };

  // Every role has the whole team, so the reps for the postcode are found here at once, with the hub's
  // own rule. The hub still gets the postcode (above), to check those reps first. Until the team has
  // loaded, the hub's answer is used.
  const team = useMemo(() => state.weekIds.flatMap((id) => (state.reps[id] ? [state.reps[id]] : [])), [state.weekIds, state.reps]);
  const localMatch = useMemo(() => (prefix && state.rosterReady ? resolveCandidates(team, postcode) : null), [prefix, postcode, team, state.rosterReady]);
  const match = localMatch ?? (prefix && state.match?.prefix === prefix ? state.match : null);
  const dates = state.dates.slice(week * WEEK_DAYS, (week + 1) * WEEK_DAYS);
  const reps = useMemo(() => (match?.repIds ?? []).flatMap((id) => (state.reps[id] ? [state.reps[id]] : [])), [match, state.reps]);
  const perRep = reps.map((rep) => ({ rep, cells: repCells(state.cells[rep.id], state.dates, now), age: ageSeconds(state.cells[rep.id], now) }));
  const checking = perRep.filter(({ cells }) => cells.some((cell) => cell.state === "checking")).map(({ rep }) => rep.name);

  const cellAt = (cells: Cell[], date: string, hour: number) => cells.find((cell) => cell.date === date && cell.hour === hour);
  const freeSlots = (forDates: string[]): FreeSlot[] => forDates.flatMap((date) => {
    const hours = [...new Set(perRep.flatMap(({ cells }) => cells.filter((cell) => cell.date === date).map((cell) => cell.hour)))].sort((a, b) => a - b);
    return hours.flatMap((hour) => {
      const repsIn = (wanted: "free" | "unconfirmed") => perRep.filter(({ cells }) => cellAt(cells, date, hour)?.state === wanted).map(({ rep }) => ({ id: rep.id, name: rep.name }));
      const free = repsIn("free");
      const shown = free.length ? free : repsIn("unconfirmed");
      return shown.length ? [{ key: `${date}:${hour}`, date, hour, reps: shown, unconfirmed: !free.length }] : [];
    });
  });
  const weekSlots = freeSlots(dates);
  const allSlots = freeSlots(state.dates);
  const soonest = allSlots.find((slot) => !slot.unconfirmed) ?? allSlots[0];
  const unconfirmedCount = weekSlots.filter((slot) => slot.unconfirmed).length;
  const selected = weekSlots.find((slot) => slot.key === selectedKey) ?? (selectedKey ? undefined : soonest);
  const selectedAge = selected
    ? Math.max(...selected.reps.map((rep) => perRep.find((item) => item.rep.id === rep.id)?.age ?? 0))
    : null;

  return (
    <Page>
      <PageHeader
        crumbs={["Availability", "Check postcode"]}
        title="Check a postcode"
        description="Type the customer's postcode. You see every free slot, a week at a time."
      />
      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[999_1_600px] space-y-4">
          <Card className="space-y-3">
            <FieldShell
              label="Customer postcode"
              htmlFor="postcode"
              hint="A full postcode or only the first part, for example SO10."
              error={invalid ? "A UK postcode starts with 1 or 2 letters, for example SO10 or B1." : undefined}
            >
              <Input
                id="postcode"
                value={value}
                onChange={(event) => { setValue(event.target.value); setSelectedKey(null); }}
                onKeyDown={(event) => { if (event.key === "Enter") remember(); }}
                placeholder="e.g. SO10 1AA"
                spellCheck={false}
                autoFocus
              />
            </FieldShell>
            {recents.length ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-ink-muted">Recent on this device</span>
                {recents.map((item) => (
                  <Button key={item} variant="secondary" size="xs" onClick={() => { setValue(item); setSelectedKey(null); }}>{item}</Button>
                ))}
              </div>
            ) : null}
          </Card>

          {!prefix ? (
            <EmptyState title="Enter a postcode to begin" description="The first part is enough, for example SO10. Results show as you type." />
          ) : !match ? (
            <Card className="space-y-3"><Skeleton className="h-7 w-1/3" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></Card>
          ) : !reps.length ? (
            <EmptyState
              title={`No rep covers ${place}`}
              description={`Tell your contact at ${COMPANY} about this postcode.`}
            />
          ) : (
            <section aria-label="Free slots" className="overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
                <div>
                  <h2 className="text-lg font-semibold">
                    {place} · {reps.length} {reps.length === 1 ? "rep" : "reps"}
                  </h2>
                  <p className="text-xs text-ink-muted">
                    {weekSlots.length - unconfirmedCount} free slots this week{unconfirmedCount ? ` · ${unconfirmedCount} not confirmed` : ""}{checking.length ? ` · checking ${checking.join(", ")}` : " · updates on its own"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" aria-label="Previous week" disabled={week === 0} onClick={() => { setWeek(0); setSelectedKey(null); }}>
                    <ChevronLeft aria-hidden className="h-3.5 w-3.5" />
                  </Button>
                  <span className="whitespace-nowrap text-sm font-medium tabular-nums">
                    {dates[0] ? dayLabel(dates[0]) : ""} - {dates[dates.length - 1] ? dayLabel(dates[dates.length - 1]!) : ""}
                  </span>
                  <Button variant="secondary" size="sm" aria-label="Next week" disabled={week === 1} onClick={() => { setWeek(1); setSelectedKey(null); }}>
                    <ChevronRight aria-hidden className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              {dates.map((date, i) => {
                const slots = weekSlots.filter((slot) => slot.date === date);
                const tag = week === 0 && i === 0 ? "Today" : week === 0 && i === 1 ? "Tomorrow" : null;
                return (
                  <div key={date} className="grid grid-cols-[120px_minmax(0,1fr)] items-start gap-4 border-b border-border px-5 py-3 last:border-b-0">
                    <div className="flex flex-col items-start gap-1 pt-0.5">
                      <span className="text-sm font-medium">{dayLabel(date)}</span>
                      {tag ? <Badge variant="secondary">{tag}</Badge> : null}
                    </div>
                    {slots.length ? (
                      <div className="@container"><div className={SLOT_GRID}>
                        {slots.map((slot) => {
                          const isSelected = slot.key === selected?.key;
                          return (
                            <button
                              key={slot.key}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => { setSelectedKey(slot.key); remember(); }}
                              className={cn(
                                "flex min-h-10 min-w-0 flex-col items-start gap-0.5 rounded-md border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                                HOUR_COLUMN[slot.hour],
                                isSelected ? "border-brand bg-brand-subtle text-brand-dark ring-1 ring-brand" : "border-border bg-surface hover:border-ink-faint",
                                slot.unconfirmed && "border-dashed",
                              )}
                            >
                              <span className="whitespace-nowrap text-[13px] font-medium tabular-nums">{slotLabel(slot.hour)}</span>
                              {slot.unconfirmed ? <span className="text-3xs font-semibold uppercase tracking-wide text-ink-muted">Not confirmed</span> : null}
                              <span className={cn("line-clamp-2 text-xs", isSelected ? "text-brand-dark" : "text-ink-muted")}>{slot.reps.map((rep) => rep.name).join(", ")}</span>
                            </button>
                          );
                        })}
                      </div></div>
                    ) : (
                      <p className="pt-0.5 text-sm text-ink-muted">
                        {!bookingHoursForDate(date).length
                          ? "Closed"
                          : perRep.length && perRep.every(({ cells }) => cells.filter((cell) => cell.date === date).every((cell) => cell.state === "checking"))
                            ? "Checking…"
                            : "No free slots"}
                      </p>
                    )}
                  </div>
                );
              })}
            </section>
          )}
        </div>

        <aside aria-label="Details" className="min-w-0 flex-[1_1_300px] space-y-4">
          {match && soonest ? (
            <Card className="space-y-1">
              <SectionLabel>{soonest.unconfirmed ? "Soonest free (not confirmed)" : "Soonest free"}</SectionLabel>
              <p className="pt-1 text-lg font-semibold">{dayLabel(soonest.date)} · <span className="tabular-nums">{slotLabel(soonest.hour)}</span></p>
              <p className="text-sm text-ink-muted">{soonest.reps.map((rep) => rep.name).join(" or ")}</p>
            </Card>
          ) : null}
          {match && selected ? (
            <Card className="space-y-3">
              <SectionLabel>Selected slot</SectionLabel>
              <div>
                <p className="text-lg font-semibold">{dayLabel(selected.date)} · <span className="tabular-nums">{slotLabel(selected.hour)}</span></p>
                <p className="text-sm text-ink-muted">Free with {selected.reps.map((rep) => rep.name).join(" or ")}</p>
              </div>
              {selected.unconfirmed ? (
                <>
                  <Badge variant="warning">Not confirmed</Badge>
                  <p className="text-xs text-ink-muted">Free in the diary {selectedAge ?? 0} s ago, but {COMPANY} has not confirmed who works that Saturday yet.</p>
                </>
              ) : <Badge variant="success">Verified free {selectedAge ?? 0} s ago</Badge>}
              <Button variant="secondary" className="w-full" onClick={recheck}>
                <RefreshCw aria-hidden className="h-4 w-4" />Re-check now
              </Button>
              <p className="text-xs text-ink-muted">Viewing a slot does not reserve it.</p>
            </Card>
          ) : null}
          {match && reps.length ? (
            <Card className="space-y-3">
              <SectionLabel>Reps for {place}</SectionLabel>
              {perRep.map(({ rep, cells }) => (
                <div key={rep.id} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-bg text-xs font-semibold">{rep.name.slice(0, 1)}</span>
                    <span className="text-sm font-medium">{rep.name}</span>
                  </span>
                  <span className="text-xs text-ink-muted tabular-nums">
                    {cells.some((cell) => cell.state === "checking") ? "checking" : `${cells.filter((cell) => dates.includes(cell.date) && cell.state === "free").length} free${cells.some((cell) => dates.includes(cell.date) && cell.state === "unconfirmed") ? ` · ${cells.filter((cell) => dates.includes(cell.date) && cell.state === "unconfirmed").length} not confirmed` : ""}`}
                  </span>
                </div>
              ))}
            </Card>
          ) : null}
        </aside>
      </div>
    </Page>
  );
}
