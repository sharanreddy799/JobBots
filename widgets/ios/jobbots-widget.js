// JobBots live dashboard widget for Scriptable (iOS + macOS desktop mirroring).
// Data: https://jobbots-dashboard.vercel.app/api/metrics?range=7d
// No secrets. Optional widget parameter: 7d | 14d | 30d | all

const DASHBOARD_URL = "https://jobbots-dashboard.vercel.app";
const METRICS_BASE = "https://jobbots-dashboard.vercel.app/api/metrics";
const ALLOWED_RANGES = ["7d", "14d", "30d", "all"];
const CACHE_PREFIX = "jobbots-metrics-";

const COLORS = {
  bg: "#09090B",
  surface: "#111114",
  hairline: "#27272A",
  ink: "#FAFAFA",
  muted: "#A1A1AA",
  subtle: "#71717A",
  live: "#34D399",
  stale: "#FBBF24",
  attention: "#FB7185",
  attentionSoft: "#3F1D24",
  applied: "#818CF8",
  appliedDeep: "#6366F1",
  traction: "#34D399",
  failed: "#FB7185",
  held: "#FBBF24",
  skipped: "#A1A1AA",
};

function color(hex, alpha) {
  return alpha == null ? new Color(hex) : new Color(hex, alpha);
}

function parseRange(raw) {
  const value = String(raw || "")
    .trim()
    .toLowerCase();
  return ALLOWED_RANGES.indexOf(value) >= 0 ? value : "7d";
}

function rangeLabel(range) {
  return range === "all" ? "all" : range;
}

function metricsUrl(range) {
  return METRICS_BASE + "?range=" + encodeURIComponent(range);
}

function cachePath(range) {
  const fm = FileManager.local();
  return fm.joinPath(fm.documentsDirectory(), CACHE_PREFIX + range + ".json");
}

function readCache(range) {
  const fm = FileManager.local();
  const path = cachePath(range);
  if (!fm.fileExists(path)) return null;
  try {
    const parsed = JSON.parse(fm.readString(path));
    if (parsed && parsed.kpis) return parsed;
  } catch (e) {}
  return null;
}

function writeCache(range, payload) {
  try {
    const fm = FileManager.local();
    fm.writeString(cachePath(range), JSON.stringify(payload));
  } catch (e) {}
}

function isSnapshot(payload) {
  return Boolean(payload && payload.kpis && typeof payload.kpis === "object" && !payload.error);
}

async function fetchMetrics(range) {
  const req = new Request(metricsUrl(range));
  req.timeoutInterval = 12;
  req.headers = { Accept: "application/json" };
  const payload = await req.loadJSON();
  if (!isSnapshot(payload)) {
    throw new Error("invalid metrics payload");
  }
  writeCache(range, payload);
  return payload;
}

async function loadSnapshot(range) {
  try {
    const payload = await fetchMetrics(range);
    return { payload: payload, stale: false, missing: false };
  } catch (e) {
    const cached = readCache(range) || (range !== "7d" ? readCache("7d") : null);
    if (cached) return { payload: cached, stale: true, missing: false };
    return { payload: emptySnapshot(range), stale: true, missing: true };
  }
}

