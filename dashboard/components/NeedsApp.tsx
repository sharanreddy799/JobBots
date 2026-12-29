"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { NeedItem } from "@/lib/needs";

type NeedsPayload = { items?: NeedItem[]; error?: string; source?: string };

export function NeedsApp() {
  const [locked, setLocked] = useState<boolean | null>(null);
  const [configured, setConfigured] = useState(true);
  const [password, setPassword] = useState("");
  const [items, setItems] = useState<NeedItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState<string>("");

  const selected = useMemo(
    () => items.find((item) => item.id === selectedId) || null,
    [items, selectedId],
  );

  const load = useCallback(async () => {
    const gate = await fetch("/api/needs/login", { cache: "no-store" });
    const gateBody = (await gate.json()) as { locked?: boolean; configured?: boolean };
    setConfigured(gateBody.configured !== false);
    const response = await fetch("/api/needs", { cache: "no-store" });
    const payload = (await response.json()) as NeedsPayload;
    if (response.status === 401) {
      setLocked(true);
      setItems([]);
      return;
    }
    if (!response.ok) {
      setError(payload.error || "Could not load needs.");
      setLocked(false);
      return;
    }
    setLocked(false);
    setError(null);
    setItems(payload.items || []);
    setSource(payload.source || "");
    const wanted = new URLSearchParams(window.location.search).get("id");
    setSelectedId((current) => wanted || current);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const response = await fetch("/api/needs/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const payload = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(payload.error || "Could not sign in.");
      return;
    }
    setPassword("");
    await load();
  }

  async function act(action: "answer" | "done" | "skip") {
    if (!selected) return;
    setBusy(true);
    setError(null);
    const response = await fetch("/api/needs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: selected.id, action, answer }),
    });
    const payload = (await response.json()) as NeedsPayload;
    setBusy(false);
    if (!response.ok) {
      setError(payload.error || "Could not update that need.");
      return;
    }
    setAnswer("");
    const next = payload.items || [];
    const index = items.findIndex((item) => item.id === selected.id);
    setItems(next);
    setSelectedId(next[Math.min(Math.max(index, 0), Math.max(next.length - 1, 0))]?.id || null);
  }

  if (!configured) {
    return (
      <main className="needs-shell">
        <p className="error-banner">NEEDS_PAGE_SECRET is missing. Set it before using this page.</p>
      </main>
    );
  }

  if (locked === null) {
    return (
      <main className="needs-shell">
        <p className="needs-empty">Loading needs…</p>
      </main>
    );
  }

  if (locked) {
    return (
      <main className="needs-shell">
        <form className="needs-login" onSubmit={signIn}>
          <h1>Needs you</h1>
          <p>Enter the Needs page password.</p>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            aria-label="Needs page password"
          />
          <button className="btn-primary" type="submit" disabled={busy || !password}>
            Open
          </button>
          {error ? <p className="needs-error">{error}</p> : null}
        </form>
      </main>
    );
  }

  return (
    <main className="needs-shell">
      <header className="needs-head">
        <div>
          <Link href="/" className="needs-back">
            JobBots
          </Link>
          <h1>Needs you</h1>
        </div>
        <span className="header-meta tabular">
          {items.length} open{source === "fixture" ? " · preview" : ""}
        </span>
      </header>
      {error ? <p className="needs-error">{error}</p> : null}
      {items.length === 0 ? (
        <p className="needs-empty">Nothing needs you.</p>
      ) : (
        <section className="needs-list">
          {items.map((item) => {
            const open = selected?.id === item.id;
            return (
              <article key={item.id} className="needs-card" data-active={open}>
                <button
                  type="button"
                  className="needs-row"
                  aria-expanded={open}
                  onClick={() => {
                    setSelectedId(open ? null : item.id);
                    setAnswer("");
                  }}
                >
                  <strong>{item.company}</strong>
                  <span>{item.question || item.summary}</span>
                </button>
                {open ? (
                  <div className="needs-detail">
                    <p className="header-meta">{item.kind.replace(/_/g, " ")}</p>
                    {item.summary && item.summary !== item.question ? (
                      <p className="needs-note">{item.summary}</p>
                    ) : null}
                    {item.note ? <p className="needs-note">{item.note}</p> : null}
                    {item.requires_human_words ? (
                      <p className="needs-note">This answer has to be in your own words.</p>
                    ) : null}
                    {item.apply_url ? (
                      <a href={item.apply_url} target="_blank" rel="noreferrer">
                        Open posting
                      </a>
                    ) : null}
                    <label className="needs-label" htmlFor="need-answer">
                      Answer
                    </label>
                    <textarea
                      id="need-answer"
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      rows={4}
                    />
                    <div className="needs-actions">
                      <button className="btn-primary" type="button" disabled={busy || !answer.trim()} onClick={() => void act("answer")}>
                        Save answer
                      </button>
                      <button className="btn-ghost" type="button" disabled={busy} onClick={() => void act("done")}>
                        Done
                      </button>
                      <button className="btn-ghost" type="button" disabled={busy} onClick={() => void act("skip")}>
                        Skip
                      </button>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
