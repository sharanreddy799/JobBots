// JobBots Needs list for Scriptable.
// Reads the public metrics snapshot and opens the Needs page.
// No secrets. Answering happens on the page.

const DASHBOARD_URL = "https://jobbots-dashboard.vercel.app";
const METRICS_URL = "https://jobbots-dashboard.vercel.app/api/metrics?range=7d";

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
      Safari.open(DASHBOARD_URL + "/needs");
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
      Safari.open(DASHBOARD_URL + "/needs?id=" + id);
    };
    table.addRow(row);
  }

  await table.present();
}

async function main() {
  const items = await loadItems();
  await present(items);
  Script.complete();
}

main();
