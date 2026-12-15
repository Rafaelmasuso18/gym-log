"use client";

import { X } from "lucide-react";
import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/* ------------------------------------------------------------------ Acento */
export function AccentScope({ accent, className, children, ...rest }: { accent?: string | null; className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div data-accent={accent ?? undefined} className={className} {...rest}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ Botones */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "soft";
type Size = "md" | "lg" | "sm";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-white shadow-sm active:brightness-90 hover:brightness-110",
  secondary: "bg-surface-2 text-fg active:brightness-95 hover:brightness-105 border border-border",
  soft: "bg-accent-soft text-accent-ink active:brightness-95",
  ghost: "bg-transparent text-fg hover:bg-surface-2 active:bg-surface-2",
  danger: "bg-danger text-white active:brightness-90",
};
const SIZES: Record<Size, string> = {
  sm: "h-10 px-3.5 text-sm rounded-xl gap-1.5",
  md: "h-12 px-5 text-base rounded-2xl gap-2",
  lg: "h-14 px-6 text-lg rounded-2xl gap-2.5",
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; full?: boolean }>(
  function Button({ variant = "primary", size = "md", full, className, type = "button", ...rest }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        className={cx(
          "inline-flex select-none items-center justify-center font-semibold transition duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45",
          VARIANTS[variant],
          SIZES[size],
          full && "w-full",
          className,
        )}
        {...rest}
      />
    );
  },
);

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: "ghost" | "soft" | "secondary" }>(
  function IconButton({ label, variant = "ghost", className, type = "button", children, ...rest }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        title={label}
        className={cx(
          "inline-flex size-11 shrink-0 select-none items-center justify-center rounded-xl transition active:scale-90 disabled:pointer-events-none disabled:opacity-40",
          variant === "ghost" && "text-fg hover:bg-surface-2",
          variant === "soft" && "bg-accent-soft text-accent-ink",
          variant === "secondary" && "border border-border bg-surface-2 text-fg",
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    );
  },
);

/* ------------------------------------------------------------------ Tarjetas */
export function Card({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx("rounded-card border border-border/70 p-4 shadow-card", !/(^|s)bg-/.test(className ?? "") && "bg-surface", className)} {...rest}>
      {children}
    </div>
  );
}

export function Chip({ children, tone = "accent", className }: { children: ReactNode; tone?: "accent" | "neutral" | "success" | "warn" | "danger"; className?: string }) {
  const tones = {
    accent: "bg-accent-soft text-accent-ink",
    neutral: "bg-surface-2 text-muted",
    success: "bg-success-soft text-success",
    warn: "bg-warn-soft text-warn-ink",
    danger: "bg-danger-soft text-danger",
  };
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", tones[tone], className)}>{children}</span>;
}

