#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const script = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "jobbots-needs.js"), "utf8");
const opened = [];
const rows = [];

class UITableRow {
  addText(title, subtitle) {
    this.title = title;
    this.subtitle = subtitle || "";
  }
}
class UITable {
  constructor() {
    this.rows = rows;
  }
  addRow(row) {
    rows.push(row);
  }
  async present() {}
}

const context = {
  Request: class {
    async loadJSON() {
      return {
        attention_items: [
          { id: "fx-essay-cloudflare", title: "Cloudflare: Required essay", summary: "Describe a systems problem." },
        ],
      };
    }
  },
  UITable,
  UITableRow,
  Safari: { open(url) { opened.push(url); } },
  Script: { complete() {} },
};

vm.runInNewContext(script.replace(/\nmain\(\);\s*$/, "\n"), context, { timeout: 2000 });
await context.main();
assert.equal(rows.length, 2);
assert.equal(rows[1].title, "Cloudflare: Required essay");
rows[1].onSelect();
assert.equal(opened[0], "https://jobbots-dashboard.vercel.app/needs?id=fx-essay-cloudflare");
console.log("needs-smoke-test: list opens the matching Needs row");
