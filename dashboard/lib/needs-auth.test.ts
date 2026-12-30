import { describe, expect, it } from "vitest";
import { needsCookieMatches, needsCookieValue, passwordMatches } from "./needs-auth";

describe("needs auth", () => {
  it("accepts the matching password and cookie", () => {
    const secret = "correct-horse";
    expect(passwordMatches(secret, secret)).toBe(true);
    expect(passwordMatches("wrong", secret)).toBe(false);
    expect(needsCookieMatches(needsCookieValue(secret), secret)).toBe(true);
    expect(needsCookieMatches("nope", secret)).toBe(false);
  });
});
