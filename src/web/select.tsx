import { Check, ChevronDown, Search } from "lucide-react";
import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "./ui";

/*
 * A select: a styled trigger that opens a dropdown in a portal, with
 * arrow keys, Enter and Escape, and an optional search box. Write <option> children as with a
 * native <select>.
 */

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

type DropdownPosition = { left: number; width: number; maxHeight: number } & ({ top: number; bottom?: undefined } | { bottom: number; top?: undefined });

/** The highlight of the option the keyboard is on. */
const ACTIVE_OPTION = "bg-ink/8 ring-1 ring-brand ring-inset";

function flattenText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join("");
  if (isValidElement(node)) return flattenText((node.props as { children?: ReactNode }).children);
  return "";
}

/** Flattens <option>, <optgroup> and fragment children into the dropdown's option list. */
export function extractOptions(children: ReactNode, group?: string, groupDisabled = false, options: SelectOption[] = []): SelectOption[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const props = child.props as { value?: string | number; disabled?: boolean; label?: string; children?: ReactNode };
    if (child.type === "optgroup") return void extractOptions(props.children, props.label ?? group, groupDisabled || Boolean(props.disabled), options);
    if (child.type === Fragment) return void extractOptions(props.children, group, groupDisabled, options);
    if (child.type !== "option") return;
    options.push({ value: props.value === undefined ? "" : String(props.value), label: flattenText(props.children), disabled: groupDisabled || props.disabled, group });
  });
  return options;
}

/** Closes the dropdown on a mouse-down outside the trigger and the panel. */
function useDismissable(refs: Array<RefObject<HTMLElement | null>>, open: boolean, onDismiss: () => void) {
  const handle = useEffectEvent((event: MouseEvent) => {
    if (!refs.some((ref) => ref.current?.contains(event.target as Node))) onDismiss();
  });
  useEffect(() => {
    if (!open) return;
    const listener = (event: MouseEvent) => handle(event);
    document.addEventListener("mousedown", listener);
    return () => document.removeEventListener("mousedown", listener);
  }, [open]);
}

