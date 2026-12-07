import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { AdminUser, SetupLink } from "../../shared/api";
import type { Role } from "../../shared/protocol";
import { api, errorMessage } from "../api";
import { Alert, Badge, Button, Card, cn, FieldShell, Input, Page, PageHeader, Skeleton } from "../ui";
import { Select } from "../select";

type Note = { tone: "success" | "error"; text: string };

export function Access() {
  const queryClient = useQueryClient();
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<AdminUser[]>("/admin/users") });
  const [note, setNote] = useState<Note | null>(null);
  const [link, setLink] = useState<SetupLink | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["users"] });
  const showLink = (next: SetupLink) => { setNote(null); setLink(next); refresh(); };
  const showNote = (next: Note) => { setLink(null); setNote(next); refresh(); };

  return (
    <Page>
      <PageHeader crumbs={["Admin", "Access"]} title="Access" description="Who can sign in to the portal. When you remove someone, their open sessions end at once." />
      <AddPerson onLink={showLink} />
      {link ? <LinkCard link={link} onClose={() => setLink(null)} /> : null}
      {note ? <Alert tone={note.tone}>{note.text}</Alert> : null}
      {users.isError ? <Alert tone="error">{errorMessage(users.error)}</Alert> : null}

      <section aria-label="People with access" className="overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
        <div role="table" aria-label="People with access" className="min-w-[860px]">
          <div role="row" className="grid grid-cols-[minmax(240px,2fr)_200px_minmax(160px,1fr)_260px] gap-4 border-b border-border px-5 py-2.5 text-xs font-medium uppercase tracking-wide text-ink-muted">
            <span role="columnheader">Person</span><span role="columnheader">Role</span><span role="columnheader">Status</span><span role="columnheader" className="text-right">Actions</span>
          </div>
          {users.isPending
            ? [0, 1, 2].map((i) => <div key={i} className="border-b border-border px-5 py-3"><Skeleton className="h-8 w-full" /></div>)
            : (users.data ?? []).map((user) => <UserRow key={user.email} user={user} onLink={showLink} onNote={showNote} />)}
        </div>
      </section>
    </Page>
  );
}

