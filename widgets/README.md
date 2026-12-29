# JobBots widgets

Agent maintenance notes: [`AGENTS.md`](AGENTS.md). Glanceable JobBots metrics on iPhone, the Mac desktop, and the Mac menu bar. Both clients read the public dashboard API:

`https://jobbots-dashboard.vercel.app/api/metrics?range=7d`

No secrets or API keys are required.

## iPhone (Scriptable) — 3 steps

1. Install [Scriptable](https://scriptable.app/) from the App Store.
2. Create a new script, paste the contents of [`ios/jobbots-widget.js`](ios/jobbots-widget.js), and name it **JobBots**.
3. Long-press the Home Screen → **Edit** → **Add Widget** → **Scriptable**. Choose Small, Medium, or Large. Edit the widget, set **Script** to JobBots, and leave **When Interacting** as Open URL. Tapping the widget opens the live dashboard, or `/needs` when Needs You is above zero.

Optional Needs list: paste [`ios/jobbots-needs.js`](ios/jobbots-needs.js) into a second Scriptable script named **JobBots Needs**. Run it to see the open rows. Tapping a row opens that item on `/needs`. The page asks for `NEEDS_PAGE_SECRET` before it shows the rows.

Optional: set the widget **Parameter** to `7d`, `14d`, `30d`, or `all` (default `7d`).

Lock Screen: add a Scriptable widget, choose Rectangular or Inline, and point it at the same JobBots script.

If the network blips, the widget keeps showing the last successful snapshot and marks it **stale**.

## Mac desktop (automatic mirroring)

On macOS Sonoma or Sequoia, iPhone widgets can appear on the Mac desktop with no extra Mac install:

1. Keep the iPhone and Mac on the same Apple ID, with Wi-Fi and Bluetooth on.
2. On the Mac, open **System Settings → Desktop & Dock** and turn on **iPhone Widgets** (wording can vary slightly by macOS version).
3. Right-click the desktop → **Edit Widgets**, then add the JobBots Scriptable widget. It uses the same script and data as the iPhone.

The Mac shows the mirrored widget; Scriptable itself still runs on the iPhone.

## Mac menu bar (optional SwiftBar)

1. Install [SwiftBar](https://swiftbar.app/) (or [xbar](https://xbarapp.com/)).
2. Copy [`macos/jobbots.5m.sh`](macos/jobbots.5m.sh) into the SwiftBar plugin folder and make it executable:

```bash
chmod +x jobbots.5m.sh
```

3. Refresh SwiftBar. The menu bar shows `today · 7d` and, when needed, the open attention count. The dropdown lists latency, traction, recent jobs, and **Open dashboard**.

The plugin uses `curl` and `python3`, both included with macOS. The `.5m` in the filename tells SwiftBar to refresh every 5 minutes.
