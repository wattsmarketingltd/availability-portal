import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, RefreshCw, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { AdminRep, AdminReps } from "../../shared/api";
import { areaOf, areasLike, formatAreas, groupAreas, mergeAreas, parseAreas, type AreaProblem } from "../../shared/areas";
import { api, errorMessage } from "../api";
import { Alert, Badge, Button, Card, cn, Page, PageHeader, Skeleton, Switch, type BadgeVariant } from "../ui";

type Patch = { active?: boolean; areas?: string[] };

const COLUMNS = "grid grid-cols-[minmax(190px,1fr)_80px_minmax(340px,3fr)_minmax(140px,0.7fr)] gap-4";

/** Only a shown rep that no postcode reaches is a warning; staff who are not reps stay neutral. */
function status(rep: AdminRep): { label: string; variant: BadgeVariant } {
  if (!rep.onSchedule) return { label: "Not in the diary", variant: "secondary" };
  if (!rep.active) return { label: "Hidden", variant: "secondary" };
  if (!rep.areas.length) return { label: "Shown, no areas", variant: "warning" };
  return { label: "Live", variant: "success" };
}

export function SalesReps() {
  const queryClient = useQueryClient();
  const roster = useQuery({ queryKey: ["reps"], queryFn: () => api<AdminReps>("/admin/reps") });
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const save = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Patch; text: string; undo?: Patch }) =>
      api(`/admin/reps/${encodeURIComponent(id)}`, { method: "PATCH", body: patch }),
    // Optimistic: the control moves at once; a failure puts it back and says why.
    onMutate: ({ id, patch }) => {
      setFailure(null);
      const previous = queryClient.getQueryData<AdminReps>(["reps"]);
      queryClient.setQueryData<AdminReps>(["reps"], (data) => data && { ...data, reps: data.reps.map((rep) => (rep.id === id ? { ...rep, ...patch } : rep)) });
      return { previous };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(["reps"], context.previous);
      setFailure(errorMessage(error));
    },
    onSuccess: (_result, vars) => {
      const undo = vars.undo;
      setToast({ text: vars.text, undo: undo && (() => save.mutate({ id: vars.id, patch: undo, text: "Change undone" })) });
    },
  });

  const change = (rep: AdminRep, patch: Patch, text: string) => {
    const undo: Patch = {};
    if (patch.active !== undefined) undo.active = rep.active;
    if (patch.areas !== undefined) undo.areas = rep.areas;
    save.mutate({ id: rep.id, patch, text, undo });
  };

  const reps = roster.data?.reps ?? [];
  const live = reps.filter((rep) => rep.active && rep.onSchedule);
  const covered = new Set(live.flatMap((rep) => rep.areas.map(areaOf)));
  const unroutable = live.filter((rep) => !rep.areas.length).map((rep) => rep.name);
  const uncovered = [...new Set(reps.flatMap((rep) => rep.areas.map(areaOf)))].sort().filter((area) => !covered.has(area));

  return (
    <Page>
      <PageHeader
        crumbs={["Admin", "Sales reps"]}
        title="Sales reps"
        description="The list is the staff in the diary system. Switch on the sales reps and add the postcodes each one covers: a whole area (G) or districts (BS1-12, EX3/4/5). Each change saves at once. Nothing here changes the diary system."
        actions={
          <>
            {roster.data ? <span className="text-xs text-ink-muted">Synced from the diary at {new Date(roster.data.syncedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span> : null}
            <Button variant="secondary" loading={roster.isFetching} onClick={() => void roster.refetch()}>
              <RefreshCw aria-hidden className="h-4 w-4" />Sync now
            </Button>
          </>
        }
      />

      {roster.isError ? <Alert tone="error">{errorMessage(roster.error)}</Alert> : null}
      {failure ? <Alert tone="error">{failure}</Alert> : null}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-4">
        <Card className="space-y-1 py-4"><p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Shown in availability</p><p className="text-2xl font-semibold tabular-nums">{roster.data ? `${live.length} ${live.length === 1 ? "rep" : "reps"}` : "-"}</p></Card>
        <Card className="space-y-1 py-4"><p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Staff in the diary</p><p className="text-2xl font-semibold tabular-nums">{roster.data ? reps.filter((rep) => rep.onSchedule).length : "-"}</p></Card>
        <Card className="space-y-1 py-4"><p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Areas with no rep shown</p><p className="pt-1.5 text-base font-semibold">{uncovered.join(", ") || "None"}</p></Card>
      </div>

      {unroutable.length ? (
        <Alert tone="warning">
          {unroutable.join(", ")} {unroutable.length === 1 ? "is" : "are"} shown in availability but {unroutable.length === 1 ? "has" : "have"} no postcode areas, so no postcode reaches them. Type the areas, or switch them off.
        </Alert>
      ) : null}

      <section aria-label="Sales rep roster" className="overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
        <div role="table" aria-label="Sales reps" className="min-w-[860px]">
          <div role="row" className={`${COLUMNS} border-b border-border px-5 py-2.5 text-xs font-medium uppercase tracking-wide text-ink-muted`}>
            <span role="columnheader">Staff member</span><span role="columnheader">Shown</span><span role="columnheader">Postcode areas</span><span role="columnheader">Status</span>
          </div>
          {roster.isPending
            ? [0, 1, 2, 3].map((i) => <div key={i} className="border-b border-border px-5 py-3"><Skeleton className="h-8 w-full" /></div>)
            : reps.map((rep) => <RepRow key={rep.id} rep={rep} onChange={change} />)}
        </div>
      </section>

      {toast ? (
        <div role="status" className="fixed bottom-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-4 rounded-xl border border-border bg-surface py-2.5 pr-3 pl-4 text-sm shadow-lg lg:bottom-6">
          <span className="flex items-center gap-2"><Check aria-hidden className="h-4 w-4 text-success" />{toast.text}</span>
          {toast.undo ? <Button variant="link" onClick={() => { toast.undo?.(); setToast(null); }}>Undo</Button> : null}
        </div>
      ) : null}
    </Page>
  );
}

function RepRow({ rep, onChange }: { rep: AdminRep; onChange: (rep: AdminRep, patch: Patch, text: string) => void }) {
  const badge = status(rep);
  return (
    <div role="row" className={`${COLUMNS} items-start border-b border-border px-5 py-3 last:border-b-0 hover:bg-ink/4`}>
      <span role="cell" className="min-w-0 truncate pt-1.5 text-sm font-medium" title={rep.name}>{rep.name}</span>
      <span role="cell" className="pt-0.5">
        <Switch checked={rep.active} label={`Show ${rep.name} in availability`} onChange={(next) => onChange(rep, { active: next }, `${rep.name} ${next ? "shown" : "hidden"} in availability`)} />
      </span>
      <span role="cell" className="min-w-0">
        <AreasEditor rep={rep} onSave={(areas, text) => onChange(rep, { areas }, text)} />
      </span>
      <span role="cell" className="pt-1"><Badge variant={badge.variant}>{badge.label}</Badge></span>
    </div>
  );
}

/** What is wrong with one typed piece, and what to type in its place. */
function problemText({ piece, reason }: AreaProblem): string {
  const letters = piece.match(/^[A-Z]+/)?.[0] ?? "";
  const range = piece.match(/^([A-Z]*)(\d+)-(\d+)$/);
  switch (reason) {
    case "unknown-area": {
      const like = areasLike(letters);
      return `${letters} is not a UK postcode area.${like.length ? ` Areas that start with ${letters[0]}: ${like.join(", ")}.` : ""}`;
    }
    case "range":
      return `${piece}: put the lower number first${range ? `, as ${range[1]}${range[3]}-${range[2]}` : ""}.`;
    case "no-area":
      return `${piece} has no area before it. Type the letters first, for example EX${piece}.`;
    case "district-letter":
      return `${piece}: use the district number without the last letter, as ${piece.slice(0, -1)}.`;
    default:
      return `${piece} is not a postcode area or district. Examples: G, BS4, BS1-12.`;
  }
}

/** Upper case, and only the characters a cover can have. */
const clean = (text: string) => text.toUpperCase().replace(/[^A-Z0-9 ,;/-]+/g, " ").replace(/ {2,}/g, " ");

/**
 * The cover of one rep as chips, one for each area, with a field to add more. Only real areas and
 * districts become chips, so what is saved is always correct. Each change saves at once.
 * Keys: Enter adds; Backspace in the empty field puts the last chip back into the field;
 * the left arrow goes to the chips, where Enter changes one and Delete removes it; Escape cancels.
 */
function AreasEditor({ rep, onSave }: { rep: AdminRep; onSave: (areas: string[], text: string) => void }) {
  const [draft, setDraft] = useState("");
  /** The area whose chip is in the field for a change. */
  const [editing, setEditing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Said after an Enter that changed nothing, so the field does not empty without a reason. */
  const [note, setNote] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const hintId = useId();

  const groups = groupAreas(rep.areas);
  const chips = groups.filter((group) => group.code !== editing);
  const editingLabel = groups.find((group) => group.code === editing)?.label;
  const typing = draft.trim() !== "";
  const read = parseAreas(draft);

  const reset = () => { setDraft(""); setEditing(null); setProblem(null); setNote(null); };

  /** Saves the text when every piece is a real area or district. False when a piece is wrong. */
  const commit = (text = draft): boolean => {
    const result = parseAreas(text);
    if (result.problems.length) {
      setDraft(text);
      setProblem(problemText(result.problems[0]!) + (result.problems.length > 1 ? ` ${result.problems.length - 1} more to correct.` : ""));
      return false;
    }
    const kept = editing ? rep.areas.filter((token) => areaOf(token) !== editing) : rep.areas;
    const next = mergeAreas(kept, result.areas);
    const text2 = result.areas.length ? `${formatAreas(result.areas)} saved for ${rep.name}` : `${editingLabel} removed from ${rep.name}`;
    reset();
    if (next.join() !== rep.areas.join()) onSave(next, text2);
    else if (result.areas.length) setNote(`${formatAreas(result.areas)} is already in the cover of ${rep.name}.`);
    return true;
  };

  const change = (code: string, label: string) => {
    // Text that is already in the field is saved first, so it is not lost.
    if (typing && !commit()) return;
    setEditing(code);
    setDraft(label);
    setProblem(null);
    field.current?.focus();
  };

  const remove = (code: string, label: string) => {
    onSave(rep.areas.filter((token) => areaOf(token) !== code), `${label} removed from ${rep.name}`);
    field.current?.focus();
  };

  const chipButtons = () => [...(box.current?.querySelectorAll<HTMLButtonElement>("[data-chip]") ?? [])];

  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const atStart = event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === 0;
    if (event.key === "Enter") {
      event.preventDefault();
      if (typing || editing) commit();
    } else if (event.key === "Escape") {
      reset();
    } else if (event.key === "Backspace" && draft === "" && !editing && chips.length) {
      event.preventDefault();
      const last = chips[chips.length - 1]!;
      change(last.code, last.label);
    } else if (event.key === "ArrowLeft" && atStart && chips.length) {
      event.preventDefault();
      chipButtons().at(-1)?.focus();
    }
  };

  const onChipKey = (event: KeyboardEvent<HTMLButtonElement>, code: string, label: string) => {
    const all = chipButtons();
    const at = all.indexOf(event.currentTarget);
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      remove(code, label);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      all[Math.max(0, at - 1)]?.focus();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (at === all.length - 1) field.current?.focus();
      else all[at + 1]?.focus();
    }
  };

  // A pasted list ("G/ AB/ BS1-12") is read at once: chips when all of it is correct, else it stays in the field with the reason.
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text");
    if (!/[\s,;/]/.test(pasted.trim())) return;
    event.preventDefault();
    commit(clean(`${draft} ${pasted}`).trim());
  };

  const hint = problem
    ? null
    : !typing
      ? editing ? `Enter removes ${editingLabel}. Esc cancels.` : note
      : read.problems.length
        ? "Type an area or districts: G, BS4, BS1-12 or EX3/4/5."
        : `Enter ${editing ? "saves" : "adds"} ${formatAreas(read.areas)}${editing ? ". Esc cancels." : ""}`;

  return (
    <div className="space-y-1">
      <div
        ref={box}
        role="group"
        aria-label={`Postcode areas for ${rep.name}`}
        onMouseDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); field.current?.focus(); } }}
        className={cn(
          "flex min-h-8 cursor-text flex-wrap items-center gap-1 rounded-md border bg-surface px-1.5 py-[3px] focus-within:ring-2",
          problem ? "border-danger focus-within:ring-danger" : "border-border focus-within:border-brand focus-within:ring-brand",
        )}
      >
        {chips.map((group) => (
          <span key={group.code} className="inline-flex h-6 items-stretch rounded-md border border-border bg-bg text-xs font-medium text-ink max-sm:h-9 max-sm:text-sm">
            <button
              type="button"
              data-chip
              tabIndex={-1}
              title={group.districts ? `${group.districts} ${group.districts === 1 ? "district" : "districts"} of ${group.code}. Select to change.` : `All of ${group.code}. Select to change.`}
              aria-label={`${group.label} for ${rep.name}. Enter changes it, Delete removes it.`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => change(group.code, group.label)}
              onKeyDown={(event) => onChipKey(event, group.code, group.label)}
              className="cursor-pointer rounded-l-md pr-1 pl-2 tabular-nums hover:bg-ink/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {group.label}
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Remove ${group.label} from ${rep.name}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => remove(group.code, group.label)}
              className="flex w-5 cursor-pointer items-center justify-center rounded-r-md text-ink-muted hover:bg-ink/8 hover:text-ink max-sm:w-9"
            >
              <X aria-hidden className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          ref={field}
          value={draft}
          onChange={(event) => { setDraft(clean(event.target.value)); setProblem(null); setNote(null); }}
          onKeyDown={onFieldKey}
          onPaste={onPaste}
          onBlur={(event) => {
            if (box.current?.contains(event.relatedTarget)) return;
            if (typing) commit();
            else if (editing) reset();
          }}
          aria-label={`Add postcode areas for ${rep.name}`}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem || hint ? hintId : undefined}
          placeholder={chips.length || editing ? "Add" : "Add areas, e.g. G, AB, BS1-12"}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="h-6 min-w-16 flex-1 bg-transparent px-1 text-xs text-ink placeholder:text-ink-muted focus:outline-none max-sm:h-9 max-sm:text-base"
        />
      </div>
      {problem
        ? <p id={hintId} role="alert" className="text-xs text-danger">{problem}</p>
        : hint ? <p id={hintId} className="text-xs text-ink-muted">{hint}</p> : null}
    </div>
  );
}