function emptySnapshot(range) {
  return {
    updated_at_pt: "",
    range: range,
    kpis: {
      submitted_today: 0,
      submitted_7d: 0,
      submitted_in_range: 0,
      median_latency_min: -1,
      median_detect_latency_min: -1,
      median_exact_post_latency_min: -1,
      open_attention_count: 0,
    },
    daily: [],
    traction_in_range: 0,
    recent_jobs: [],
  };
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function kpisOf(payload) {
  const k = (payload && payload.kpis) || {};
  return {
    today: num(k.submitted_today, 0),
    submitted7d: num(k.submitted_7d, 0),
    submittedRange: num(k.submitted_in_range, num(k.submitted_7d, 0)),
    attention: num(k.open_attention_count, 0),
    latency: pickLatency(k),
    traction: num(payload && payload.traction_in_range, 0),
  };
}

function pickLatency(kpis) {
  const primary = num(kpis.median_latency_min, -1);
  if (primary >= 0) return primary;
  const exact = num(kpis.median_exact_post_latency_min, -1);
  if (exact >= 0) return exact;
  const detect = num(kpis.median_detect_latency_min, -1);
  if (detect >= 0) return detect;
  return -1;
}

function formatLatency(minutes) {
  if (minutes == null || minutes < 0 || !Number.isFinite(Number(minutes))) return "—";
  const total = Math.max(0, Math.round(Number(minutes)));
  if (total < 60) return total + "m";
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  return hours + "h " + String(mins).padStart(2, "0") + "m";
}

function updatedClock(stamp) {
  const text = String(stamp || "");
  const match = text.match(/(\d{1,2}:\d{2}\s*[AP]M)/i);
  if (match) return match[1].replace(/\s+/, " ");
  if (text) return text;
  return "—";
}

function jobStamp(job) {
  return job.submitted_pt || job.updated_pt || job.detected_pt || "";
}

function shortStamp(stamp) {
  const text = String(stamp || "");
  const match = text.match(/(\d{1,2}:\d{2}\s*[AP]M)/i);
  if (match) return match[1].replace(/\s+/, " ");
  return text.replace(/\s*PT\s*$/i, "");
}

function statusColor(status) {
  const value = String(status || "").toLowerCase();
  if (value === "submitted") return COLORS.live;
  if (value === "failed") return COLORS.failed;
  if (value === "held") return COLORS.held;
  if (value === "skipped") return COLORS.skipped;
  return COLORS.applied;
}

function lastSevenDays(daily) {
  const rows = Array.isArray(daily) ? daily : [];
  return rows.slice(Math.max(0, rows.length - 7));
}

function compactSummary(payload, range) {
  const k = kpisOf(payload);
  const windowCount = range === "7d" ? k.submitted7d : k.submittedRange;
  return k.today + " today · " + windowCount + " (" + rangeLabel(range) + ") · " + k.attention + " alerts";
}

function drawChart(daily, width, height) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const days = lastSevenDays(daily);
  const count = Math.max(days.length, 1);
  const gap = 4;
  const labelH = 11;
  const tractionPad = 8;
  const plotBottom = height - labelH;
  const plotTop = tractionPad;
  const plotH = Math.max(8, plotBottom - plotTop);
  const barW = Math.max(4, (width - gap * (count - 1)) / count);
  const maxSubmitted = Math.max.apply(
    null,
    [1].concat(days.map(function (d) { return num(d.submitted, 0); })),
  );

  ctx.setFillColor(color(COLORS.surface));
  ctx.fillRect(new Rect(0, 0, width, height));

  for (let i = 0; i < days.length; i++) {
    const day = days[i] || {};
    const submitted = num(day.submitted, 0);
    const traction = num(day.traction, 0);
    const barH = submitted > 0
      ? Math.max(4, Math.round((submitted / maxSubmitted) * (plotH - 2)))
      : 2;
    const x = i * (barW + gap);
    const y = plotBottom - barH;

    ctx.setFillColor(color(submitted > 0 ? COLORS.applied : COLORS.hairline));
    const path = new Path();
    path.addRoundedRect(new Rect(x, y, barW, barH), 2, 2);
    ctx.addPath(path);
    ctx.fillPath();

    if (traction > 0) {
      const dot = 5;
      const dotY = submitted > 0 ? Math.max(1, y - dot - 4) : Math.max(1, plotTop - 1);
      ctx.setFillColor(color(COLORS.traction));
      ctx.fillEllipse(new Rect(x + barW / 2 - dot / 2, dotY, dot, dot));
    }

    ctx.setFont(Font.mediumSystemFont(8));
    ctx.setTextColor(color(COLORS.subtle));
    ctx.setTextAlignedCenter();
    const label = String(day.label || "").replace(/^[A-Za-z]+\s/, "");
    ctx.drawTextInRect(label, new Rect(x - 2, height - labelH, barW + 4, labelH));
  }

  return ctx.getImage();
}

function addChart(stack, daily, width, height) {
  const image = stack.addImage(drawChart(daily, width, height));
  image.imageSize = new Size(width, height);
  image.cornerRadius = 8;
  if (typeof image.applyFittingContentMode === "function") image.applyFittingContentMode();
  return image;
}

function needsUrl(payload) {
  const count = num(payload && payload.kpis && payload.kpis.open_attention_count, 0);
  return count > 0 ? DASHBOARD_URL + "/needs" : DASHBOARD_URL;
}

function styleWidget(widget, payload) {
  widget.backgroundColor = color(COLORS.bg);
  widget.url = needsUrl(payload);
  widget.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
}

function addText(stack, text, font, hex, limit) {
  const item = stack.addText(String(text));
  item.font = font;
  item.textColor = color(hex);
  if (limit) item.lineLimit = limit;
  item.minimumScaleFactor = 0.7;
  return item;
}

function addLiveRow(stack, payload, stale, missing) {
  const row = stack.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = 5;
  const dot = row.addStack();
  dot.size = new Size(7, 7);
  dot.cornerRadius = 4;
  dot.backgroundColor = color(stale ? COLORS.stale : COLORS.live);
  const label = missing ? "offline" : stale ? "stale · " + updatedClock(payload.updated_at_pt) : updatedClock(payload.updated_at_pt);
  addText(row, label, Font.mediumSystemFont(10), stale ? COLORS.stale : COLORS.muted, 1);
  return row;
}

