import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, RefreshCw, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { SlotDetail, SlotItem } from "../../shared/api";
import { areaOf, formatAreas } from "../../shared/areas";
import { MAX_AGE_MS } from "../../shared/protocol";
import { bookingHoursForDate, slotLabel, WEEK_DAYS } from "../../shared/time";
import { ageSeconds, dayLabel, repCells, TIMEZONE, useLive, useServerNow, type Cell, type CellState } from "../live";
import { api, errorMessage } from "../api";
import { teamPlaceholder } from "../TeamState";
import { Alert, Badge, Button, cn, IconButton, Input, Page, PageHeader, SectionLabel, Skeleton, type BadgeVariant } from "../ui";
import { Select } from "../select";

/** Every slot start in the grid; Saturday has the first two only. */
const HOURS = [10, 13, 16, 19] as const;
// Spacing: 4px between slots, 8px inside each day, a divider line between days.
const DAY_COLUMN = "grid grid-cols-4 gap-1";
// The rep column is narrower on a phone, so more of the week shows next to it.
const ROW = "grid grid-cols-[148px_repeat(7,minmax(148px,1fr))] sm:grid-cols-[208px_repeat(7,minmax(148px,1fr))]";
const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
/** Each day is its own column: a divider on the left, equal padding, a light tint at the weekend. */
const dayCell = (date: string) => cn("border-l border-border px-2", isWeekend(date) && "bg-bg");

const LABEL: Record<CellState, string> = {
  free: "Available",
  unconfirmed: "Not confirmed",
  booked: "Booked",
  timeoff: "Time off",
  off: "Not working",
  past: "Past",
  checking: "Checking",
};

const VARIANT: Record<CellState, BadgeVariant> = {
  free: "success",
  unconfirmed: "warning",
  booked: "destructive",
  timeoff: "secondary",
  off: "outline",
  past: "secondary",
  checking: "warning",
};

const LEGEND: CellState[] = ["free", "unconfirmed", "booked", "timeoff", "checking"];

const time = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

