import { createHmac, timingSafeEqual } from "node:crypto";

export const NEEDS_COOKIE = "jobbots_needs";

export function needsSecret(): string | null {
  const secret = process.env.NEEDS_PAGE_SECRET?.trim();
  return secret ? secret : null;
}

export function needsCookieValue(secret: string): string {
  return createHmac("sha256", secret).update("jobbots-needs").digest("hex");
}

export function needsCookieMatches(cookie: string | undefined, secret: string): boolean {
  if (!cookie) return false;
  const expected = Buffer.from(needsCookieValue(secret));
  const actual = Buffer.from(cookie);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function passwordMatches(password: string, secret: string): boolean {
  const left = Buffer.from(password);
  const right = Buffer.from(secret);
  return left.length === right.length && timingSafeEqual(left, right);
}