function addNeedsYou(stack, count) {
  if (!(count > 0)) return null;
  const badge = stack.addStack();
  badge.layoutHorizontally();
  badge.centerAlignContent();
  badge.backgroundColor = color(COLORS.attentionSoft);
  badge.cornerRadius = 7;
  badge.setPadding(3, 7, 3, 7);
  addText(badge, "Needs You  " + count, Font.semiboldSystemFont(10), COLORS.attention, 1);
  return badge;
}

function addKpiCard(stack, value, caption, valueColor) {
  const card = stack.addStack();
  card.layoutVertically();
  card.backgroundColor = color(COLORS.surface);
  card.cornerRadius = 10;
  card.setPadding(6, 9, 6, 9);
  addText(card, String(value), Font.boldSystemFont(22), valueColor, 1);
  addText(card, caption, Font.mediumSystemFont(10), COLORS.muted, 1);
  return card;
}

function buildSmall(payload, range, stale, missing) {
  const widget = new ListWidget();
  styleWidget(widget, payload);
  widget.setPadding(12, 12, 12, 12);
  const k = kpisOf(payload);
  const windowCount = range === "7d" ? k.submitted7d : k.submittedRange;

  const header = widget.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  addText(header, "JOBBOTS", Font.semiboldSystemFont(10), COLORS.subtle, 1);
  header.addSpacer();
  addLiveRow(header, payload, stale, missing);

  widget.addSpacer(6);
  addText(widget, String(k.today), Font.boldSystemFont(32), COLORS.ink, 1);
  addText(widget, "today", Font.mediumSystemFont(11), COLORS.muted, 1);
  widget.addSpacer(4);
  addText(widget, windowCount + "  " + rangeLabel(range) + " submitted", Font.mediumSystemFont(12), COLORS.applied, 1);
  widget.addSpacer();
  if (k.attention > 0) addNeedsYou(widget, k.attention);
  else addText(widget, missing ? "Waiting for metrics" : "All clear", Font.mediumSystemFont(11), COLORS.subtle, 1);
  return widget;
}

function addMetricBlock(stack, label, value, valueColor) {
  addText(stack, label, Font.mediumSystemFont(9), COLORS.subtle, 1);
  addText(stack, value, Font.semiboldSystemFont(14), valueColor || COLORS.ink, 1);
}

function buildMedium(payload, range, stale, missing) {
  const widget = new ListWidget();
  styleWidget(widget, payload);
  widget.setPadding(11, 12, 11, 12);
  const k = kpisOf(payload);
  const windowCount = range === "7d" ? k.submitted7d : k.submittedRange;

  const header = widget.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  addText(header, "JOBBOTS", Font.semiboldSystemFont(10), COLORS.subtle, 1);
  header.addSpacer();
  addLiveRow(header, payload, stale, missing);

  widget.addSpacer(6);
  const body = widget.addStack();
  body.layoutHorizontally();
  body.centerAlignContent();
  body.spacing = 10;

  const left = body.addStack();
  left.layoutVertically();
  left.size = new Size(124, 0);
  addText(left, String(k.today), Font.boldSystemFont(28), COLORS.ink, 1);
  addText(left, "today", Font.mediumSystemFont(10), COLORS.muted, 1);
  left.addSpacer(4);
  addText(left, windowCount + "  (" + rangeLabel(range) + ")", Font.semiboldSystemFont(13), COLORS.applied, 1);
  left.addSpacer(6);
  if (k.attention > 0) addNeedsYou(left, k.attention);
  else addText(left, "All clear", Font.mediumSystemFont(10), COLORS.subtle, 1);

  const right = body.addStack();
  right.layoutVertically();
  addMetricBlock(right, "MEDIAN APPLY", formatLatency(k.latency), COLORS.ink);
  right.addSpacer(4);
  addMetricBlock(right, "TRACTION", String(k.traction), COLORS.traction);
  right.addSpacer(6);
  addChart(right, payload.daily, 148, 44);
  return widget;
}

function addJobRow(stack, job) {
  const row = stack.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = 7;
  row.backgroundColor = color(COLORS.surface);
  row.cornerRadius = 8;
  row.setPadding(4, 8, 4, 8);

  const dot = row.addStack();
  dot.size = new Size(6, 6);
  dot.cornerRadius = 3;
  dot.backgroundColor = color(statusColor(job.status));

  const text = row.addStack();
  text.layoutVertically();
  addText(text, job.company || "Unknown", Font.semiboldSystemFont(11), COLORS.ink, 1);
  addText(text, job.title || job.status || "", Font.regularSystemFont(9), COLORS.muted, 1);

  row.addSpacer();
  const meta = row.addStack();
  meta.layoutVertically();
  addText(meta, String(job.status || ""), Font.mediumSystemFont(10), statusColor(job.status), 1);
  addText(meta, shortStamp(jobStamp(job)), Font.regularSystemFont(9), COLORS.subtle, 1);
}

