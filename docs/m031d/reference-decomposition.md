# M031D — Reference decomposition (Phase A)

Source: `reference-a-2d-flow.jpg` (1080 × 2400, 2D energy flow) and
`reference-b-3d-scene.jpg` (1080 × 2400, 3D isometric scene).
Annotated geometry: `reference-a-annotated.png`.

Measurements are pixel-detected on the source (white-card segmentation + dark-text
row bands), then expressed as a percentage of the 1080 px width and 2400 px height
so they translate to any viewport. Values in brackets are the equivalent CSS pixels
at a 390 px wide viewport (scale 0.361).

## 1. Node geometry

| Node | Box (px) | Size | Centre | CSS @390 |
|---|---|---|---|---|
| PV | x 116–288, y 412–584 | 172 × 172 (**15.9 %** w, square) | **18.7 % / 20.8 %** | 62 × 62 at (73, 180) |
| Grid | x 788–960, y 412–584 | 172 × 172 | **80.9 % / 20.8 %** | 62 × 62 at (316, 180) |
| Battery | x 116–288, y 964–1136 | 172 × 172 | **18.7 % / 43.8 %** | 62 × 62 at (73, 379) |
| Load | x 788–960, y 964–1136 | 172 × 172 | **80.9 % / 43.8 %** | 62 × 62 at (316, 379) |
| Backup load | x 480–596, y 996–1112 | 116 × 116 | 49.8 % / 43.9 % | 42 × 42 |
| Inverter | x 465–620, y 685–860 | 155 × 175 | **50.0 % / 32.2 %** | 56 × 63 |

Derived spacing (the part that makes the composition work):

- Columns are mirror-symmetric about 49.8 % — left and right centres are exactly
  31.2 % away from the centre line.
- Vertical gaps are equal: card row 1 ends at 584, the inverter starts at 685 (**101 px**),
  the inverter ends at 860 and card row 2 starts at 964 (**104 px**). The inverter is
  optically centred in the gap, not on the page.
- Horizontal gaps are also equal: card edge 288 → inverter 465 (**177 px**) and
  inverter 620 → card 788 (**168 px**).
- Row pitch (row 1 centre → row 2 centre) is **552 px = 51 % of width**.

## 2. Value placement

| Element | Measurement |
|---|---|
| Power value | baseline band 614–646 px (row 1) and 1164–1196 px (row 2) |
| Offset from card | **30–35 px** below the card bottom (≈ 11 CSS px) |
| Alignment | left-aligned to the card's left edge |
| Size | 56 px bold ≈ **20 CSS px**, `kW` same size, tighter weight |
| SOC | inside the card, above the illustration, green (`92.0 %`) |
| Unavailable | `— —` (two em dashes), *not* `0` |

## 3. Typography hierarchy

1. Header device name — 44 px, semibold, centred (≈16 CSS px).
2. **Power value — 56 px bold** (the strongest element on screen).
3. Node label inside the card — 30 px regular, dark slate (≈11 CSS px).
4. SOC badge — 30 px medium, green.
5. Timestamp — 28 px, 55 % slate.
6. Section headings (`Sản lượng hôm nay`) — 40 px bold.
7. Secondary figures (kWh) — 42 px bold with 30 px unit.

Only three sizes really matter: value ≫ label > caption. That is why it reads instantly.

## 4. Illustration style

- **Flat front elevation**, no perspective, no gradients inside icons, no drop shadows.
- Two-tone fills only: a mid blue (`#4a7fc1`) and a light blue (`#a9c6e6`), plus white
  cut-outs for panel gaps; the battery adds one green (`#34b37a`) for SOC.
- Bold silhouette, ~4–7 px strokes at this scale, generous rounding (radius ≈ 22 % of
  the card, i.e. 38 px on a 172 px card).
- Icons fill ≈ 55 % of the card width; the label sits in the lower 25 %.
- Equipment is recognisable by **shape**, not by a glyph inside a circle.

## 5. Background and containers

- Vertical wash: `#dceef8` at the top → `#eaf4fa` mid → `#f1f7fb` at the flow's base.
  No borders, no grid, no texture.
- Cards: pure white, 2 px `#e8ecf1` border, radius 38 px (22 %), almost no shadow
  (a 2–3 % black blur only). They read as "tiles on soft paper".
- The flow area has **no container card of its own** — cards sit directly on the wash.
  This is the single biggest difference from an engineering dashboard.

## 6. Paths, particles, arrows

- Dotted line: square dashes ≈ 10 px on / 12 px off, 7 px thick, colour `#2f3436`.
- Routing: **orthogonal with rounded corners** (radius ≈ 40 px), never diagonal.
  PV leaves the card's right edge, runs ~40 px right, turns down, then enters the
  inverter horizontally.
- A single **amber dot** (26 px, `#f5b73e`) marks the *source* end of an active path.
- A **solid triangular arrowhead** (≈ 50 × 40 px) marks the *destination* end.
- Inactive path (grid `— —`): dots only, no particle, no arrowhead.
- Direction is therefore encoded twice: particle at the source, arrow at the destination.

## 7. Why the reference looks coherent

1. **One grid, two rows** — four identical square cards on a mirror-symmetric 3-column grid.
2. **Equal gaps** — 101/104 px vertical, 168/177 px horizontal; nothing feels accidental.
3. **One focal object** — the inverter is the only non-card element and sits at the exact centre.
4. **Type does the hierarchy** — cards are quiet, numbers are loud; no boxes inside boxes.
5. **Restrained palette** — one wash, one card white, one line colour, one accent.
6. **The diagram floats** — no outer card, no panel border, so negative space can breathe.
7. **Direction is redundant** — dot + arrow + topology, so no manual is needed.

## 8. Deliberate deviations for PinLab

| Reference | PinLab M031D | Reason |
|---|---|---|
| 5 nodes incl. backup load | **4 nodes** | `inverter-telemetry-v1` has no backup-load channel; drawing it would imply an unmetered topology. The asset exists in the kit for when the contract gains one. |
| Uniform dark paths | dark paths + **channel-coloured particles/arrows** | Keeps the reference line aesthetic while tying direction to the PinLab channel palette. |
| `2520-76460104PH` header | **Cergy Energy / site name** | Commercial label required; vendor + model stay on the device detail. |
| 3D/2D toggle | not shipped in the flow | Phase E is gated behind 2D approval. |
