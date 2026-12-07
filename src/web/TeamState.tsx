import { COMPANY } from "../shared/config";
import type { ReactNode } from "react";
import type { LiveState } from "./live";
import { EmptyState, Skeleton } from "./ui";

/**
 * What Team week and the map show instead of the team: a placeholder while the hub loads it from
 * the diary, or why there is no one to show. Null when there are reps to draw.
 */
export function teamPlaceholder(state: LiveState): ReactNode | null {
  if (state.weekIds.length > 0) return null;
  if (!state.rosterReady) {
    // The page banner gives the reason; the hub tries again every 30 s.
    if (state.source.problem) return <EmptyState title="The team could not be loaded" description="The message at the top of the page says why. The portal tries again every 30 seconds." />;
    return <div role="status" aria-label="Loading the team" className="flex min-h-[420px] flex-1"><Skeleton className="h-auto w-full flex-1" /></div>;
  }
  return state.role === "admin"
    ? <EmptyState title="No reps are switched on" description="Switch reps on and type their postcode areas on the Sales reps screen." />
    : <EmptyState title="No reps are available yet" description={`An administrator has not switched any reps on. Ask your contact at ${COMPANY}.`} />;
}
