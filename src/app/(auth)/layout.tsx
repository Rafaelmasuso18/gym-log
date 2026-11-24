import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="pt-safe pb-safe mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-8" style={{ paddingLeft: "max(1.25rem, var(--sal))", paddingRight: "max(1.25rem, var(--sar))" }}>
      {children}
    </div>
  );
}
