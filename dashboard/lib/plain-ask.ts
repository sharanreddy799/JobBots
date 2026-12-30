function isParkedAmazonHold(item: HiddenNeedInput): boolean {
  const blob = [item.id, item.company, item.summary, item.question, item.source]
    .map((value) => String(value || ""))
    .join(" ")
    .toLowerCase();
  return blob.includes("amazon") && (blob.includes("identity") || blob.includes("verification") || blob.includes("parked"));
}

export type PlainAskInput = {
  kind?: string | null;
  company?: string | null;
  question?: string | null;
  summary?: string | null;
  plain_ask?: string | null;
};

export type HiddenNeedInput = {
  id?: string | null;
  kind?: string | null;
  company?: string | null;
  summary?: string | null;
  question?: string | null;
  source?: string | null;
  needs_sai?: boolean | null;
  status?: string | null;
};

export type DedupeNeed = {
  id: string;
  company: string;
  jobKey: string;
  ask: string;
  updated_at: string;
  ids?: string[];
};

const GENERIC_HOLD_QUESTION =
  /^application held for .+\.\s*what should the bot answer or do\??$/i;

const MONTHS: Record<string, string> = {
  january: "Jan",
  february: "Feb",
  march: "Mar",
  april: "Apr",
  may: "May",
  june: "Jun",
  july: "Jul",
  august: "Aug",
  september: "Sep",
  october: "Oct",
  november: "Nov",
  december: "Dec",
  jan: "Jan",
  feb: "Feb",
  mar: "Mar",
  apr: "Apr",
  jun: "Jun",
  jul: "Jul",
  aug: "Aug",
  sep: "Sep",
  sept: "Sep",
  oct: "Oct",
  nov: "Nov",
  dec: "Dec",
};

function textOf(value: string | null | undefined): string {
  return (value || "").replace(/\s+/g, " ").trim();
}

function blobOf(item: PlainAskInput): string {
  return [item.kind, item.question, item.summary, item.plain_ask].map((value) => textOf(value)).join(" ");
}

export function collapseDuplicateText(value: string): string {
  const text = (value || "").trim();
  if (!text) return "";
  const half = Math.floor(text.length / 2);
  for (let size = half; size >= 40; size -= 1) {
    const left = text.slice(0, size).trim();
    const right = text.slice(size).trim();
    if (left && left === right) return left;
  }
  const parts = text.split(/\n{2,}|\s+\|\s+/);
  if (parts.length >= 2 && parts[0] && parts.every((part) => part.trim() === parts[0]!.trim())) {
    return parts[0]!.trim();
  }
  const doubled = text.match(/^([\s\S]{40,}?)\s+\1$/);
  if (doubled?.[1]) return doubled[1].trim();
  return text;
}

export function stripNeedJargon(value: string): string {
  let text = collapseDuplicateText(value);
  text = text.split(/\bcd \/workspace|\bpython3 scripts\//i)[0] ?? text;
  text = text.replace(/\battention_items:[^\s|]+/gi, " ");
  text = text.replace(/\b(?:job-hold|assessment|recruiter|tsenta)-[a-z0-9-]{8,}/gi, " ");
  text = text.replace(/\b[a-f0-9]{16,}\b/gi, " ");
  text = text.replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/g, " ");
  text = text.replace(/\b(?:resumed by|resume released|returned to held)\b[\s\S]*$/i, " ");
  text = text.replace(/\b(?:PENDING_SUBMIT_REVIEW|HELD(?: for Sai)? before resume\/apply|no Tsenta app created)\b/gi, " ");
  text = text.replace(/\(\s*\)/g, " ");
  text = text.replace(/\(\s*\d+%\s+of\s+[^)]+\)/gi, " ");
  text = text.replace(/\b(?:tsenta|applyengine|jobops|tsentabot)\b/gi, " ");
  text = text.replace(/\bmsg\s+[a-f0-9]+\b/gi, " ");
  text = text.replace(/\bTracker\s+[A-Z0-9-]+(?:\s+and\s+[A-Z0-9-]+)?/g, " ");
  return text.replace(/\s+/g, " ").replace(/^[\s|:.-]+|[\s|:.-]+$/g, "").trim();
}

