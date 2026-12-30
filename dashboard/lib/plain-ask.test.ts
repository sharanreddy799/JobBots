import { describe, expect, it } from "vitest";
import {
  collapseDuplicateText,
  dedupeNeeds,
  isHiddenNeed,
  plainAsk,
  plainDue,
  stripNeedJargon,
} from "./plain-ask";

const zoomInfoSummary =
  "HELD before resume/apply (no Tsenta app created): live Greenhouse form requires 'Do you now or will you in the future require visa sponsorship for work authorization?' (Yes/No, does not name F-1/STEM OPT). The apply worker would not certify 'No' on Sai's behalf because, on STEM OPT, a future H-1B need makes No a likely inaccurate statement to the employer. Sai to decide: (a) answer Yes for this one and submit, (b) confirm No under his standing rule and submit, or (c) skip. Everything else is clear: other required Qs are legal/preferred name, most recent employer/title, LinkedIn, US work authorization Yes, friends/relatives at ZoomInfo No; salary 200000 (75% of 140K-220K); 6+ yrs Node.js/TypeScript backend role, fit strong. | Resumed by tsenta from attention_items:job-hold-98f36a5dfeed19a0 at 2026-12-29T23:55:05Z | Resume released: Not submitted. Worker declined to certify sponsorship answer No because it may misstate future H-1B sponsorship needs. Returned to held for Sai.";

describe("plainAsk", () => {
  it("turns the ZoomInfo sponsorship hold into one Yes / No / Skip question", () => {
    expect(
      plainAsk({
        kind: "job_hold",
        company: "ZoomInfo Technologies",
        question:
          "Application held for ZoomInfo Technologies — Senior Software Engineer (8993058002). What should the bot answer or do?",
        summary: zoomInfoSummary,
      }),
    ).toBe("Do you need visa sponsorship? Yes / No / Skip");
  });

  it("asks for the required essay by its prompt", () => {
    expect(
      plainAsk({
        kind: "job_hold",
        company: "Cogent Security",
        question:
          "Application held for Cogent Security — Lead Product Engineer (Specular) (5ed37264-4662-4e99-bbc5-b2dce176be71). What should the bot answer or do?",
        summary:
          'HELD for Sai at Tsenta submit review (PENDING_SUBMIT_REVIEW), not submitted. Required essay "Why Cogent?" (why-company rule: hold). Tsenta draft: "I\'m interested in Cogent..."',
      }),
    ).toBe('Write the required essay: "Why Cogent?"');
  });

  it("asks Prophet Security for the no-AI interest essay", () => {
    expect(
      plainAsk({
        kind: "required_essay",
        company: "Prophet Security",
        question: "Why are you interested in this role at Prophet Security in a few sentences without using AI?",
        summary: "Held Dec 29 backlog clear: required essay asks why interested, in a few sentences without using AI.",
      }),
    ).toBe("Why are you interested in this role at Prophet Security? Write it in your own words.");
  });

  it("uses a real essay question when the hold is not a generic bot prompt", () => {
    expect(
      plainAsk({
        kind: "required_essay",
        company: "Cloudflare",
        question: "Describe a systems problem you owned end to end.",
        summary: "Application held for a required essay.",
      }),
    ).toBe("Describe a systems problem you owned end to end.");
  });

  it("asks for a transcript and GPA upload", () => {
    expect(
      plainAsk({
        kind: "job_hold",
        company: "Verkada",
        question:
          "Application held for Verkada — Backend Engineer - Intercom (5328023007). What should the bot answer or do?",
        summary:
          "Hold for Sai: Verkada Greenhouse form requires an Undergraduate Transcript upload (none on file) and major GPA (4.0 scale) for the most recent degree. Filters passed: explicit visa sponsorship.",
      }),
    ).toBe("Upload your transcript and GPA");
  });

  it("asks to finish an assessment and keeps the due date separate", () => {
    const item = {
      kind: "assessment_invite",
      company: "Airbnb",
      question:
        "Complete the proctored Airbnb CodeSignal Industry Coding Assessment before January 5, 2027, 10:29 AM PST. Start link is in the CodeSignal email.",
      summary: "Airbnb CodeSignal Industry Coding Assessment. Expires January 5, 2027, 10:29 AM PST.",
    };
    expect(plainAsk(item)).toBe("Complete the coding assessment");
    expect(plainDue(item)).toBe("Due Jan 5");
  });

  it("lets a bot-written plain_ask win", () => {
    expect(
      plainAsk({
        kind: "job_hold",
        company: "Acme",
        question: "Application held for Acme — Engineer. What should the bot answer or do?",
        summary: zoomInfoSummary,
        plain_ask: "Share a start date",
      }),
    ).toBe("Share a start date");
  });

  it("asks Lyft to sign the certification and confirm employer contact", () => {
    const item = {
      kind: "job_hold",
      company: "Lyft",
      question: "Application held for Lyft — Software Engineer (9003104002). What should the bot answer or do?",
      summary:
        "HELD for Sai before resume/apply (no Tsenta app created). The live Greenhouse form has 2 required items our safe answers do not cover: 1. Required signed attestation text field: 'I certify that the facts set forth in this Application for Employment are true and complete to the best of my knowledge.' Suggested: type 'Sai Sharan Karam, December 29, 2026'. 2. Required 'May we contact your current employer?' (Yes/No). Suggested: Yes. Work Authorization sponsorship No per Sai's locked 2026-12-29 4:43 PM PT rule.",
    };
    expect(plainAsk(item)).toBe(
      "Sign the application certification and confirm Lyft can contact your current employer",
    );
    expect(plainDue(item)).toBe("");
  });

  it("does not invent a due date from a hold note or a signature date", () => {
    expect(
      plainDue({
        kind: "job_hold",
        company: "Lyft",
        question: "Application held for Lyft — Software Engineer (9003104002). What should the bot answer or do?",
        summary: "HELD for Sai before resume/apply. Suggested: type 'Sai Sharan Karam, December 29, 2026'. locked 2026-12-29.",
      }),
    ).toBe("");
  });

  it("falls back to a cleaned sentence without ids, timestamps, or resume logs", () => {
    const ask = plainAsk({
      kind: "job_hold",
      company: "Acme",
      question: "Application held for Acme — Engineer (abc). What should the bot answer or do?",
      summary:
        "Need a GitHub URL for the take-home. | Resumed by tsenta from attention_items:job-hold-deadbeef at 2026-12-29T23:55:05Z | Resume released: still held.",
    });
    expect(ask).toBe("Submit the take-home link");
    expect(ask).not.toMatch(/attention_items|2026-12-29|resume released|tsenta/i);
  });

  it("does not fall back to a stripped hold fragment", () => {
    expect(
      plainAsk({
        kind: "job_hold",
        company: "Acme",
        question: "Application held for Acme — Engineer (abc). What should the bot answer or do?",
        summary: "HELD for Sai before resume/apply (no Tsenta app created).",
      }),
    ).toBe("Needs a decision from you");
  });
});

