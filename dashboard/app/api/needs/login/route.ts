import { NextResponse } from "next/server";
import { NEEDS_COOKIE, needsCookieValue, needsSecret, passwordMatches } from "@/lib/needs-auth";
import { needsUseFixture } from "@/lib/needs-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = needsSecret();
  if (!secret) {
    if (needsUseFixture()) return NextResponse.json({ ok: true, fixture: true });
    return NextResponse.json(
      { error: "NEEDS_PAGE_SECRET is missing. Set it in the server environment." },
      { status: 503 },
    );
  }
  const body = (await request.json()) as { password?: string };
  if (!passwordMatches(body.password || "", secret)) {
    return NextResponse.json({ error: "Wrong password." }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(NEEDS_COOKIE, needsCookieValue(secret), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}

export async function GET() {
  const secret = needsSecret();
  return NextResponse.json({
    locked: Boolean(secret) || !needsUseFixture(),
    configured: Boolean(secret) || needsUseFixture(),
  });
}