/** Arrow keys skip disabled options; Enter picks; Escape closes. Opening highlights the selected option. */
function useKeyboardNav({ open, query, options, currentValue, onCommit, onEscape }: {
  open: boolean;
  query: string;
  options: SelectOption[];
  currentValue: string;
  onCommit: (option: SelectOption) => void;
  onEscape: () => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const [anchoredFor, setAnchoredFor] = useState({ open, query });
  if (anchoredFor.open !== open || anchoredFor.query !== query) {
    setAnchoredFor({ open, query });
    if (anchoredFor.query !== query) setActiveIndex(0);
    else if (open) setActiveIndex(Math.max(0, options.findIndex((option) => option.value === currentValue)));
  }
  useEffect(() => {
    if (open) optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  const move = (direction: 1 | -1) => {
    if (!options.length) return;
    setActiveIndex((current) => {
      let next = current;
      for (let i = 0; i < options.length; i++) {
        next = (next + direction + options.length) % options.length;
        if (!options[next]?.disabled) return next;
      }
      return current;
    });
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
    else if (event.key === "Enter") { event.preventDefault(); const option = options[activeIndex]; if (option) onCommit(option); }
    else if (event.key === "Escape") { event.preventDefault(); onEscape(); }
  };
  return { activeIndex, setActiveIndex, optionRefs, handleKeyDown };
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  selectSize?: "sm" | "md";
  /** Adds a search box, for long lists. */
  searchable?: boolean;
  placeholder?: string;
  wrapperClassName?: string;
}

/**
 * Drop-in for a native <select>. The trigger is a <button>, so pass `aria-label` (a <label for>
 * does not name a button). `onChange` gets `{ target: { value, name } }`, as from a native select.
 */
export function Select({ selectSize = "md", searchable = false, placeholder = "Select…", wrapperClassName, className, children, ...props }: SelectProps) {
  const { value, defaultValue, name, id, disabled, onChange } = props;
  const options = useMemo(() => extractOptions(children), [children]);
  const generatedId = useId();
  const listId = `${id ?? generatedId}-listbox`;
  const optionId = (index: number) => `${listId}-opt-${index}`;

  const controlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(defaultValue === undefined ? "" : String(defaultValue));
  const currentValue = controlled ? String(value) : internalValue;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<DropdownPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = options.find((option) => option.value === currentValue);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? options.filter((option) => option.label.toLowerCase().includes(needle)) : options;
  }, [options, query]);

  // The panel lines up with the trigger, is at least 240px wide (a table cell's trigger is narrow),
  // stays inside the window, and opens upward when there is no room below.
  const updatePosition = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(Math.max(rect.width, 240), window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = window.innerHeight - rect.bottom;
    const upward = below < 264 && rect.top > below;
    const maxHeight = Math.max(160, Math.min(288, (upward ? rect.top : below) - 12));
    const next: DropdownPosition = upward
      ? { left, width, maxHeight, bottom: window.innerHeight - rect.top + 4 }
      : { left, width, maxHeight, top: rect.bottom + 4 };
    setPosition((current) => (current && (Object.keys(next) as Array<keyof DropdownPosition>).every((key) => current[key] === next[key]) && Object.keys(current).length === Object.keys(next).length ? current : next));
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => (searchable ? searchRef.current : listRef.current)?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, searchable]);

  useDismissable([triggerRef, dropdownRef], open, () => setOpen(false));

  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const commit = (option: SelectOption) => {
    if (option.disabled) return;
    if (!controlled) setInternalValue(option.value);
    onChange?.({ target: { value: option.value, name } } as unknown as ChangeEvent<HTMLSelectElement>);
    close();
    triggerRef.current?.focus();
  };
  const { activeIndex, setActiveIndex, optionRefs, handleKeyDown } = useKeyboardNav({
    open, query, options: filtered, currentValue, onCommit: commit,
    onEscape: () => { close(); triggerRef.current?.focus(); },
  });
  const activeId = open && activeIndex >= 0 && activeIndex < filtered.length ? optionId(activeIndex) : undefined;

  return (
    <div className={cn("relative", wrapperClassName ?? "w-full")}>
      {name ? <input type="hidden" name={name} value={currentValue} /> : null}
      <button
        ref={triggerRef}
        type="button"
        id={id}
        disabled={disabled}
        aria-label={props["aria-label"]}
        aria-labelledby={props["aria-labelledby"]}
        aria-describedby={props["aria-describedby"]}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => { if (!disabled) setOpen((previous) => !previous); }}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface text-left text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-60",
          selectSize === "sm" ? "h-8 px-2.5 text-xs" : "h-10 px-3 text-sm",
          className,
        )}
      >
        <span className={cn("truncate", !selected && "text-ink-muted")}>{selected?.label ?? placeholder}</span>
        <ChevronDown aria-hidden className={cn("shrink-0 text-ink-muted", selectSize === "sm" ? "h-3.5 w-3.5" : "h-4 w-4")} />
      </button>

      {open && position
        ? createPortal(
            <div
              ref={dropdownRef}
              className="fixed z-[1000] overflow-hidden rounded-md border border-border bg-surface text-ink shadow-lg"
              style={{ left: position.left, width: position.width, ...(position.top !== undefined ? { top: position.top } : { bottom: position.bottom }) }}
            >
              {searchable ? (
                <div className="flex items-center gap-2 border-b border-border px-2.5">
                  <Search aria-hidden className="h-4 w-4 shrink-0 text-ink-muted" />
                  <input
                    ref={searchRef}
                    autoComplete="off"
                    role="combobox"
                    aria-expanded="true"
                    aria-controls={listId}
                    aria-activedescendant={activeId}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Search…"
                    className="h-9 w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-muted max-sm:text-base"
                  />
                </div>
              ) : null}
              <ul
                ref={listRef}
                id={listId}
                role="listbox"
                tabIndex={-1}
                aria-activedescendant={searchable ? undefined : activeId}
                onKeyDown={searchable ? undefined : handleKeyDown}
                className="overflow-y-auto p-1 outline-none"
                style={{ maxHeight: position.maxHeight }}
              >
                {filtered.length === 0 ? (
                  <li className="px-2 py-2 text-sm text-ink-muted">No matches found.</li>
                ) : (
                  filtered.map((option, index) => {
                    const isSelected = option.value === currentValue;
                    const heading = option.group && option.group !== filtered[index - 1]?.group ? option.group : null;
                    return (
                      <Fragment key={`${option.value}-${index}`}>
                        {heading ? <li role="presentation" className="px-2.5 pt-3 pb-1 text-xs font-medium uppercase tracking-wide text-ink-muted first:pt-1">{heading}</li> : null}
                        <li
                          ref={(element) => { optionRefs.current[index] = element; }}
                          id={optionId(index)}
                          role="option"
                          aria-selected={isSelected}
                          aria-disabled={option.disabled}
                          onMouseEnter={() => setActiveIndex(index)}
                          onMouseDown={(event) => { event.preventDefault(); commit(option); }}
                          className={cn(
                            "flex cursor-pointer items-center justify-between gap-2 rounded-sm px-2.5 py-1.5 text-sm max-sm:py-2.5",
                            index === activeIndex && ACTIVE_OPTION,
                            isSelected && "font-medium",
                            option.disabled && "cursor-not-allowed opacity-60",
                          )}
                        >
                          {/* Options wrap rather than truncate, so a long one stays readable. */}
                          <span className="min-w-0 flex-1 break-words whitespace-normal">{option.label}</span>
                          {isSelected ? <Check aria-hidden className="h-4 w-4 shrink-0 text-brand" /> : null}
                        </li>
                      </Fragment>
                    );
                  })
                )}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