describe("stripNeedJargon", () => {
  it("drops fingerprints, ISO timestamps, lane resume logs, and salary math", () => {
    const cleaned = stripNeedJargon(zoomInfoSummary + zoomInfoSummary);
    expect(cleaned).not.toMatch(/98f36a5dfeed19a0/);
    expect(cleaned).not.toMatch(/2026-12-29T23:55:05Z/);
    expect(cleaned).not.toMatch(/Resume released/i);
    expect(cleaned).not.toMatch(/75% of 140K-220K/);
    expect(cleaned.toLowerCase().split("held before resume").length).toBeLessThan(3);
  });
});

describe("collapseDuplicateText", () => {
  it("stops the same summary from rendering twice", () => {
    expect(collapseDuplicateText(`${zoomInfoSummary}\n${zoomInfoSummary}`)).toBe(zoomInfoSummary);
  });
});

describe("isHiddenNeed", () => {
  it("hides needs_sai false, parked Amazon identity holds, and resumewaketest rows", () => {
    expect(isHiddenNeed({ id: "open", needs_sai: true, status: "open", company: "Acme", summary: "Need essay" })).toBe(
      false,
    );
    expect(
      isHiddenNeed(
        { id: "answered", needs_sai: false, status: "open", company: "Acme", summary: "Need essay" },
        { requireNeedsSai: true },
      ),
    ).toBe(true);
    expect(
      isHiddenNeed({
        id: "job-hold-90c9883eb37b1c5a",
        needs_sai: true,
        status: "open",
        company: "Amazon",
        summary: "parked behind existing amazon-identity-verification",
      }),
    ).toBe(true);
    expect(
      isHiddenNeed({
        id: "resumewaketest-1",
        needs_sai: true,
        status: "open",
        company: "Acme",
        summary: "test",
      }),
    ).toBe(true);
  });
});

describe("dedupeNeeds", () => {
  it("keeps one card per company, job, and ask", () => {
    const items = dedupeNeeds([
      {
        id: "a",
        company: "ZoomInfo Technologies",
        jobKey: "8993058002",
        ask: "Do you need visa sponsorship? Yes / No / Skip",
        updated_at: "2026-12-29T23:56:47.000Z",
      },
      {
        id: "b",
        company: "ZoomInfo Technologies",
        jobKey: "8993058002",
        ask: "Do you need visa sponsorship? Yes / No / Skip",
        updated_at: "2026-12-29T23:50:00.000Z",
      },
      {
        id: "c",
        company: "Cogent Security",
        jobKey: "lead",
        ask: 'Write the required essay: "Why Cogent?"',
        updated_at: "2026-12-29T21:20:33.000Z",
      },
    ]);
    expect(items.map((item) => item.id)).toEqual(["a", "c"]);
    expect(items[0]?.ids).toEqual(["a", "b"]);
  });
});