function buildLarge(payload, range, stale, missing) {
  const widget = new ListWidget();
  styleWidget(widget, payload);
  widget.setPadding(14, 14, 14, 14);
  const k = kpisOf(payload);
  const windowCount = range === "7d" ? k.submitted7d : k.submittedRange;

  const header = widget.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  addText(header, "JOBBOTS", Font.semiboldSystemFont(11), COLORS.subtle, 1);
  header.addSpacer();
  addLiveRow(header, payload, stale, missing);

  widget.addSpacer(8);
  const summary = widget.addStack();
  summary.layoutHorizontally();
  summary.centerAlignContent();
  summary.spacing = 8;

  addKpiCard(summary, k.today, "today", COLORS.ink);
  addKpiCard(summary, windowCount, rangeLabel(range) + " submitted", COLORS.applied);
  summary.addSpacer();

  const side = summary.addStack();
  side.layoutVertically();
  addMetricBlock(side, "MEDIAN APPLY", formatLatency(k.latency), COLORS.ink);
  side.addSpacer(3);
  const tractionRow = side.addStack();
  tractionRow.layoutHorizontally();
  tractionRow.centerAlignContent();
  tractionRow.spacing = 6;
  addText(tractionRow, "TRACTION", Font.mediumSystemFont(9), COLORS.subtle, 1);
  addText(tractionRow, String(k.traction), Font.semiboldSystemFont(13), COLORS.traction, 1);
  if (k.attention > 0) {
    side.addSpacer(4);
    addNeedsYou(side, k.attention);
  }

  widget.addSpacer(8);
  addChart(widget, payload.daily, 310, 54);
  widget.addSpacer(8);
  addText(widget, "RECENT", Font.semiboldSystemFont(10), COLORS.subtle, 1);
  widget.addSpacer(4);

  const jobs = Array.isArray(payload.recent_jobs) ? payload.recent_jobs.slice(0, 3) : [];
  if (!jobs.length) {
    addText(widget, missing ? "No cached jobs yet" : "No recent jobs", Font.mediumSystemFont(12), COLORS.muted, 1);
  } else {
    for (let i = 0; i < jobs.length; i++) {
      addJobRow(widget, jobs[i] || {});
      if (i < jobs.length - 1) widget.addSpacer(4);
    }
  }
  return widget;
}

function buildAccessoryRectangular(payload, range, stale, missing) {
  const widget = new ListWidget();
  widget.url = needsUrl(payload);
  widget.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
  addText(widget, "JobBots", Font.semiboldSystemFont(12), COLORS.ink, 1);
  addText(widget, compactSummary(payload, range), Font.mediumSystemFont(12), COLORS.ink, 2);
  if (stale) addText(widget, missing ? "offline" : "stale", Font.mediumSystemFont(10), COLORS.stale, 1);
  return widget;
}

function buildAccessoryInline(payload, range, stale) {
  const widget = new ListWidget();
  widget.url = needsUrl(payload);
  widget.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
  const summary = compactSummary(payload, range);
  addText(widget, stale ? summary + " · stale" : summary, Font.mediumSystemFont(12), COLORS.ink, 1);
  return widget;
}

function buildWidget(family, payload, range, stale, missing) {
  if (family === "small") return buildSmall(payload, range, stale, missing);
  if (family === "large") return buildLarge(payload, range, stale, missing);
  if (family === "accessoryRectangular") return buildAccessoryRectangular(payload, range, stale, missing);
  if (family === "accessoryInline") return buildAccessoryInline(payload, range, stale);
  return buildMedium(payload, range, stale, missing);
}

async function main() {
  const range = parseRange(typeof args !== "undefined" ? args.widgetParameter : "");
  const family = (typeof config !== "undefined" && config.widgetFamily) || "medium";
  let widget;
  try {
    const loaded = await loadSnapshot(range);
    widget = buildWidget(family, loaded.payload, range, loaded.stale, loaded.missing);
  } catch (e) {
    widget = buildWidget(family, emptySnapshot(range), range, true, true);
  }

  if (typeof config !== "undefined" && config.runsInWidget) {
    Script.setWidget(widget);
  } else {
    Script.setWidget(widget);
    if (family === "small") await widget.presentSmall();
    else if (family === "large") await widget.presentLarge();
    else if (family === "accessoryRectangular") await widget.presentAccessoryRectangular();
    else if (family === "accessoryInline") await widget.presentAccessoryInline();
    else await widget.presentMedium();
  }
  Script.complete();
}

main();
