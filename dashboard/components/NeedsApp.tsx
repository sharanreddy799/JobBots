"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { NeedItem } from "@/lib/needs";

type NeedsPayload = { items?: NeedItem[]; closed?: NeedItem[]; error?: string; source?: string };
type NeedsView = "open" | "resolved";

export function NeedsApp() {
  const [locked, setLocked] = useState<boolean | null>(null);
  const [configured, setConfigured] = useState(true);
  const [password, setPassword] = useState("");
  const [items, setItems] = useState<NeedItem[]>([]);
  const [closed, setClosed] = useState<NeedItem[]>([]);
  const [view, setView] = useState<NeedsView>("open");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState<string>("");
  const [showDetails, setShowDetails] = useState(false);

  const visible = view === "open" ? items : closed;
  const selected = useMemo(
    () => visible.find((item) => item.id === selectedId) || null,
    [visible, selectedId],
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
      setClosed([]);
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
    setClosed(payload.closed || []);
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

  async function act(action: "answer" | "done" | "skip" | "undo") {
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
    const nextClosed = payload.closed || [];
    setItems(next);
    setClosed(nextClosed);
    if (action === "undo") {
      setView("open");
      setSelectedId(selected.id);
      return;
    }
    const index = items.findIndex((item) => item.id === selected.id);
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
          {view === "open" ? `${items.length} open` : `${closed.length} resolved`}
          {source === "fixture" ? " · preview" : ""}
        </span>
      </header>
      <div className="needs-tabs" role="tablist" aria-label="Needs lists">
        <button
          type="button"
          role="tab"
          className="btn-ghost"
          aria-selected={view === "open"}
          onClick={() => {
            setView("open");
            setSelectedId(null);
            setAnswer("");
          }}
        >
          Open
        </button>
        <button
          type="button"
          role="tab"
          className="btn-ghost"
          aria-selected={view === "resolved"}
          onClick={() => {
            setView("resolved");
            setSelectedId(null);
            setAnswer("");
          }}
        >
          Resolved
        </button>
      </div>
      {error ? <p className="needs-error">{error}</p> : null}
      {visible.length === 0 ? (
        <p className="needs-empty">{view === "open" ? "Nothing needs you." : "Nothing resolved yet."}</p>
      ) : (
        <section className="needs-list">
          {visible.map((item) => {
            const open = selected?.id === item.id;
            return (
              <article key={item.id} className="needs-card" data-active={open}>
                <div className="needs-row">
                  <strong>{item.company}</strong>
                  {item.role ? (
                    item.apply_url ? (
                      <a className="needs-role" href={item.apply_url} target="_blank" rel="noreferrer">
                        {item.role}
                      </a>
                    ) : (
                      <span className="needs-role">{item.role}</span>
                    )
                  ) : null}
                  <button
                    type="button"
                    className="needs-ask"
                    aria-expanded={open}
                    onClick={() => {
                      setSelectedId(open ? null : item.id);
                      setAnswer("");
                      setShowDetails(false);
                    }}
                  >
                    <span>{item.ask || item.question || item.summary}</span>
                    {item.due ? <span className="needs-due">{item.due}</span> : null}
                    {item.outcome ? <span>{item.outcome}</span> : null}
                  </button>
                </div>
                {open ? (
                  <div className="needs-detail">
                    {item.apply_url ? (
                      <a href={item.apply_url} target="_blank" rel="noreferrer">
                        {item.role || "Open posting"}
                      </a>
                    ) : null}
                    {view === "open" && item.requires_human_words ? (
                      <p className="needs-note">This answer has to be in your own words.</p>
                    ) : null}
                    {item.details ? (
                      <button
                        type="button"
                        className="btn-ghost needs-details-toggle"
                        onClick={() => setShowDetails((value) => !value)}
                      >
                        {showDetails ? "Hide details" : "Details"}
                      </button>
                    ) : null}
                    {showDetails && item.details ? <p className="needs-note">{item.details}</p> : null}
                    {view === "open" ? (
                      <>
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
                      </>
                    ) : (
                      <div className="needs-actions">
                        <button className="btn-primary" type="button" disabled={busy} onClick={() => void act("undo")}>
                          Undo
                        </button>
                      </div>
                    )}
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
