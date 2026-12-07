import { COMPANY } from "../shared/config";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, type ReactNode } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import type { Session } from "../shared/api";
import { api, ApiFailure, useSignOut } from "./api";
import { LiveProvider } from "./live";
import { Access } from "./pages/Access";
import { ApiDocs } from "./pages/ApiDocs";
import { AvailabilityMap } from "./pages/AvailabilityMap";
import { CheckPostcode } from "./pages/CheckPostcode";
import { SalesReps } from "./pages/SalesReps";
import { SetPassword, SignIn } from "./pages/SignIn";
import { TeamWeek } from "./pages/TeamWeek";
import { Shell } from "./Shell";
import { Alert, Button, Skeleton } from "./ui";

export function App() {
  const [location] = useLocation();
  const queryClient = useQueryClient();
  const session = useQuery({ queryKey: ["session"], queryFn: () => api<Session>("/session"), staleTime: 60_000 });
  // The hub ends a socket when that person's access changes; check the session again.
  const onAccessChanged = useCallback(() => void queryClient.invalidateQueries({ queryKey: ["session"] }), [queryClient]);

  if (location.startsWith("/set-password")) return <AuthPage><SetPassword /></AuthPage>;
  if (session.isPending) return <Centered><Skeleton className="h-72 w-full max-w-md" /></Centered>;
  if (session.isError) {
    if (session.error instanceof ApiFailure && session.error.status === 401) {
      return location.startsWith("/sign-in") ? <AuthPage><SignIn /></AuthPage> : <Redirect to="/sign-in" replace />;
    }
    return <AuthPage><Unavailable message={session.error.message} onRetry={() => void session.refetch()} /></AuthPage>;
  }
  if (location.startsWith("/sign-in")) return <Redirect to="/" replace />;

  const isAdmin = session.data.role === "admin";
  const adminOnly = (page: ReactNode) => (isAdmin ? page : <Redirect to="/" />);
  return (
    <LiveProvider onAccessChanged={onAccessChanged}>
      <Shell session={session.data}>
        <Switch>
          <Route path="/"><CheckPostcode /></Route>
          <Route path="/week"><TeamWeek /></Route>
          <Route path="/map"><AvailabilityMap /></Route>
          <Route path="/reps">{adminOnly(<SalesReps />)}</Route>
          <Route path="/access">{adminOnly(<Access />)}</Route>
          {/* Not under /api: the Worker answers every /api/* path itself. */}
          <Route path="/developer">{adminOnly(<ApiDocs />)}</Route>
          <Route><Redirect to="/" /></Route>
        </Switch>
      </Shell>
    </LiveProvider>
  );
}

function Unavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  const signOut = useSignOut();
  return (
    <div className="w-full space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm">
      <h1 className="text-lg font-semibold">The portal could not check your access</h1>
      <Alert tone="warning">{message}</Alert>
      <div className="flex gap-2">
        <Button onClick={onRetry}>Try again</Button>
        <Button variant="secondary" onClick={() => void signOut()}>Sign out</Button>
      </div>
    </div>
  );
}

function AuthPage({ children }: { children: ReactNode }) {
  return (
    <Centered>
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-2">
          <img src="/mark.svg" alt="" className="h-14 w-14" />
          <div className="text-center">
            <p className="text-lg font-semibold">{COMPANY}</p>
            <p className="text-xs text-ink-muted">Availability portal</p>
          </div>
        </div>
        {children}
        <p className="text-center text-xs text-ink-muted">Access is by invitation only. Ask your contact at {COMPANY} if you need a login.</p>
      </div>
    </Centered>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <main className="flex min-h-dvh items-center justify-center bg-bg px-4 py-12">{children}</main>;
}
