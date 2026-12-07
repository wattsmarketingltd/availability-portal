import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { Session } from "../../shared/api";
import { navigate } from "wouter/use-browser-location";
import { api, errorMessage } from "../api";
import { Alert, Button, FieldShell, Input } from "../ui";

const MIN_PASSWORD = 10;

function useSignedIn() {
  const queryClient = useQueryClient();
  return (session: Session) => {
    queryClient.setQueryData(["session"], session);
    navigate("/", { replace: true });
  };
}

export function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const signedIn = useSignedIn();
  const submit = useMutation({
    mutationFn: () => api<Session>("/auth/login", { method: "POST", body: { email, password } }),
    onSuccess: signedIn,
  });

  return (
    <form
      aria-label="Sign in"
      onSubmit={(event: FormEvent) => { event.preventDefault(); submit.mutate(); }}
      className="w-full space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm"
    >
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-sm text-ink-muted">Use the email address you were given access with.</p>
      </div>
      <FieldShell label="Email" htmlFor="email">
        <Input id="email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
      </FieldShell>
      <FieldShell label="Password" htmlFor="password">
        <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
      </FieldShell>
      {submit.isError ? <Alert tone="error">{errorMessage(submit.error)}</Alert> : null}
      <Button type="submit" className="w-full" loading={submit.isPending}>Sign in</Button>
      <p className="text-xs text-ink-muted">Forgot your password? Ask an administrator for a new sign-in link.</p>
    </form>
  );
}

export function SetPassword() {
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const signedIn = useSignedIn();
  const link = useQuery({ queryKey: ["link", token], queryFn: () => api<{ email: string }>(`/auth/link?token=${encodeURIComponent(token)}`) });
  const submit = useMutation({
    mutationFn: () => api<Session>("/auth/set-password", { method: "POST", body: { token, password } }),
    onSuccess: signedIn,
  });

  if (link.isError) {
    return (
      <div className="w-full space-y-3 rounded-lg border border-border bg-surface p-6 shadow-sm">
        <h1 className="text-lg font-semibold">This link does not work</h1>
        <Alert tone="error">{errorMessage(link.error)}</Alert>
        <a href="/sign-in" className="text-sm text-brand hover:underline">Go to sign in</a>
      </div>
    );
  }

  const short = password.length > 0 && password.length < MIN_PASSWORD;
  return (
    <form
      aria-label="Set your password"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (password !== repeat) return setMismatch(true);
        submit.mutate();
      }}
      className="w-full space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm"
    >
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Set your password</h1>
        <p className="text-sm text-ink-muted">{link.data ? `For ${link.data.email}.` : "Checking your link…"} The link works once.</p>
      </div>
      <input type="email" autoComplete="username" value={link.data?.email ?? ""} readOnly hidden />
      <FieldShell label="New password" htmlFor="new-password" hint={`At least ${MIN_PASSWORD} characters. A short sentence is easy to remember.`} error={short ? `Use at least ${MIN_PASSWORD} characters.` : undefined}>
        <Input id="new-password" type="password" autoComplete="new-password" required value={password} onChange={(event) => { setPassword(event.target.value); setMismatch(false); }} />
      </FieldShell>
      <FieldShell label="Type it again" htmlFor="repeat-password" error={mismatch ? "The two passwords are not the same." : undefined}>
        <Input id="repeat-password" type="password" autoComplete="new-password" required value={repeat} onChange={(event) => { setRepeat(event.target.value); setMismatch(false); }} />
      </FieldShell>
      {submit.isError ? <Alert tone="error">{errorMessage(submit.error)}</Alert> : null}
      <Button type="submit" className="w-full" disabled={!link.data || short} loading={submit.isPending}>Set password and sign in</Button>
    </form>
  );
}
