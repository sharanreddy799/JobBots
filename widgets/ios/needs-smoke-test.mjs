#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const script = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "jobbots-needs.js"), "utf8");
const source = script.replace(/\nmain\(\);\s*$/, "\n");

function baseContext(extra) {
  return {
    Request: class {
      async loadJSON() {
        return {
          attention_items: [
            { id: "fx-essay-cloudflare", title: "Cloudflare: Required essay", summary: "Describe a systems problem." },
          ],
        };
      }
    },
    Safari: { open() {} },
    Script: { complete() {}, setWidget(widget) { this.widget = widget; } },
    Font: {
      semiboldSystemFont() { return "semibold"; },
      systemFont() { return "system"; },
      boldSystemFont() { return "bold"; },
    },
    Color: class {
      constructor(hex) { this.hex = hex; }
      static gray() { return "gray"; }
    },
    ...extra,
  };
}

const opened = [];
const rows = [];
class UITableRow {
  addText(title, subtitle) {
    this.title = title;
    this.subtitle = subtitle || "";
    return this;
  }
}
class UITable {
  addRow(row) { rows.push(row); }
  async present() {}
}

const app = baseContext({
  UITable,
  UITableRow,
  Safari: { open(url) { opened.push(url); } },
});
vm.runInNewContext(source, app, { timeout: 2000 });
await app.main();
assert.equal(rows.length, 2);
assert.equal(rows[1].title, "Cloudflare: Required essay");
assert.equal(rows[1].height, 78);
rows[1].onSelect();
assert.equal(opened[0], "https://jobbots-dashboard.vercel.app/needs?id=fx-essay-cloudflare");

class ListWidget {
  constructor() { this.texts = []; }
  setPadding() {}
  addSpacer() {}
  addText(text) {
    this.texts.push(String(text));
    return {};
  }
}
const widgetRun = baseContext({
  config: { runsInWidget: true, widgetFamily: "medium" },
  ListWidget,
});
vm.runInNewContext(source, widgetRun, { timeout: 2000 });
await widgetRun.main();
assert.equal(widgetRun.Script.widget.url, "https://jobbots-dashboard.vercel.app/needs");
assert.ok(widgetRun.Script.widget.texts.includes("1 open"));
assert.ok(widgetRun.Script.widget.texts.includes("Cloudflare: Required essay"));

console.log("needs-smoke-test: list and home screen widget both render");