function firstSentence(value: string, max = 110): string {
  const text = textOf(value);
  if (!text) return "";
  const sentence = text.split(/(?<=[.!?])\s+/)[0] || text;
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[ ,;:.\-]+$/g, "")}…`;
}

function essayPrompt(item: PlainAskInput): string | null {
  const blob = `${textOf(item.question)} ${textOf(item.summary)}`;
  const quoted = blob.match(/required essay\s+[“"]([^”"]+)[”"]/i) || blob.match(/[“"](Why [^”"]+\?)[”"]/i);
  if (quoted?.[1]) return quoted[1].trim();
  const question = textOf(item.question);
  if (question && !GENERIC_HOLD_QUESTION.test(question)) return question;
  return null;
}

function looksLikeEssay(item: PlainAskInput): boolean {
  const kind = textOf(item.kind).toLowerCase();
  const blob = blobOf(item);
  return kind === "required_essay" || /required essay|why[- ]company|in your own words|without using ai/i.test(blob);
}

function looksLikeSponsorship(item: PlainAskInput): boolean {
  return /visa sponsorship|require visa|sponsorship for work authorization|need(?:s|ed)? (?:visa )?sponsorship/i.test(
    blobOf(item),
  );
}

function looksLikeTranscript(item: PlainAskInput): boolean {
  return /transcript|\bGPA\b/i.test(blobOf(item));
}

function looksLikeTakeHome(item: PlainAskInput): boolean {
  return /take[- ]home|exercise submission|shared url|github url/i.test(blobOf(item));
}

function looksLikeAssessment(item: PlainAskInput): boolean {
  const kind = textOf(item.kind).toLowerCase();
  return kind === "assessment_invite" || kind === "assessment" || /coding assessment|codesignal|hackerrank/i.test(blobOf(item));
}

function looksLikeSalary(item: PlainAskInput): boolean {
  const kind = textOf(item.kind).toLowerCase();
  return kind === "salary_answer" || /base salary|compensation question|expected salary/i.test(blobOf(item));
}

function looksLikeCertification(item: PlainAskInput): boolean {
  const blob = blobOf(item);
  return /attest|certif(?:y|ication)|true and complete/i.test(blob) && /contact your current employer/i.test(blob);
}

function looksLikeInterview(item: PlainAskInput): boolean {
  const kind = textOf(item.kind).toLowerCase();
  return (
    kind === "interview_reminder" ||
    kind === "interview" ||
    kind === "phone_screen" ||
    /availability this week|interview windows/i.test(blobOf(item))
  );
}

function formatDue(monthName: string, day: string): string {
  const month = MONTHS[monthName.toLowerCase()];
  return month ? `Due ${month} ${Number(day)}` : "";
}

export function plainDue(item: PlainAskInput): string {
  const blob = blobOf(item);
  const named = blob.match(
    /\b(?:expires(?:\s+on)?|expiry|deadline|due(?:\s+on)?|before)\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:,\s*\d{4})?/i,
  );
  if (named?.[1] && named[2]) return formatDue(named[1], named[2]);
  const iso = blob.match(
    /\b(?:expires(?:\s+on)?|expiry|deadline|due(?:\s+on)?|before)\s+(20\d{2})-(\d{2})-(\d{2})\b/i,
  );
  if (iso?.[2] && iso[3]) {
    const month = [
      "january",
      "february",
      "march",
      "april",
      "may",
      "june",
      "july",
      "august",
      "september",
      "october",
      "november",
      "december",
    ][Number(iso[2]) - 1];
    if (month) return formatDue(month, iso[3]);
  }
  return "";
}

function usableAsk(value: string): boolean {
  const text = textOf(value);
  if (!text) return false;
  if (/^held\b/i.test(text)) return false;
  if (/\(\s*\)/.test(text)) return false;
  if (/before resume\/apply|what should the bot answer/i.test(text)) return false;
  return true;
}

export function plainAsk(item: PlainAskInput): string {
  const written = textOf(item.plain_ask);
  if (written) return written;

  if (looksLikeEssay(item)) {
    const prompt = essayPrompt(item);
    if (prompt) {
      if (/interested in this role/i.test(prompt) && item.company) {
        return `Why are you interested in this role at ${textOf(item.company)}? Write it in your own words.`;
      }
      if (/^why\b/i.test(prompt)) return `Write the required essay: "${prompt.replace(/\?+$/, "?")}"`;
      return firstSentence(prompt);
    }
    return "Write the required essay in your own words";
  }

  if (looksLikeTranscript(item)) return "Upload your transcript and GPA";
  if (looksLikeTakeHome(item)) return "Submit the take-home link";
  if (looksLikeAssessment(item)) return "Complete the coding assessment";
  if (looksLikeCertification(item)) {
    const company = textOf(item.company);
    return company
      ? `Sign the application certification and confirm ${company} can contact your current employer`
      : "Sign the application certification and confirm they can contact your current employer";
  }
  if (looksLikeSponsorship(item)) return "Do you need visa sponsorship? Yes / No / Skip";
  if (looksLikeSalary(item)) return "What salary should this application list?";
  if (looksLikeInterview(item)) return "Share interview times that work for you";

  const question = textOf(item.question);
  if (question && !GENERIC_HOLD_QUESTION.test(question)) {
    const cleanedQuestion = firstSentence(stripNeedJargon(question) || question);
    if (usableAsk(cleanedQuestion)) return cleanedQuestion;
  }

  const cleaned = firstSentence(stripNeedJargon(textOf(item.summary) || question));
  if (usableAsk(cleaned)) return cleaned;
  return "Needs a decision from you";
}

export function roleFromQuestion(question: string | null | undefined, company: string | null | undefined): string {
  const text = textOf(question);
  const match = text.match(/held for\s+.+?\s+[—-]\s+(.+?)\s+\(/i);
  if (match?.[1]) return match[1].trim();
  const companyName = textOf(company);
  if (companyName && text.toLowerCase().startsWith(companyName.toLowerCase())) {
    return "";
  }
  return "";
}

export function needTitle(company: string, role: string): string {
  const name = textOf(company) || "Unknown";
  const title = textOf(role);
  return title ? `${name} · ${title}` : name;
}

export function isHiddenNeed(item: HiddenNeedInput, opts: { requireNeedsSai?: boolean } = {}): boolean {
  const id = textOf(item.id).toLowerCase();
  if (id.startsWith("resumewaketest-")) return true;
  if (opts.requireNeedsSai && item.needs_sai === false) return true;
  if (item.source === "backfill_parked") return true;
  return isParkedAmazonHold(item);
}

function dedupeKey(item: DedupeNeed): string {
  return [textOf(item.company).toLowerCase(), textOf(item.jobKey).toLowerCase(), textOf(item.ask).toLowerCase()].join("|");
}

export function dedupeNeeds<T extends DedupeNeed>(items: T[]): Array<T & { ids: string[] }> {
  const groups = new Map<string, T & { ids: string[] }>();
  for (const item of items) {
    const key = dedupeKey(item);
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { ...item, ids: item.ids?.length ? [...item.ids] : [item.id] });
      continue;
    }
    const ids = [...(existing.ids || [existing.id]), ...(item.ids || [item.id])];
    const newer = (item.updated_at || "") > (existing.updated_at || "") ? item : existing;
    groups.set(key, { ...newer, ids: [...new Set(ids)] });
  }
  return [...groups.values()];
}
