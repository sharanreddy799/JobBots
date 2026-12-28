# JobBots dashboard design system

Visual source of truth for `dashboard/`. Read this before changing components or styles.

Adapted for this metrics UI from the Ramp analysis in [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) (`design-md/ramp/DESIGN.md`, DESIGN.md Pro). That file is a third-party analysis, not affiliated with Ramp.

## Surfaces and ink

| Token | Value | Use |
|---|---|---|
| Canvas | `#ffffff` | Page background, tables, inputs |
| Stone | `#f4f2f0` | Grouping panels and secondary surfaces |
| Hairline | `#d2cecb` | Rules, input borders, table lines |
| Card border | `#dfdddb` | 1px outline on stone panels |
| Ink | `#0c0a08` | Headlines, body, labels |
| Charcoal | `#1a1919` | Secondary actions |
| Lime | `#e4f222` | Primary action fill only |
| On lime | `#0c0a08` | Label on lime |

Keep the page light. Depth comes from stone against white and hairline outlines. Do not use drop shadows.

## Type

- One regular-weight grotesque. Prefer Inter as the open substitute for Lausanne. Weight 400 for headings and body.
- Hierarchy comes from size and ink/muted color, not bold.
- Metrics, counts, latency, and timestamps use `tabular-nums`.

## Actions and status

- Primary action (Refresh): lime fill, ink label, small radius. Not a pill.
- Secondary actions: charcoal fill or hairline outline.
- Status can use short text labels. Do not wrap every value in a colored pill.

## Guardrails

- No generic dark-slate or indigo glowing cards.
- No decorative gradients or glow blurs.
- No emoji icons.
- No pill-badge overload.
- No unnecessary uppercase eyebrows or filler copy.
- Do not use lime for body text, icons, or large backgrounds.
- Check this file before any component or style change.