/* ------------------------------------------------------------------ Campos */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string; error?: string | null }>(function Input(
  { label, hint, error, className, id, ...rest },
  ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className="block">
      {label && (
        <label htmlFor={fid} className="mb-1.5 block text-sm font-semibold">
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={fid}
        aria-invalid={!!error}
        aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined}
        className={cx(
          "h-12 w-full rounded-field border bg-surface px-4 text-base outline-none transition placeholder:text-muted/80 focus:border-accent-line focus:ring-4 focus:ring-accent-soft",
          error ? "border-danger" : "border-border",
          className,
        )}
        {...rest}
      />
      {error ? (
        <p id={`${fid}-err`} role="alert" className="mt-1.5 text-sm font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${fid}-hint`} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

export function Segmented<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label?: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("grid auto-cols-fr grid-flow-col gap-1 rounded-2xl bg-surface-2 p-1", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cx(
              "min-h-10 whitespace-nowrap rounded-xl px-2 text-sm font-semibold transition",
              active ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx("relative h-8 w-14 shrink-0 rounded-full transition", checked ? "bg-accent" : "bg-border")}
    >
      <span className={cx("absolute top-1 size-6 rounded-full bg-white shadow transition-all", checked ? "left-7" : "left-1")} />
    </button>
  );
}

/* ------------------------------------------------------------------ Avatar */
export function Avatar({ name, src, size = 48 }: { name: string; src?: string | null; size?: number }) {
  const initials = (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  }
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-bold text-accent-ink"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials || "?"}
    </span>
  );
}

/* ------------------------------------------------------------------ Hoja / diálogo */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const t = useTranslations("common");
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // onClose suele ser una función nueva en cada render: si el efecto dependiera de ella, se repetiría al
  // escribir y devolvería el foco al primer botón (en el iPhone, el teclado se cerraba a cada tecla).
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    const first = ref.current?.querySelector<HTMLElement>("input,button,[tabindex]:not([tabindex='-1'])");
    first?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 animate-fade bg-black/50 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[88dvh] w-full max-w-lg animate-slide-up flex-col rounded-t-[1.75rem] bg-surface shadow-float sm:rounded-[1.75rem]"
      >
        <div className="flex items-center justify-between gap-2 px-5 pb-2 pt-4">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          <IconButton label={t("close")} onClick={onClose}>
            <X size={22} />
          </IconButton>
        </div>
        <div className="overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="pb-safe border-t border-border px-5 pt-3">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmSheet({
  open,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("common");
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <p className="pb-2 text-base text-muted">{message}</p>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ Toasts */
interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}
const ToastCtx = createContext<(text: string, action?: Toast["action"]) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);
  const push = useCallback((text: string, action?: Toast["action"]) => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-2), { id, text, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 6500 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--tabbar-h)+var(--sab)+0.75rem)] z-[60] flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex max-w-md animate-pop items-center gap-3 rounded-2xl bg-fg px-4 py-3 text-sm font-medium text-bg shadow-float">
            <span>{t.text}</span>
            {t.action && (
              <button
                className="rounded-lg px-2 py-1 font-bold underline underline-offset-2"
                onClick={() => {
                  t.action!.run();
                  setToasts((x) => x.filter((y) => y.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ------------------------------------------------------------------ Estados vacíos */
export function Illustration({ kind, className }: { kind: "dumbbell" | "chart" | "calendar" | "scale" | "routine" | "trophy"; className?: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 160 120" aria-hidden className={cx("text-accent-line", className)} width="160" height="120">
      <ellipse cx="80" cy="104" rx="52" ry="7" fill="currentColor" opacity="0.12" />
      {kind === "dumbbell" && (
        <g {...common}>
          <rect x="22" y="44" width="14" height="32" rx="5" fill="currentColor" fillOpacity="0.18" />
          <rect x="38" y="36" width="14" height="48" rx="5" fill="currentColor" fillOpacity="0.28" />
          <rect x="108" y="36" width="14" height="48" rx="5" fill="currentColor" fillOpacity="0.28" />
          <rect x="124" y="44" width="14" height="32" rx="5" fill="currentColor" fillOpacity="0.18" />
          <path d="M52 60h56" strokeWidth="6" />
        </g>
      )}
      {kind === "chart" && (
        <g {...common}>
          <path d="M30 90V24M30 90h104" opacity="0.5" />
          <path d="M40 78l26-22 22 12 30-36 20 8" strokeWidth="5" />
          <circle cx="136" cy="32" r="6" fill="currentColor" />
        </g>
      )}
      {kind === "calendar" && (
        <g {...common}>
          <rect x="34" y="28" width="92" height="68" rx="12" fill="currentColor" fillOpacity="0.1" />
          <path d="M34 48h92M58 20v14M102 20v14" />
          <path d="M54 66h8M76 66h8M98 66h8M54 80h8M76 80h8" strokeWidth="5" />
        </g>
      )}
      {kind === "scale" && (
        <g {...common}>
          <rect x="36" y="30" width="88" height="62" rx="16" fill="currentColor" fillOpacity="0.1" />
          <path d="M60 52a22 22 0 0 1 40 0" />
          <path d="M80 62l8-12" strokeWidth="5" />
        </g>
      )}
      {kind === "routine" && (
        <g {...common}>
          <rect x="38" y="22" width="84" height="76" rx="12" fill="currentColor" fillOpacity="0.1" />
          <path d="M54 44h52M54 60h52M54 76h32" />
          <path d="M48 44h.01M48 60h.01M48 76h.01" strokeWidth="6" />
        </g>
      )}
      {kind === "trophy" && (
        <g {...common}>
          <path d="M56 28h48v26a24 24 0 0 1-48 0zM56 36H40a10 10 0 0 0 12 18M104 36h16a10 10 0 0 1-12 18M80 78v12M64 94h32" fill="currentColor" fillOpacity="0.1" />
        </g>
      )}
    </svg>
  );
}

export function EmptyState({ illustration, title, body, action }: { illustration: Parameters<typeof Illustration>[0]["kind"]; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <Illustration kind={illustration} />
      <h3 className="mt-4 text-lg font-bold">{title}</h3>
      {body && <p className="mt-1.5 max-w-xs text-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-2xl bg-surface-2", className)} />;
}
