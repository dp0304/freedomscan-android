import { newId as coreNewId } from "@freedomscan/core";
import { withFallback } from "./safe.ts";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Local ULID (26 chars, Crockford base32): 48-bit time + 80 random bits. Fallback for core.newId. */
export function localUlid(now: Date = new Date(), random: () => number = Math.random): string {
  let time = now.getTime();
  let out = "";
  for (let i = 0; i < 10; i++) {
    out = CROCKFORD[time % 32] + out;
    time = Math.floor(time / 32);
  }
  for (let i = 0; i < 16; i++) out += CROCKFORD[Math.floor(random() * 32) % 32];
  return out;
}

/** Monotonic-ish ULID via @freedomscan/core, local fallback until it lands. */
export function newId(now: Date = new Date()): string {
  return withFallback("core.newId", () => coreNewId(now), () => localUlid(now));
}

/** Short random id for transient UI objects (capture pages, toasts). */
export function shortId(): string {
  return Math.random().toString(36).slice(2, 10);
}
