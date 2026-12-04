# Producto — Design System & Full Capture

Complete OpenPencil (`0.17.0`) design file for **Producto** (`design/producto.fig`), built directly from `app/globals.css`, `app/*.tsx`, `components/SmartCalendarApp.tsx`, and `lib/constants.ts` using synthetic fixture data only.

## Coverage Table

| Dimension | Inventory Count | `.fig` Count | Coverage | Notes |
|---|---|---|---|---|
| **Tokens** | 14 CSS vars + 5 semantic/provider colors + 17 dimension/type scale vars | 16 color vars (Light & Dark modes) + 17 dimension vars | 100% | `design/tokens.json` + `Producto / Colour` & `Producto / Dimension` |
| **Motion** | 0 `@keyframes`, 1 `prefers-reduced-motion` block (`app/globals.css:351`) | 1 reduced-motion entry on `Motion` page | 100% | `design/motion.json` |
| **Components** | 16 component sets | 16 component sets (`combineAsVariants`) | 100% | `Components` page, bound to variables |
| **Variants / States** | 41 variants/states | 41 component variants + 16 instance rows on `States` | 100% | `States` page uses live `createInstance()` |
| **Screens** | 14 screens | 28 screen frames (14 Light + 14 Dark) | 100% | `Screens` page built from component instances |
| **User Flows** | 7 flows | 7 flow rows with `createConnector()` edges | 100% | `Flows` page + `design/flows.json` + `design/prototype/index.html` |

## Lint Status

- `openpencil lint design/producto.fig --preset strict`: **0 errors**, 1245 warnings, 0 info.

## Files

- `design/producto.fig` — 6-page OpenPencil document (`Tokens`, `Motion`, `Components`, `States`, `Screens`, `Flows`)
- `design/inventory.md` — Code-backed inventory with `file:line` citations
- `design/tokens.json` — Extracted CSS custom properties (`:root` + `:root.dark`)
- `design/motion.json` — Extracted motion & `prefers-reduced-motion` metadata
- `design/fig.json` — Product metadata and semantic token role mapping
- `design/component-map.json` — Node IDs and source citations for all components, variants, screens, and flows
- `design/flows.json` — Clickable prototype link & journey definitions
- `design/prototype/` — Self-contained clickable HTML prototype (`index.html`, `manifest.json`, `screens/*.png`)
- `design/screenshots/` — 0.5× PNG exports of all 6 pages

## Regenerate

```sh
# 1. Extract CSS tokens & motion
python3 -I design/tools/extract_css_tokens.py . app/globals.css app

# 2. Build initial Tokens & Motion pages
python3 -I design/tools/build_fig.py .

# 3. Build Components, States, Screens (Light & Dark), Flows & component-map.json
node design/tools/build_full_fig.mjs

# 4. Strict lint
openpencil lint design/producto.fig --preset strict

# 5. Export 6 page PNGs
for p in Tokens Motion Components States Screens Flows; do
  openpencil export design/producto.fig -f png --page "$p" -s 0.5 -o "design/screenshots/$(echo "$p" | tr '[:upper:]' '[:lower:]').png"
done

# 6. Build clickable prototype
python3 -I design/tools/build_prototype.py .
```
