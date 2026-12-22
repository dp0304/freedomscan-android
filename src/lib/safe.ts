/**
 * The shared libraries (@freedomscan/core, pdf, imaging, regions, i18n, sync) are being implemented
 * in parallel with this app. Until a function lands it throws "… is not implemented yet".
 * Every call from the app goes through these helpers so screens degrade gracefully instead of crashing.
 */

const missing = new Set<string>();
const failures = new Map<string, string>();

export function isNotImplemented(err: unknown): boolean {
  return err instanceof Error && /not implemented/i.test(err.message);
}

/** Thrown by app code when a feature depends on a library function that has not landed yet. */
export class FeatureUnavailableError extends Error {
  readonly feature: string;
  constructor(feature: string, options?: { cause?: unknown }) {
    super(`${feature} is not available yet`, options);
    this.name = "FeatureUnavailableError";
    this.feature = feature;
  }
}

export function isUnavailable(err: unknown): boolean {
  return err instanceof FeatureUnavailableError || isNotImplemented(err);
}

function record(label: string, err: unknown): void {
  if (isNotImplemented(err)) {
    missing.add(label);
  } else {
    failures.set(label, err instanceof Error ? err.message : String(err));
  }
}

/**
 * Run a synchronous library call; on any failure use the fallback.
 * For UI-critical paths (labels, region profile, naming) where something sensible must render.
 */
export function withFallback<T>(label: string, fn: () => T, fallback: (err: unknown) => T): T {
  try {
    return fn();
  } catch (err) {
    record(label, err);
    return fallback(err);
  }
}

export async function withFallbackAsync<T>(
  label: string,
  fn: () => Promise<T>,
  fallback: (err: unknown) => T | Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    record(label, err);
    return fallback(err);
  }
}

/**
 * Run a library call whose result is essential (e.g. building a PDF). "Not implemented" becomes a
 * FeatureUnavailableError (screens show "coming soon"); any other error is re-thrown unchanged.
 */
export async function requireLib<T>(label: string, fn: () => T | Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    record(label, err);
    if (isNotImplemented(err)) throw new FeatureUnavailableError(label, { cause: err });
    throw err;
  }
}

/** Library functions that reported "not implemented" in this session (shown in Settings › About). */
export function missingLibraryFeatures(): string[] {
  return [...missing].sort();
}

/** Library functions that failed for other reasons (bugs) in this session. */
export function libraryFailures(): Record<string, string> {
  return Object.fromEntries(failures);
}

/** Test helper. */
export function resetLibraryDiagnostics(): void {
  missing.clear();
  failures.clear();
}