function LinkCard({ link, onClose }: { link: SetupLink; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const days = Math.round((link.expiresAt - Date.now()) / 86_400_000);
  return (
    <Card className="space-y-3 border-brand">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Sign-in link for {link.email}</h2>
        <p className="text-sm text-ink-muted">
          Send this link to the person yourself, for example by email or chat. They use it to set their password. It works once and expires in {days} days.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input readOnly value={link.url} aria-label="Sign-in link" className="min-w-0 flex-1 font-mono" onFocus={(event) => event.target.select()} />
        <Button onClick={() => void navigator.clipboard.writeText(link.url).then(() => setCopied(true))}>
          {copied ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}{copied ? "Copied" : "Copy link"}
        </Button>
        <Button variant="secondary" onClick={onClose}>Done</Button>
      </div>
      <p className="text-xs text-ink-muted">Anyone with this link can set the password, so send it only to this person.</p>
    </Card>
  );
}

function AddPerson({ onLink }: { onLink: (link: SetupLink) => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("provider");
  const [error, setError] = useState<string | undefined>();
  const add = useMutation({
    mutationFn: () => api<SetupLink>("/admin/users", { method: "POST", body: { email, role } }),
    onSuccess: (link) => { setEmail(""); setRole("provider"); onLink(link); },
    onError: (failure) => setError(errorMessage(failure)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter a full email address, for example name@example.com.");
    add.mutate();
  };

  const roleOption = (value: Role, title: string, text: string) => (
    <label className={cn(
      "flex flex-[1_1_220px] cursor-pointer items-start gap-2.5 rounded-md border p-3 focus-within:ring-2 focus-within:ring-brand",
      role === value ? "border-brand bg-brand-subtle ring-1 ring-brand ring-inset" : "border-border bg-surface hover:border-ink-faint",
    )}>
      <input type="radio" name="role" value={value} checked={role === value} onChange={() => setRole(value)} className="mt-0.5 h-4 w-4 accent-brand" />
      <span className="space-y-0.5"><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-ink-muted">{text}</span></span>
    </label>
  );

  return (
    <form onSubmit={submit} aria-label="Add a person">
      <Card className="space-y-4">
        <h2 className="text-lg font-semibold">Add a person</h2>
        <div className="flex flex-wrap items-start gap-4">
          <FieldShell label="Email address" htmlFor="new-email" error={error} className="flex-[1_1_280px]">
            <Input id="new-email" type="email" value={email} onChange={(event) => { setEmail(event.target.value); setError(undefined); }} placeholder="name@example.com" />
          </FieldShell>
          <fieldset className="flex-[2_1_460px] space-y-1.5">
            <legend className="mb-1.5 text-sm font-medium">Role</legend>
            <div className="flex flex-wrap gap-2">
              {roleOption("provider", "Availability only", "Checks postcodes, the team week and the map")}
              {roleOption("admin", "Administrator", "Also manages sales reps and access")}
            </div>
          </fieldset>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <p className="text-xs text-ink-muted">You get a one-time sign-in link to send to the person.</p>
          <Button type="submit" loading={add.isPending}>Add and get link</Button>
        </div>
      </Card>
    </form>
  );
}

function UserRow({ user, onLink, onNote }: { user: AdminUser; onLink: (link: SetupLink) => void; onNote: (note: Note) => void }) {
  const [armed, setArmed] = useState(false);
  const path = `/admin/users/${encodeURIComponent(user.email)}`;

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  const setRole = useMutation({
    mutationFn: (role: Role) => api(path, { method: "PATCH", body: { role } }),
    onSuccess: (_result, role) => onNote({ tone: "success", text: `${user.email} is now ${role === "admin" ? "an administrator" : "availability only"}.` }),
    onError: (error) => onNote({ tone: "error", text: errorMessage(error) }),
  });
  const remove = useMutation({
    mutationFn: () => api(path, { method: "DELETE" }),
    onSuccess: () => onNote({ tone: "success", text: `${user.email} was removed. Their sessions have ended.` }),
    onError: (error) => onNote({ tone: "error", text: errorMessage(error) }),
  });
  const newLink = useMutation({
    mutationFn: () => api<SetupLink>(`${path}/link`, { method: "POST" }),
    onSuccess: onLink,
    onError: (error) => onNote({ tone: "error", text: errorMessage(error) }),
  });

  const status = user.hasPassword
    ? { label: "Active", variant: "success" as const, sub: user.isSelf ? "Signed in now" : "Can sign in" }
    : { label: "Waiting", variant: "warning" as const, sub: user.linkPending ? "Has not used their link yet" : "Link expired: make a new one" };

  return (
    <div role="row" className="grid grid-cols-[minmax(240px,2fr)_200px_minmax(160px,1fr)_260px] items-center gap-4 border-b border-border px-5 py-3 last:border-b-0 hover:bg-ink/4">
      <span role="cell" className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="break-all text-sm font-medium">{user.email}</span>
        {user.isSelf ? <Badge variant="outline">You</Badge> : null}
      </span>
      <span role="cell">
        <Select selectSize="sm" value={user.role} disabled={user.isSelf || setRole.isPending} aria-label={`Role for ${user.email}`} onChange={(event) => setRole.mutate(event.target.value as Role)}>
          <option value="provider">Availability only</option>
          <option value="admin">Administrator</option>
        </Select>
      </span>
      <span role="cell" className="flex flex-col items-start gap-0.5">
        <Badge variant={status.variant}>{status.label}</Badge>
        <span className="text-xs text-ink-muted">{status.sub}</span>
      </span>
      <span role="cell" className="flex justify-end gap-2">
        {!user.isSelf ? (
          <Button variant="secondary" size="sm" loading={newLink.isPending} onClick={() => newLink.mutate()}>
            {user.hasPassword ? "Password reset link" : "New link"}
          </Button>
        ) : null}
        <Button
          variant={armed ? "danger" : "secondary"}
          size="sm"
          disabled={user.isSelf}
          loading={remove.isPending}
          aria-label={`${armed ? "Confirm removing" : "Remove"} ${user.email}`}
          onClick={() => (armed ? remove.mutate() : setArmed(true))}
        >
          {armed ? "Confirm remove" : "Remove"}
        </Button>
      </span>
    </div>
  );
}