export function TeamWeek() {
  const { state, recheck } = useLive();
  const now = useServerNow(state.offset);
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("All");
  const [week, setWeek] = useState(0);
  const [focus, setFocus] = useState<string | null>(null); // `${date}:${hour}`
  const [selected, setSelected] = useState<string | null>(null); // `${repId}:${date}:${hour}`

  const dates = state.dates.slice(week * WEEK_DAYS, (week + 1) * WEEK_DAYS);
  const allReps = state.weekIds.flatMap((id) => (state.reps[id] ? [state.reps[id]] : []));
  const areas = useMemo(() => [...new Set(allReps.flatMap((rep) => rep.areas.map(areaOf)))].sort(), [allReps]);

  const rows = allReps
    .filter((rep) => (!query.trim() || rep.name.toLowerCase().includes(query.trim().toLowerCase())) && (area === "All" || rep.areas.some((token) => areaOf(token) === area)))
    .map((rep) => ({ rep, cells: repCells(state.cells[rep.id], dates, now), age: ageSeconds(state.cells[rep.id], now) }));

  const cellAt = (cells: Cell[], date: string, hour: number) => cells.find((cell) => cell.date === date && cell.hour === hour);
  const isFree = (cells: Cell[], date: string, hour: number) => cellAt(cells, date, hour)?.state === "free";

  if (focus) {
    const [date, hour] = focus.split(":");
    rows.sort((a, b) => Number(isFree(b.cells, date!, Number(hour))) - Number(isFree(a.cells, date!, Number(hour))) || a.rep.name.localeCompare(b.rep.name));
  }

  const checkingCount = rows.filter((row) => row.cells.some((cell) => cell.state === "checking")).length;
  /** Slots in `state` across the reps on screen, for one slot, one day or the whole week. */
  const total = (state: CellState, date?: string, hour?: number) =>
    rows.reduce((sum, row) => sum + row.cells.filter((cell) => cell.state === state && (!date || cell.date === date) && (hour === undefined || cell.hour === hour)).length, 0);
  const oldest = Math.max(0, ...rows.map((row) => row.age ?? 0));
  const detail = (() => {
    if (!selected) return null;
    const [id, date, hour] = selected.split(":");
    const row = rows.find((item) => item.rep.id === id);
    const cell = row ? cellAt(row.cells, date!, Number(hour)) : undefined;
    return row && cell ? { row, cell } : null;
  })();

  return (
    <Page wide>
      <PageHeader
        crumbs={["Availability", "Team week"]}
        title="Team week"
        description="Every rep and every 2-hour slot, by start time. The number under each time is how many reps are free then; select it to sort by it."
        actions={
          <>
            <p role="status" className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", checkingCount ? "bg-warning" : "animate-pulse bg-brand")} />
              {checkingCount ? `Checking ${checkingCount} of ${rows.length} reps` : `Live · all ${rows.length} reps checked in the last ${Math.max(oldest, 1)} s`}
            </p>
            <Button variant="secondary" onClick={recheck}>
              <RefreshCw aria-hidden className="h-4 w-4" />Re-check all
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-56"><Input size="sm" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a rep" aria-label="Find a rep" /></div>
          <div className="w-40">
            <Select selectSize="sm" searchable value={area} onChange={(event) => setArea(event.target.value)} aria-label="Postcode area">
              <option value="All">All areas</option>
              {areas.map((item) => <option key={item} value={item}>{item}</option>)}
            </Select>
          </div>
          {/* The arrows and the dates stay together on one line. */}
          <span className="flex items-center gap-2">
            <Button variant="secondary" size="sm" aria-label="Previous week" disabled={week === 0} onClick={() => { setWeek(0); setFocus(null); }}>
              <ChevronLeft aria-hidden className="h-3.5 w-3.5" />
            </Button>
            <span className="whitespace-nowrap text-sm font-medium tabular-nums">{dates[0] ? dayLabel(dates[0]) : ""} - {dates.at(-1) ? dayLabel(dates.at(-1)!) : ""}</span>
            <Button variant="secondary" size="sm" aria-label="Next week" disabled={week === 1} onClick={() => { setWeek(1); setFocus(null); }}>
              <ChevronRight aria-hidden className="h-3.5 w-3.5" />
            </Button>
          </span>
          {focus ? <Button variant="secondary" size="sm" onClick={() => setFocus(null)}>Clear sort</Button> : null}
        </div>
        <ul aria-label="Legend" className="flex flex-wrap gap-3.5 text-xs text-ink-muted">
          {LEGEND.map((key) => (
            <li key={key} className="flex items-center gap-1.5"><span className={cn("inline-block h-3 w-4 rounded-sm", `slot-${key}`)} />{LABEL[key]}</li>
          ))}
        </ul>
      </div>

      <div aria-live="polite" className="flex min-h-14 flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-2.5">
        {detail ? (
          <>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold">{detail.row.rep.name}</span>
              <span>{dayLabel(detail.cell.date)}</span>
              <span className="font-medium tabular-nums">{slotLabel(detail.cell.hour)}</span>
              <Badge variant={VARIANT[detail.cell.state]}>{LABEL[detail.cell.state]}</Badge>
              <span className="text-xs text-ink-muted">
                {detail.cell.state === "checking" ? `The last good check is older than ${MAX_AGE_MS / 1000} s, so the status is hidden` : `The diary confirmed this ${detail.row.age ?? 0} s ago`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={recheck}><RefreshCw aria-hidden className="h-3.5 w-3.5" />Re-check rep</Button>
              <IconButton size="md" aria-label="Close slot details" onClick={() => setSelected(null)}><X aria-hidden className="h-4 w-4" /></IconButton>
            </div>
          </>
        ) : (
          <span className="text-sm text-ink-muted">
            {state.role === "admin"
              ? "Select a slot to see its status. For a booked slot or time off, you also see what is in it."
              : "Select a slot to see its status and when the diary last confirmed it."}
          </span>
        )}
      </div>
      {state.role === "admin" && detail && (detail.cell.state === "booked" || detail.cell.state === "timeoff")
        ? <SlotContents key={selected} rep={detail.row.rep.id} date={detail.cell.date} hour={detail.cell.hour} />
        : null}

      {teamPlaceholder(state) ?? (
        <section aria-label="Rep availability" className="min-h-[420px] flex-1 overflow-auto rounded-lg border border-border bg-surface shadow-sm">
          <div className="min-w-[1250px]">
            <div className={cn(ROW, "sticky top-0 z-20 border-b border-border bg-surface")}>
              <div className="sticky left-0 z-10 flex items-end bg-surface px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-ink-muted">
                {rows.length} {rows.length === 1 ? "rep" : "reps"}
              </div>
              {dates.map((date, d) => {
                const open = bookingHoursForDate(date);
                return (
                  <div key={date} className={cn(dayCell(date), "space-y-1.5 py-2.5")}>
                    <div className="flex items-center gap-1.5 px-1 text-sm font-medium">
                      {dayLabel(date).replace(/ \w+$/, "")}
                      {week === 0 && d === 0 ? <Badge variant="secondary">Today</Badge> : null}
                    </div>
                    <div className={DAY_COLUMN}>
                      {HOURS.map((hour) => {
                        if (!open.includes(hour)) {
                          const closed = HOURS.filter((h) => !open.includes(h));
                          if (hour !== closed[0]) return null;
                          return <span key={hour} style={{ gridColumn: `span ${closed.length}` }} className="flex min-h-9 items-center justify-center rounded-md text-3xs text-ink-muted">Closed</span>;
                        }
                        const key = `${date}:${hour}`;
                        const count = rows.filter((row) => isFree(row.cells, date, hour)).length;
                        return (
                          <button
                            key={hour}
                            type="button"
                            aria-pressed={focus === key}
                            aria-label={`Sort by ${dayLabel(date)} ${slotLabel(hour)}, ${count} free`}
                            onClick={() => setFocus(focus === key ? null : key)}
                            className={cn(
                              "flex min-h-9 flex-col items-center justify-center rounded-md text-3xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                              focus === key ? "bg-brand-subtle text-brand-dark" : "text-ink-muted hover:bg-ink/8 hover:text-ink",
                            )}
                          >
                            <span className="font-medium tabular-nums">{time(hour)}</span>
                            <span className={cn("font-semibold tabular-nums", count ? "text-success" : null)}>{count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {rows.map(({ rep, cells, age }) => (
              <div key={rep.id} className={cn(ROW, "group border-b border-border last:border-b-0 hover:bg-ink/4")}>
                {/* Two short lines for each rep, so many reps fit on a screen. A long name or area list is cut; hover shows all of it. */}
                <div className="sticky left-0 z-10 flex min-w-0 flex-col justify-center bg-surface px-4 py-1 group-hover:bg-surface-hover">
                  <span className="truncate text-sm leading-snug font-medium" title={rep.name}>{rep.name}</span>
                  <span className="flex items-baseline justify-between gap-2 text-xs leading-snug text-ink-muted">
                    <span className="truncate" title={formatAreas(rep.areas)}>{formatAreas(rep.areas) || "No areas"}</span>
                    <span className="shrink-0 font-medium tabular-nums" title={age === null ? "Waiting for the diary" : `The diary was read ${age} s ago`}>
                      {cells.filter((cell) => cell.state === "free").length} free
                    </span>
                  </span>
                </div>
                {dates.map((date) => (
                  <div key={date} className={cn(dayCell(date), DAY_COLUMN, "items-center py-1")}>
                    {HOURS.map((hour) => {
                      const cell = cellAt(cells, date, hour);
                      if (!cell) {
                        const closed = HOURS.filter((h) => !cellAt(cells, date, h));
                        return hour === closed[0] ? <div key={hour} style={{ gridColumn: `span ${closed.length}` }} className="h-7 rounded-sm border border-dashed border-border" /> : null;
                      }
                      const key = `${rep.id}:${date}:${hour}`;
                      const text = `${rep.name}, ${dayLabel(date)}, ${slotLabel(hour)}, ${LABEL[cell.state]}`;
                      return (
                        <button
                          key={hour}
                          type="button"
                          title={text}
                          aria-label={text}
                          onClick={() => setSelected(key)}
                          className={cn(
                            "flex h-7 min-w-0 items-center justify-center rounded-sm text-3xs font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                            `slot-${cell.state}`,
                            focus === `${date}:${hour}` && "ring-1 ring-brand",
                            selected === key && "ring-2 ring-brand ring-offset-2 ring-offset-surface",
                          )}
                        >
                          {cell.state === "checking" ? null : <span aria-hidden>{hour}</span>}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            ))}

            {/* Totals for the reps on screen, fixed at the bottom while the grid scrolls. */}
            <div className={cn(ROW, "sticky bottom-0 z-20 border-t-2 border-border bg-surface")}>
              <div className="sticky left-0 z-10 flex flex-col justify-center gap-0.5 bg-surface px-4 py-2">
                <span className="text-sm font-semibold">Total</span>
                <span className="text-xs text-ink-muted tabular-nums">{total("free")} free · {total("booked")} booked</span>
              </div>
              {dates.map((date) => {
                const open = bookingHoursForDate(date);
                return (
                  <div key={date} className={cn(dayCell(date), "space-y-1 py-2")}>
                    <div className={DAY_COLUMN}>
                      {HOURS.map((hour) => {
                        if (!open.includes(hour)) {
                          const closed = HOURS.filter((h) => !open.includes(h));
                          return hour === closed[0] ? <span key={hour} style={{ gridColumn: `span ${closed.length}` }} /> : null;
                        }
                        const free = total("free", date, hour);
                        return (
                          <span key={hour} title={`${dayLabel(date)} ${slotLabel(hour)}: ${free} free, ${total("booked", date, hour)} booked`} className={cn("flex h-8 items-center justify-center rounded-sm bg-bg text-xs font-semibold tabular-nums", free ? "text-success" : "text-ink-muted")}>
                            {free}
                          </span>
                        );
                      })}
                    </div>
                    <p className="px-1 text-2xs text-ink-muted tabular-nums">{total("free", date)} free · {total("booked", date)} booked</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </Page>
  );
}

const clockFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** An instant -> "15:02" on the slot's own day, else "Wed 25 Nov 15:02", in the portal's timezone. */
function clock(ms: number, date: string): string {
  const [day = "", time = ""] = clockFormat.format(ms).split(", ");
  return day === date ? time : `${dayLabel(day)} ${time}`;
}

const KIND: Record<SlotItem["kind"], { label: string; variant: BadgeVariant }> = {
  booking: { label: "Booking", variant: "destructive" },
  timeoff: { label: "Time off", variant: "secondary" },
};

/** What the diary has in one slot, for admins: each booking and time off, with its title and note. Read when the slot is selected. */
function SlotContents({ rep, date, hour }: { rep: string; date: string; hour: number }) {
  const slot = useQuery({
    queryKey: ["slot", rep, date, hour],
    queryFn: () => api<SlotDetail>(`/admin/slot?rep=${encodeURIComponent(rep)}&date=${date}&hour=${hour}`),
    staleTime: 30_000,
    retry: false,
  });
  return (
    <section aria-label="What is in this slot" aria-busy={slot.isPending} className="space-y-2 rounded-lg border border-border bg-surface px-4 py-3">
      <SectionLabel>In this slot · admins only</SectionLabel>
      {slot.isPending ? (
        <div className="space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>
      ) : slot.isError ? (
        <Alert tone="error" size="xs">{errorMessage(slot.error)}</Alert>
      ) : !slot.data.items.length ? (
        <p className="text-sm text-ink-muted">The diary has nothing in this slot now. The grid updates in 20 seconds or less.</p>
      ) : (
        <ul className="divide-y divide-border">
          {slot.data.items.map((item, i) => (
            <li key={i} className="space-y-0.5 py-2 text-sm first:pt-0 last:pb-0">
              <p className="flex flex-wrap items-center gap-2">
                <Badge variant={KIND[item.kind].variant}>{KIND[item.kind].label}</Badge>
                <span className="tabular-nums text-ink-muted">{clock(item.startMs, date)} - {clock(item.endMs, date)}</span>
              </p>
              {item.title ? <p className="font-medium">{item.title}</p> : null}
              {item.note ? <p className="text-ink-muted">{item.note}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
