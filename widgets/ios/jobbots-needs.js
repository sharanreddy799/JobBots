// JobBots Needs for Scriptable.
// Home Screen widget and in-app list. No secrets. Answering happens on /needs.

const DASHBOARD_URL = "https://jobbots-dashboard.vercel.app";
const METRICS_URL = "https://jobbots-dashboard.vercel.app/api/metrics?range=7d";
const NEEDS_URL = DASHBOARD_URL + "/needs";

function clip(text, max) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  if (value.length <= max) return value;
  return value.slice(0, max - 1) + "…";
}

async function loadItems() {
  const req = new Request(METRICS_URL);
  req.timeoutInterval = 12;
  const payload = await req.loadJSON();
  return Array.isArray(payload.attention_items) ? payload.attention_items : [];
}

function addLine(stack, text, font, hex) {
  const line = stack.addText(String(text));
  line.font = font;
  line.textColor = new Color(hex);
  line.lineLimit = 1;
  return line;
}

function buildWidget(items, family) {
  const widget = new ListWidget();
  widget.backgroundColor = new Color("#09090B");
  widget.url = NEEDS_URL;
  widget.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
  widget.setPadding(12, 14, 12, 14);

  addLine(widget, "NEEDS YOU", Font.semiboldSystemFont(11), "#A1A1AA");
  addLine(widget, items.length ? String(items.length) + " open" : "Nothing needs you", Font.boldSystemFont(22), "#FAFAFA");

  const limit = family === "small" ? 0 : family === "large" ? 6 : 3;
  for (let i = 0; i < Math.min(limit, items.length); i++) {
    const item = items[i] || {};
    widget.addSpacer(6);
    addLine(widget, clip(item.title || "Need", 36), Font.semiboldSystemFont(13), "#FAFAFA");
    if (family === "large") {
      addLine(widget, clip(item.summary || "", 48), Font.systemFont(11), "#A1A1AA");
    }
  }
  return widget;
}

async function present(items) {
  const table = new UITable();
  table.showSeparators = true;

  const header = new UITableRow();
  header.isHeader = true;
  header.height = 44;
  header.addText("Needs you", items.length ? items.length + " open" : "Nothing needs you");
  table.addRow(header);

  if (!items.length) {
    const empty = new UITableRow();
    empty.height = 52;
    empty.addText("Open Needs page");
    empty.onSelect = function () {
      Safari.open(NEEDS_URL);
    };
    table.addRow(empty);
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i] || {};
    const row = new UITableRow();
    row.height = 78;
    const cell = row.addText(clip(item.title || "Need", 42), clip(item.summary || "", 90));
    cell.titleFont = Font.semiboldSystemFont(16);
    cell.subtitleFont = Font.systemFont(13);
    cell.subtitleColor = Color.gray();
    row.onSelect = function () {
      const id = encodeURIComponent(item.id || "");
      Safari.open(NEEDS_URL + "?id=" + id);
    };
    table.addRow(row);
  }

  await table.present();
}

async function main() {
  let items = [];
  try {
    items = await loadItems();
  } catch (e) {
    items = [];
  }

  if (typeof config !== "undefined" && config.runsInWidget) {
    const family = config.widgetFamily || "medium";
    Script.setWidget(buildWidget(items, family));
  } else {
    await present(items);
  }
  Script.complete();
}

main();
