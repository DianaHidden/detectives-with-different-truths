// Which implementation the site uses (research R2). The stub is a development fixture and never a production build.
export type AdapterKind = "stub" | "sepolia";

export function adapterKind(value: string | undefined): AdapterKind {
  return value === "stub" ? "stub" : "sepolia";
}

/** Called by next.config.ts: a production build with the stub selected must fail (spec 003 req. 3). */
export function assertBuildAllowed(env: { NODE_ENV?: string; NEXT_PUBLIC_ADAPTER?: string }): void {
  if (env.NODE_ENV === "production" && adapterKind(env.NEXT_PUBLIC_ADAPTER) === "stub") {
    throw new Error("Refusing to build for production with NEXT_PUBLIC_ADAPTER=stub (development fixture only).");
  }
}
