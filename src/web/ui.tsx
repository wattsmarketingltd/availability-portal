// The UI primitives of the portal: buttons, inputs, cards, alerts and page layout.
import { Check, Loader2 } from "lucide-react";
import {
  cloneElement,
  isValidElement,
  useId,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type LabelHTMLAttributes,
  type ReactNode,
} from "react";

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

const SOLID_FILL_RING_OFFSET = "focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

type ButtonVariant = "primary" | "secondary" | "danger" | "link";
type ButtonSize = "xs" | "sm" | "md";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: `bg-brand text-brand-contrast hover:bg-brand-hover focus-visible:ring-brand ${SOLID_FILL_RING_OFFSET}`,
  secondary: "border border-border bg-surface text-ink hover:border-ink-faint focus-visible:ring-brand",
  danger: `bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600 dark:focus-visible:ring-red-500 ${SOLID_FILL_RING_OFFSET}`,
  link: "text-brand hover:underline focus-visible:ring-brand",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  xs: "min-h-7 px-2 py-1 text-xs",
  sm: "min-h-8 px-3 py-1.5 text-xs",
  md: "min-h-10 px-4 py-2 text-sm max-sm:min-h-11",
};

export function Button({
  children,
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean }) {
  return (
    <button
      type={type}
      {...props}
      disabled={disabled === true || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-60",
        variant === "link" ? (size === "md" ? "text-sm" : "text-xs") : BUTTON_SIZES[size],
        BUTTON_VARIANTS[variant],
        className,
      )}
    >
      {loading ? <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" /> : null}
      {children}
    </button>
  );
}

export function IconButton({
  children,
  size = "sm",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { size?: "sm" | "md"; "aria-label": string }) {
  return (
    <button
      type={type}
      {...props}
      className={cn(
        "inline-flex items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-60",
        size === "md" ? "p-2" : "p-1.5",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Input({ className = "", size = "md", autoComplete = "off", ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & { size?: "sm" | "md" }) {
  return (
    <input
      {...props}
      autoComplete={autoComplete}
      className={cn(
        "w-full rounded-md border border-border bg-surface text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand disabled:cursor-not-allowed disabled:opacity-60 max-sm:text-base",
        size === "sm" ? "h-8 px-2.5 text-xs" : "h-10 px-3 text-sm",
        className,
      )}
    />
  );
}

export function Switch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex h-7 shrink-0 items-center rounded-md px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span aria-hidden className={cn("relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors motion-reduce:transition-none", checked ? "bg-brand" : "bg-ink-faint")}>
        <span className={cn("inline-block h-4 w-4 rounded-full bg-surface shadow-sm transition-transform motion-reduce:transition-none", checked ? "translate-x-[18px]" : "translate-x-0.5")} />
      </span>
    </button>
  );
}

export function Checkbox({ className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return (
    <label className={cn("relative inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center", props.disabled && "cursor-not-allowed opacity-60", className)}>
      <input type="checkbox" className="peer sr-only" {...props} />
      <span className="absolute inset-0 rounded-[4px] border border-border bg-surface shadow-sm transition-colors peer-checked:border-brand peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface" />
      <Check className="relative z-10 h-3 w-3 text-brand-contrast opacity-0 transition-opacity peer-checked:opacity-100" strokeWidth={3} aria-hidden />
    </label>
  );
}

export type BadgeVariant = "default" | "secondary" | "outline" | "success" | "warning" | "destructive" | "info";

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  default: "border-transparent bg-brand-subtle text-brand-dark",
  secondary: "border-transparent bg-bg text-ink-muted",
  outline: "border-border text-ink",
  success: "border-transparent bg-success-subtle text-success-on-subtle",
  warning: "border-transparent bg-warning-subtle text-warning-on-subtle",
  destructive: "border-transparent bg-danger-subtle text-danger-on-subtle",
  info: "border-transparent bg-info-subtle text-info-on-subtle",
};

export function Badge({ className, variant = "default", ...props }: HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }) {
  return <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium", BADGE_VARIANTS[variant], className)} {...props} />;
}

const ALERT_TONES = {
  error: "border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
  success: "border-green-300 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300",
  info: "border-border bg-bg text-ink-muted",
  warning: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
};

export function Alert({ children, tone = "info", size = "sm" }: { children: ReactNode; tone?: keyof typeof ALERT_TONES; size?: "sm" | "xs" }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={cn("rounded-md border px-3 py-2", size === "xs" ? "text-xs" : "text-sm", ALERT_TONES[tone])}>
      {children}
    </p>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-lg border border-border bg-surface p-5 shadow-sm", className)}>{children}</div>;
}

export function Label({ children, className = "", ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label {...props} className={cn("block text-sm font-medium text-ink", className)}>{children}</label>;
}

/** Label, control and the caption lines under it (hint, warning, error: only the colour changes). */
export function FieldShell({ label, htmlFor, error, hint, inline = false, children, className }: {
  label: ReactNode;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  inline?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ");
  const control = isValidElement<{ "aria-describedby"?: string; "aria-invalid"?: boolean }>(children) && describedBy
    ? cloneElement(children, { "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })
    : children;
  const messages = (
    <>
      {hint ? <p id={`${id}-hint`} className="text-xs text-ink-muted">{hint}</p> : null}
      {error ? <p id={`${id}-error`} role="alert" className="text-xs text-danger">{error}</p> : null}
    </>
  );
  return inline ? (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-center gap-2.5">{control}<Label htmlFor={htmlFor} className="cursor-pointer">{label}</Label></div>
      {messages}
    </div>
  ) : (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {control}
      {messages}
    </div>
  );
}

export function SectionLabel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-xs font-medium uppercase tracking-wide text-ink-muted", className)}>{children}</p>;
}

export function EmptyState({ title, description, children, size = "lg", className }: {
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  size?: "sm" | "lg";
  className?: string;
}) {
  return (
    <div className={cn("rounded-lg border border-dashed border-border bg-surface text-center", size === "sm" ? "px-4 py-6" : "p-10", className)}>
      {title ? <p className="text-sm font-medium text-ink">{title}</p> : null}
      {description ? <p className={cn("text-sm text-ink-muted", title ? "mt-1" : null)}>{description}</p> : null}
      {children ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-md bg-border motion-reduce:animate-none", className)} />;
}

/**
 * Every screen's outer box, so all four share one padding and one gap between sections.
 * Content pages stop at 1280px; workspaces (the team week grid) use the full width.
 */
export const PAGE_X = "px-4 sm:px-6";
export function Page({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  // A wide page is a flex column, so its last child can fill the rest of the window (flex-1).
  return wide
    ? <main className={cn("flex min-h-0 flex-1 flex-col gap-6 pt-6 pb-24 lg:pb-6", PAGE_X)}>{children}</main>
    : <main className={cn("mx-auto w-full max-w-7xl space-y-6 pt-6 pb-24 lg:pb-8", PAGE_X)}>{children}</main>;
}

/** The page header of every page: breadcrumbs, one h1, a line of description. */
export function PageHeader({ crumbs, title, description, actions }: { crumbs: string[]; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <nav aria-label="Breadcrumbs" className="flex gap-1.5 text-xs text-ink-muted">
          {crumbs.map((crumb, i) => (
            <span key={crumb} className="flex gap-1.5">{i > 0 ? <span aria-hidden>/</span> : null}<span aria-current={i === crumbs.length - 1 ? "page" : undefined}>{crumb}</span></span>
          ))}
        </nav>
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="text-sm text-ink-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  );
}
