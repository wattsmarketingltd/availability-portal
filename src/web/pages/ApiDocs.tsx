import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Download, Eye, EyeOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { bookingHoursForDate } from "../../shared/time";
import { api, errorMessage } from "../api";
import { AGENT_STEPS, apiMarkdown, curl, ENDPOINTS, ERRORS, PURPOSE, RULES, SLOT_FIELDS, STATUSES, type Field } from "../api-reference";
import { useLive } from "../live";
import { Alert, Badge, Button, Card, Page, PageHeader, Skeleton } from "../ui";

const ROTATE = "KEY=$(openssl rand -hex 32) && printf %s \"$KEY\" | npx wrangler secret put PORTAL_API_KEY && printf %s \"$KEY\" | pbcopy && unset KEY";
const EXPORT_FILE = "availability-api.md";

/** Admin page: the read API's reference, the key, and a Markdown copy of the reference for an agent. */
export function ApiDocs() {
  const key = useQuery({ queryKey: ["api-key"], queryFn: () => api<{ key: string | null }>("/admin/api-key"), staleTime: Infinity, gcTime: 0 });
  const [shown, setShown] = useState(false);
  const { state } = useLive();
  // The first day after today that has slots (Sunday has none), so the examples work as they are.
  const date = state.dates.slice(1).find((day) => bookingHoursForDate(day).length) ?? "2026-12-02";
  const origin = location.origin;
  const realKey = key.data?.key ?? null;
  const masked = realKey ? `${realKey.slice(0, 4)}${"•".repeat(24)}` : "";
  const markdown = apiMarkdown(origin, date);

  const download = () => {
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: EXPORT_FILE });
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Page>
      <PageHeader crumbs={["Admin", "API"]} title="API" description={`${PURPOSE} Only admins can see this page, because it shows the key.`} />

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">Key</h2>
        {key.isPending ? <Skeleton className="h-10 w-full" /> : key.isError ? <Alert tone="error">{errorMessage(key.error)}</Alert> : realKey ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <code className="w-full min-w-0 truncate rounded-md border border-border bg-bg px-3 py-2 font-mono text-sm sm:w-auto sm:flex-1">{shown ? realKey : masked}</code>
              <Button variant="secondary" onClick={() => setShown(!shown)}>
                {shown ? <EyeOff aria-hidden className="h-4 w-4" /> : <Eye aria-hidden className="h-4 w-4" />}{shown ? "Hide key" : "Show key"}
              </Button>
              <CopyButton text={realKey} label="Copy key" />
            </div>
            <p className="text-xs text-ink-muted">Anyone with the key can read rep availability. Give it only to the system or agent that calls the API.</p>
          </>
        ) : (
          <Alert tone="warning">No key is set, so the API answers 503. Set one from the portal folder: <code className="font-mono">{ROTATE}</code></Alert>
        )}
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">For an agent</h2>
        <p className="text-sm text-ink-muted">
          One Markdown file with all of this page: how to use the API, the rules, both requests with examples, the statuses and the errors. Give it to an AI agent or a developer.
          The file does not contain the key: give the key separately, for example as the <Inline text="`PORTAL_API_KEY`" /> environment variable.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={download}><Download aria-hidden className="h-4 w-4" />Download {EXPORT_FILE}</Button>
          <CopyButton text={markdown} label="Copy as Markdown" />
        </div>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">Rules for every request</h2>
        <p className="text-sm">Base URL: <code className="font-mono text-xs">{origin}/api/v1</code></p>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-muted">
          {RULES.map((rule) => <li key={rule}><Inline text={rule} /></li>)}
        </ul>
      </Card>

      {ENDPOINTS.map((endpoint) => (
        <Card key={endpoint.id} className="space-y-4">
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold">{endpoint.title}</h2>
            <p className="flex flex-wrap items-center gap-2 font-mono text-sm"><Badge variant="success">GET</Badge>/api/v1{endpoint.path}</p>
            <p className="text-sm text-ink-muted">{endpoint.purpose}</p>
          </div>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[120px_1fr]">
            {endpoint.params.map((param) => (
              <Term key={param.name} name={param.name}>{param.required ? "Required. " : ""}<Inline text={param.description} /></Term>
            ))}
          </dl>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Example request</h3>
              {realKey ? <CopyButton text={curl(origin, endpoint, date, realKey)} label="Copy with the key" /> : null}
            </div>
            <Code>{curl(origin, endpoint, date, realKey ? (shown ? realKey : masked) : "<key>")}</Code>
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Example answer</h3>
            <p className="text-sm text-ink-muted">Returns <Inline text={endpoint.returns} /></p>
            {endpoint.fields.length ? <Fields fields={endpoint.fields} /> : null}
            <Code>{JSON.stringify(endpoint.example(date), null, 2)}</Code>
          </div>
        </Card>
      ))}

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">The slot object</h2>
        <Fields fields={SLOT_FIELDS} />
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">Statuses in <code className="font-mono">unavailable</code></h2>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[120px_1fr]">
          {STATUSES.map(([status, meaning]) => <Term key={status} name={status}>{meaning}</Term>)}
        </dl>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">Errors</h2>
        <p className="text-sm text-ink-muted">An error answer is <Inline text={'`{ "error": "<message>" }`'} /> with one of these HTTP statuses.</p>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[120px_1fr]">
          {ERRORS.map(([status, meaning]) => <Term key={status} name={status}><Inline text={meaning} /></Term>)}
        </dl>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">How a system or an agent should use it</h2>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-muted">
          {AGENT_STEPS.map((step) => <li key={step}><Inline text={step} /></li>)}
        </ol>
      </Card>

      <Card className="space-y-2">
        <h2 className="text-lg font-semibold">Change the key</h2>
        <p className="text-sm text-ink-muted">Run this from the portal folder. It makes a new key, puts it on the Worker and copies it, so it is never printed. The old key stops working at once, so update the calling system straight after.</p>
        <Code>{ROTATE}</Code>
      </Card>
    </Page>
  );
}

/** Text with `backticks` shown as code. */
function Inline({ text }: { text: string }) {
  return <>{text.split("`").map((part, i) => (i % 2 ? <code key={i} className="font-mono text-xs text-ink">{part}</code> : part))}</>;
}

function Fields({ fields }: { fields: Field[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[120px_1fr]">
      {fields.map((field) => (
        <Term key={field.name} name={field.name}><span className="text-xs">{field.type}.</span> <Inline text={field.description} /></Term>
      ))}
    </dl>
  );
}

function Code({ children }: { children: ReactNode }) {
  return <pre className="overflow-x-auto rounded-md border border-border bg-bg p-3 font-mono text-xs leading-relaxed">{children}</pre>;
}

function Term({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="font-mono text-xs font-medium sm:pt-0.5">{name}</dt>
      <dd className="text-ink-muted [&_code]:font-mono [&_code]:text-ink">{children}</dd>
    </>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}>
      {copied ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}{copied ? "Copied" : label}
    </Button>
  );
}
