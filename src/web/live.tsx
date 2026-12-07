import { createContext, useCallback, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import {
  isFresh,
  type Match,
  type RepCells,
  type RepInfo,
  type Role,
  type ServerMessage,
  type SourceStatus,
  type SlotState,
} from "../shared/protocol";
import { TIMEZONE } from "../shared/config";
import { bookingHoursForDate, zonedTimeToUtc } from "../shared/time";

export { TIMEZONE };
/** A tab hidden this long lets go of its connection, so the hub can stop reading the diary. */
const HIDDEN_DISCONNECT_MS = 2 * 60_000;

export interface LiveState {
  connection: "connecting" | "open" | "closed";
  role: Role | null;
  dates: string[];
  reps: Record<string, RepInfo>;
  weekIds: string[];
  cells: Record<string, RepCells>;
  match: Match | null;
  source: SourceStatus;
  /** True once the hub has the team from the diary. Until then an empty team means "loading", not "none". */
  rosterReady: boolean;
  /** serverNow - Date.now(), so freshness is judged on the server's clock. */
  offset: number;
}

const initial: LiveState = {
  connection: "connecting",
  role: null,
  dates: [],
  reps: {},
  weekIds: [],
  cells: {},
  match: null,
  source: { limitedUntil: null, problem: null },
  rosterReady: false,
  offset: 0,
};

type Action = ServerMessage | { t: "connection"; value: LiveState["connection"] };

const byId = (reps: RepInfo[]) => Object.fromEntries(reps.map((rep) => [rep.id, rep]));

function reducer(state: LiveState, action: Action): LiveState {
  if (action.t === "connection") return { ...state, connection: action.value };
  const offset = action.now - Date.now();
  switch (action.t) {
    case "hello":
      return { ...state, offset, role: action.role, dates: action.dates, reps: { ...state.reps, ...byId(action.reps) }, weekIds: action.reps.map((rep) => rep.id), cells: { ...state.cells, ...action.cells }, source: action.source, rosterReady: action.rosterReady };
    case "week":
      return { ...state, offset, rosterReady: true, dates: action.dates, reps: { ...state.reps, ...byId(action.reps) }, weekIds: action.reps.map((rep) => rep.id), cells: { ...state.cells, ...action.cells } };
    case "match":
      return { ...state, offset, match: action.match, reps: { ...state.reps, ...byId(action.reps) }, cells: { ...state.cells, ...action.cells } };
    case "status":
      return { ...state, offset, source: action.source };
  }
}

interface LiveApi {
  state: LiveState;
  setPostcode: (value: string) => void;
  /** Asks the hub to read the whole team from the diary now. */
  recheck: () => void;
}

const LiveContext = createContext<LiveApi | null>(null);

/** One WebSocket per tab to the AvailabilityHub; reconnects by itself. */
export function LiveProvider({ children, onAccessChanged }: { children: ReactNode; onAccessChanged: () => void }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const socket = useRef<WebSocket | null>(null);
  const postcode = useRef<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      if (stopped || socket.current || document.visibilityState === "hidden") return;
      dispatch({ t: "connection", value: "connecting" });
      // The session cookie goes with the handshake; the Worker also checks the Origin.
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`);
      socket.current = ws;
      ws.onopen = () => {
        attempt = 0;
        dispatch({ t: "connection", value: "open" });
        if (postcode.current !== null) ws.send(JSON.stringify({ t: "postcode", value: postcode.current }));
      };
      ws.onmessage = (event) => {
        try {
          dispatch(JSON.parse(String(event.data)) as ServerMessage);
        } catch {
          // Ignore a malformed frame; the next update replaces it.
        }
      };
      ws.onclose = (event) => {
        if (socket.current === ws) socket.current = null;
        dispatch({ t: "connection", value: "closed" });
        // Access changed (4001) or the handshake failed: check the session, which may show sign-in.
        if (event.code !== 1000) onAccessChanged();
        scheduleRetry();
      };
    };

    const scheduleRetry = () => {
      if (stopped || document.visibilityState === "hidden") return;
      clearTimeout(retry);
      retry = setTimeout(connect, Math.min(15_000, 1_000 * 2 ** attempt++));
    };

    const onVisibility = () => {
      clearTimeout(hiddenTimer);
      if (document.visibilityState === "hidden") {
        hiddenTimer = setTimeout(() => socket.current?.close(1000, "Hidden"), HIDDEN_DISCONNECT_MS);
      } else {
        attempt = 0;
        connect();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(hiddenTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      socket.current?.close(1000, "Signed out");
      socket.current = null;
    };
  }, [onAccessChanged]);

  const setPostcode = useCallback((value: string) => {
    postcode.current = value;
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ t: "postcode", value }));
  }, []);

  const recheck = useCallback(() => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ t: "recheck" }));
  }, []);

  return <LiveContext.Provider value={{ state, setPostcode, recheck }}>{children}</LiveContext.Provider>;
}

export function useLive(): LiveApi {
  const value = useContext(LiveContext);
  if (!value) throw new Error("useLive needs a LiveProvider");
  return value;
}

/** The server's clock, ticking once a second. */
export function useServerNow(offset: number): number {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    const timer = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(timer);
  }, [offset]);
  return now;
}

export type CellState = SlotState | "checking";

export interface Cell {
  date: string;
  hour: number;
  start: number;
  state: CellState;
}

/**
 * The freshness rule, applied in one place: a rep whose data is older than
 * MAX_AGE_MS shows "checking", never its old states.
 */
export function repCells(cells: RepCells | undefined, dates: string[], now: number): Cell[] {
  const fresh = cells ? isFresh(cells.verifiedAt, now) : false;
  return dates.flatMap((date) => bookingHoursForDate(date).map((hour, i): Cell => {
    const start = zonedTimeToUtc(date, hour, TIMEZONE);
    if (start < now) return { date, hour, start, state: "past" };
    const state = fresh ? cells?.days[date]?.[i] ?? "off" : "checking";
    return { date, hour, start, state };
  }));
}

export function ageSeconds(cells: RepCells | undefined, now: number): number | null {
  return cells?.verifiedAt ? Math.max(0, Math.round((now - cells.verifiedAt) / 1000)) : null;
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
export function dayLabel(date: string): string {
  return dayFormat.format(new Date(`${date}T12:00:00Z`));
}
