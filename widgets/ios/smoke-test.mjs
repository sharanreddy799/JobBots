#!/usr/bin/env node
/**
 * Lightweight Scriptable mock runner for widgets/ios/jobbots-widget.js.
 * Verifies all five widget families plus offline cache fallback.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WIDGET_PATH = path.join(__dirname, "jobbots-widget.js");
const DASHBOARD_URL = "https://jobbots-dashboard.vercel.app";
const FAMILIES = ["small", "medium", "large", "accessoryRectangular", "accessoryInline"];

const SAMPLE_PAYLOAD = {
  updated_at_pt: "Dec 28, 2026, 3:04 PM PT",
  today_date_pt: "2026-12-28",
  range: "7d",
  kpis: {
    submitted_today: 12,
    skipped_today: 2,
    failed_today: 3,
    submitted_7d: 61,
    submitted_in_range: 61,
    median_latency_min: 65,
    median_detect_latency_min: 11.1,
    median_exact_post_latency_min: 64.9,
    open_attention_count: 6,
  },
  daily: [
    { date: "2026-12-22", label: "Dec 22", submitted: 14, skipped: 4, failed: 0, traction: 0 },
    { date: "2026-12-23", label: "Dec 23", submitted: 28, skipped: 6, failed: 0, traction: 0 },
    { date: "2026-12-24", label: "Dec 24", submitted: 0, skipped: 1, failed: 0, traction: 0 },
    { date: "2026-12-25", label: "Dec 25", submitted: 7, skipped: 2, failed: 0, traction: 0 },
    { date: "2026-12-26", label: "Dec 26", submitted: 0, skipped: 1, failed: 0, traction: 0 },
    { date: "2026-12-27", label: "Dec 27", submitted: 0, skipped: 0, failed: 1, traction: 2 },
    { date: "2026-12-28", label: "Dec 28", submitted: 12, skipped: 2, failed: 3, traction: 1 },
  ],
  applied_in_range: 61,
  traction_in_range: 3,
  recent_jobs: [
    {
      company: "Starbucks",
      title: "senior application developer, FinOps Platform",
      status: "submitted",
      submitted_pt: "Dec 28, 2:54 PM PT",
      updated_pt: "Dec 28, 2:55 PM PT",
      detected_pt: "Dec 28, 2:44 PM PT",
    },
    {
      company: "Frost Bank",
      title: "Software Engineer II - Financial Crimes",
      status: "submitted",
      submitted_pt: "Dec 28, 2:33 PM PT",
      updated_pt: "Dec 28, 2:33 PM PT",
      detected_pt: "Dec 28, 2:22 PM PT",
    },
    {
      company: "Clickhouse",
      title: "Sr. Software Engineer - Console Core API",
      status: "submitted",
      submitted_pt: "Dec 28, 1:32 PM PT",
      updated_pt: "Dec 28, 1:32 PM PT",
      detected_pt: "Dec 28, 1:23 PM PT",
    },
    {
      company: "Verkada",
      title: "Backend Engineer - Intercom",
      status: "held",
      submitted_pt: "",
      updated_pt: "Dec 28, 10:26 AM PT",
      detected_pt: "Dec 28, 10:19 AM PT",
    },
    {
      company: "Microsoft",
      title: "Senior Software Engineer",
      status: "failed",
      submitted_pt: "",
      updated_pt: "Dec 28, 7:19 AM PT",
      detected_pt: "Dec 28, 7:03 AM PT",
    },
  ],
  source: "live",
};

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}

class Color {
  constructor(hex, alpha = 1) {
    this.hex = hex;
    this.alpha = alpha;
  }
  static white() {
    return new Color("#ffffff");
  }
  static black() {
    return new Color("#000000");
  }
  static gray() {
    return new Color("#8e8e93");
  }
  static clear() {
    return new Color("#000000", 0);
  }
  static dynamic(light, dark) {
    return dark || light;
  }
}

class Font {
  constructor(name, size) {
    this.name = name;
    this.size = size;
  }
  static systemFont(size) {
    return new Font("system", size);
  }
  static boldSystemFont(size) {
    return new Font("bold", size);
  }
  static semiboldSystemFont(size) {
    return new Font("semibold", size);
  }
  static mediumSystemFont(size) {
    return new Font("medium", size);
  }
  static regularSystemFont(size) {
    return new Font("regular", size);
  }
  static lightSystemFont(size) {
    return new Font("light", size);
  }
  static thinSystemFont(size) {
    return new Font("thin", size);
  }
  static heavySystemFont(size) {
    return new Font("heavy", size);
  }
  static italicSystemFont(size) {
    return new Font("italic", size);
  }
  static ultraLightSystemFont(size) {
    return new Font("ultralight", size);
  }
  static blackSystemFont(size) {
    return new Font("black", size);
  }
}

class Size {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }
}

class Point {
  constructor(x, y) {
    this.x = x;
    this.y = y;
  }
}

class Rect {
  constructor(x, y, width, height) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
    this.origin = new Point(x, y);
    this.size = new Size(width, height);
  }
}

class Path {
  constructor() {
    this.ops = [];
  }
  addRoundedRect(rect, cornerWidth, cornerHeight) {
    this.ops.push({ type: "roundedRect", rect, cornerWidth, cornerHeight });
  }
  addRect(rect) {
    this.ops.push({ type: "rect", rect });
  }
  addEllipse(rect) {
    this.ops.push({ type: "ellipse", rect });
  }
  move(point) {
    this.ops.push({ type: "move", point });
  }
  addLine(point) {
    this.ops.push({ type: "line", point });
  }
  closeSubpath() {
    this.ops.push({ type: "close" });
  }
}

class DrawContext {
  constructor() {
    this.size = new Size(0, 0);
    this.opaque = false;
    this.respectScreenScale = false;
    this.ops = [];
    DrawContext.instances.push(this);
  }
  setFillColor(color) {
    this.ops.push({ type: "setFillColor", color });
  }
  setStrokeColor(color) {
    this.ops.push({ type: "setStrokeColor", color });
  }
  setLineWidth(width) {
    this.ops.push({ type: "setLineWidth", width });
  }
  fillRect(rect) {
    this.ops.push({ type: "fillRect", rect });
  }
  strokeRect(rect) {
    this.ops.push({ type: "strokeRect", rect });
  }
  fillEllipse(rect) {
    this.ops.push({ type: "fillEllipse", rect });
  }
  strokeEllipse(rect) {
    this.ops.push({ type: "strokeEllipse", rect });
  }
  addPath(path) {
    this.ops.push({ type: "addPath", path });
  }
  fillPath() {
    this.ops.push({ type: "fillPath" });
  }
  strokePath() {
    this.ops.push({ type: "strokePath" });
  }
  setFont(font) {
    this.ops.push({ type: "setFont", font });
  }
  setTextColor(color) {
    this.ops.push({ type: "setTextColor", color });
  }
  setTextAlignedLeft() {
    this.ops.push({ type: "alignLeft" });
  }
  setTextAlignedCenter() {
    this.ops.push({ type: "alignCenter" });
  }
  setTextAlignedRight() {
    this.ops.push({ type: "alignRight" });
  }
  drawText(text, point) {
    this.ops.push({ type: "drawText", text: String(text), point });
  }
  drawTextInRect(text, rect) {
    this.ops.push({ type: "drawTextInRect", text: String(text), rect });
  }
  drawImageAtPoint() {}
  drawImageInRect() {}
  getImage() {
    return { __drawContext: this, size: this.size };
  }
}
DrawContext.instances = [];

class WidgetText {
  constructor(text) {
    this.text = String(text);
    this.font = null;
    this.textColor = null;
    this.lineLimit = 0;
    this.minimumScaleFactor = 1;
  }
}

class WidgetImage {
  constructor(image) {
    this.image = image;
  }
}

class WidgetSpacer {
  constructor(length) {
    this.length = length;
  }
}

class WidgetStack {
  constructor() {
    this.children = [];
    this.backgroundColor = null;
    this.cornerRadius = 0;
    this.spacing = 0;
    this.size = null;
    this.url = null;
    this.layout = "horizontal";
  }
  addText(text) {
    const item = new WidgetText(text);
    this.children.push(item);
    return item;
  }
  addImage(image) {
    const item = new WidgetImage(image);
    this.children.push(item);
    return item;
  }
  addSpacer(length = null) {
    const item = new WidgetSpacer(length);
    this.children.push(item);
    return item;
  }
  addStack() {
    const stack = new WidgetStack();
    this.children.push(stack);
    return stack;
  }
  layoutHorizontally() {
    this.layout = "horizontal";
  }
  layoutVertically() {
    this.layout = "vertical";
  }
  setPadding() {}
  centerAlignContent() {}
  bottomAlignContent() {}
  topAlignContent() {}
  useDefaultPadding() {}
}

class ListWidget extends WidgetStack {
  constructor() {
    super();
    this.url = null;
    this.refreshAfterDate = null;
    this.backgroundColor = null;
  }
  async presentSmall() {}
  async presentMedium() {}
  async presentLarge() {}
  async presentAccessoryRectangular() {}
  async presentAccessoryInline() {}
}

function collectText(node, out = []) {
  if (!node) return out;
  if (node instanceof WidgetText) out.push(node.text);
  if (node instanceof DrawContext) {
    for (const op of node.ops) {
      if (op.text) out.push(op.text);
    }
  }
  if (node.image && node.image.__drawContext) {
    collectText(node.image.__drawContext, out);
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) collectText(child, out);
  }
  return out;
}

function createRuntime(options) {
  const files = new Map(options.files || []);
  const requests = [];
  let presented = null;
  let completed = false;

  const localFm = {
    documentsDirectory() {
      return "/docs";
    },
    libraryDirectory() {
      return "/library";
    },
    temporaryDirectory() {
      return "/tmp";
    },
    joinPath(a, b) {
      return `${String(a).replace(/\/$/, "")}/${String(b).replace(/^\//, "")}`;
    },
    fileExists(filePath) {
      return files.has(filePath);
    },
    readString(filePath) {
      if (!files.has(filePath)) throw new Error(`missing ${filePath}`);
      return files.get(filePath);
    },
    writeString(filePath, contents) {
      files.set(filePath, String(contents));
    },
    read(filePath) {
      return this.readString(filePath);
    },
    write(filePath, contents) {
      this.writeString(filePath, contents);
    },
  };

  class Request {
    constructor(url) {
      this.url = url;
      this.timeoutInterval = 60;
      this.headers = {};
      requests.push(this);
    }
    async loadJSON() {
      if (options.networkError) {
        throw new Error("network down");
      }
      if (typeof options.payload === "function") return options.payload(this.url);
      return options.payload ?? SAMPLE_PAYLOAD;
    }
    async loadString() {
      return JSON.stringify(await this.loadJSON());
    }
  }

  const Script = {
    setWidget(widget) {
      presented = widget;
    },
    complete() {
      completed = true;
    },
  };

  const sandbox = {
    ListWidget,
    DrawContext,
    Color,
    Font,
    Size,
    Point,
    Rect,
    Path,
    Request,
    FileManager: {
      local() {
        return localFm;
      },
      iCloud() {
        return localFm;
      },
    },
    Script,
    config: {
      runsInWidget: true,
      widgetFamily: options.family,
      runsInApp: false,
    },
    args: {
      widgetParameter: options.widgetParameter ?? "",
    },
    console,
    Date,
    JSON,
    Math,
    Number,
    String,
    Array,
    Object,
    Promise,
    Error,
    Boolean,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout,
    clearTimeout,
  };

  return {
    sandbox,
    files,
    requests,
    getPresented: () => presented,
    isCompleted: () => completed,
  };
}

async function waitForComplete(runtime, family) {
  const started = Date.now();
  while (!runtime.isCompleted()) {
    if (Date.now() - started > 4000) {
      fail(`${family}: Script.complete was not called`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function runWidget(options) {
  DrawContext.instances = [];
  const source = fs.readFileSync(WIDGET_PATH, "utf8");
  const runtime = createRuntime(options);
  const context = vm.createContext(runtime.sandbox);
  vm.runInContext(source, context, { timeout: 5000, filename: WIDGET_PATH });
  await waitForComplete(runtime, options.family);
  const widget = runtime.getPresented();
  assert(widget, `${options.family}: Script.setWidget was not called`);
  return { widget, runtime, texts: collectText(widget).join(" | ") };
}

async function main() {
  assert(fs.existsSync(WIDGET_PATH), `missing ${WIDGET_PATH}`);

  for (const family of FAMILIES) {
    const { widget, texts, runtime } = await runWidget({ family, payload: SAMPLE_PAYLOAD });
    assert(
      widget.url === DASHBOARD_URL + "/needs",
      `${family}: widget.url should open Needs when items are waiting`,
    );
    assert(runtime.requests.length >= 1, `${family}: expected a metrics request`);
    assert(
      String(runtime.requests[0].url).includes("/api/metrics?range=7d"),
      `${family}: default range should be 7d, got ${runtime.requests[0].url}`,
    );
    assert(texts.includes("12"), `${family}: expected today's submitted count`);
    if (family === "accessoryInline" || family === "accessoryRectangular") {
      assert(texts.includes("61"), `${family}: expected 7d total`);
      assert(/alert/i.test(texts) || texts.includes("6"), `${family}: expected attention summary`);
    } else {
      assert(texts.includes("61"), `${family}: expected 7d submitted total`);
    }
    if (family === "small" || family === "medium" || family === "large") {
      assert(/needs you/i.test(texts), `${family}: expected Needs You badge when attention > 0`);
    }
    if (family === "medium" || family === "large") {
      assert(/1h 05m/.test(texts), `${family}: expected formatted median latency 1h 05m`);
      assert(texts.includes("3"), `${family}: expected traction count`);
      assert(DrawContext.instances.length >= 1, `${family}: expected DrawContext chart`);
    }
    if (family === "medium" || family === "large") {
      const chart = DrawContext.instances[0];
      const labels = chart.ops.filter((op) => op.type === "drawTextInRect");
      const dots = chart.ops.filter((op) => op.type === "fillEllipse");
      assert(labels.length >= 7, `${family}: expected 7 day labels`);
      assert(dots.length >= 1, `${family}: expected traction dots`);
      const labelTop = Math.min(...labels.map((op) => op.rect.y));
      for (const dot of dots) {
        assert(
          dot.rect.y + dot.rect.height <= labelTop - 2,
          `${family}: traction dots must sit above day labels`,
        );
      }
    }
    if (family === "large") {
      assert(texts.includes("Starbucks"), "large: expected most recent company");
      assert(texts.includes("Frost Bank"), "large: expected second recent company");
      assert(texts.includes("Clickhouse"), "large: expected third recent company");
      assert(!texts.includes("Verkada"), "large: fourth recent job should be omitted to avoid clipping");
    }
    const cached = [...runtime.files.values()].some((value) => value.includes('"submitted_today":12') || value.includes('"submitted_today": 12'));
    assert(cached, `${family}: successful payload should be cached`);
  }

  const quiet = await runWidget({
    family: "small",
    payload: { ...SAMPLE_PAYLOAD, kpis: { ...SAMPLE_PAYLOAD.kpis, open_attention_count: 0 } },
  });
  assert(quiet.widget.url === DASHBOARD_URL, "widget.url should open the dashboard when nothing needs you");

  const ranged = await runWidget({
    family: "small",
    widgetParameter: "14d",
    payload: { ...SAMPLE_PAYLOAD, range: "14d", kpis: { ...SAMPLE_PAYLOAD.kpis, submitted_in_range: 90 } },
  });
  assert(
    String(ranged.runtime.requests[0].url).includes("range=14d"),
    "widgetParameter 14d should request range=14d",
  );

  const cachePathGuess = "/docs/jobbots-metrics-7d.json";
  const offlineFiles = [[cachePathGuess, JSON.stringify(SAMPLE_PAYLOAD)]];
  const offline = await runWidget({
    family: "medium",
    networkError: true,
    files: offlineFiles,
  });
  assert(offline.texts.includes("12"), "offline: cached today count should render");
  assert(offline.texts.includes("61"), "offline: cached 7d total should render");
  assert(/stale|cached|offline/i.test(offline.texts), "offline: expected a subtle stale indicator");

  const noCache = await runWidget({
    family: "small",
    networkError: true,
    files: [],
  });
  assert(noCache.texts.trim().length > 0, "offline without cache should still render a non-blank widget");

  console.log("smoke-test: all 5 families + offline cache fallback passed");
}

main().catch((error) => {
  console.error(`smoke-test failed: ${error.message}`);
  process.exit(1);
});
