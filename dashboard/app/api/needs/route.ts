import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { NEEDS_COOKIE, needsCookieMatches, needsSecret } from "@/lib/needs-auth";
import { actOnNeed, listNeeds, needsUseFixture } from "@/lib/needs-store";

import type { NeedAction } from "@/lib/needs";

export const dynamic = "force-dynamic";

function unauthorized() {
  return NextResponse.json({ error: "Sign in to review needs.", code: "unauthorized" }, { status: 401 });
}

async function allowed(): Promise<boolean> {
  const secret = needsSecret();
  if (!secret) return needsUseFixture();
  const jar = await cookies();
  return needsCookieMatches(jar.get(NEEDS_COOKIE)?.value, secret);
}

export async function GET() {
  if (!(await allowed())) return unauthorized();
  try {
    const { items, closed } = await listNeeds();
    return NextResponse.json({ items, closed, source: needsUseFixture() ? "fixture" : "live" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load needs.";
    return NextResponse.json({ error: message, code: "upstream" }, { status: 502 });
  }
}

export async function POST(request: Request) {
  if (!(await allowed())) return unauthorized();
  try {
    const body = (await request.json()) as { id?: string; action?: NeedAction; answer?: string };
    const id = (body.id || "").trim();
    const action = body.action;
    if (!id || (action !== "answer" && action !== "done" && action !== "skip" && action !== "undo")) {
      return NextResponse.json({ error: "Choose a need and an action." }, { status: 400 });
    }
    await actOnNeed(id, action, body.answer || "");
    const { items, closed } = await listNeeds();
    return NextResponse.json({ items, closed });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update that need.";
    const status = /answer|no longer open|not in Resolved|already submitted/i.test(message) ? 400 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
