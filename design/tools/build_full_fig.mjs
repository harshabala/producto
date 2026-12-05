import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const figPath = path.join(repo, 'design/producto.fig');
const tokensJson = JSON.parse(fs.readFileSync(path.join(repo, 'design/tokens.json'), 'utf8'));
const mapOutPath = path.join(repo, 'design/component-map.json');

const colorModes = {};
for (const [name, tok] of Object.entries(tokensJson.tokens || {})) {
  if (tok.$type !== 'color') continue;
  const clean = name.replace(/^--/, '');
  const darkVal = tok.$extensions?.modes?.[':root.dark'];
  if (typeof tok.$value === 'string' && tok.$value.startsWith('#')) {
    colorModes[clean] = {
      light: tok.$value,
      dark: typeof darkVal === 'string' && darkVal.startsWith('#') ? darkVal : tok.$value,
    };
  }
}

const floatSpecs = [
  ['space/1', 4],
  ['space/2', 8],
  ['space/2_5', 10],
  ['space/3', 12],
  ['space/3_5', 14],
  ['space/4', 16],
  ['space/6', 24],
  ['radius/xs', 6],
  ['radius/sm', 10],
  ['radius/md', 14],
  ['radius/full', 999],
  ['text/xs', 12],
  ['text/sm', 13],
  ['text/base', 14],
  ['text/md', 16],
  ['text/lg', 20],
  ['text/xl', 24],
];

const pluginScript = String.raw`
const COLOR_MODES = __COLOR_MODES__;
const FLOAT_SPECS = __FLOAT_SPECS__;

await figma.loadFontAsync({ family: "Inter", style: "Regular" });
await figma.loadFontAsync({ family: "Inter", style: "Medium" });
await figma.loadFontAsync({ family: "Inter", style: "Semi Bold" });
await figma.loadFontAsync({ family: "Inter", style: "Bold" }).catch(() => {});

function parseHex(h) {
  const s = (h || "#0f172a").replace("#", "");
  const full = s.length === 3 ? s.split("").map(x => x + x).join("") : s.slice(0, 6);
  return {
    r: parseInt(full.slice(0, 2), 16) / 255,
    g: parseInt(full.slice(2, 4), 16) / 255,
    b: parseInt(full.slice(4, 6), 16) / 255,
  };
}

const cols = await figma.variables.getLocalVariableCollectionsAsync();
const col = cols.find(c => c.name === "Producto / Colour") || cols[0];
let lightModeId = col.modes.find(m => m.name.toLowerCase() === "light")?.modeId || col.modes[0].modeId;
if (col.modes[0].name !== "Light") {
  try { col.renameMode(lightModeId, "Light"); } catch {}
}
let darkModeId = col.modes.find(m => m.name.toLowerCase() === "dark")?.modeId;
if (!darkModeId) {
  try { darkModeId = col.addMode("Dark"); } catch { darkModeId = lightModeId; }
}

const dimCol = cols.find(c => c.name === "Producto / Dimension") || col;
const dimModeId = dimCol.modes[0].modeId;

let allVars = await figma.variables.getLocalVariablesAsync();
const varByName = new Map(allVars.map(v => [v.name, v]));

// Ensure all CSS color tokens have Light & Dark values
for (const [name, pair] of Object.entries(COLOR_MODES)) {
  let v = varByName.get(name);
  if (!v) {
    v = figma.variables.createVariable(name, col, "COLOR");
    varByName.set(name, v);
  }
  const lc = parseHex(pair.light);
  const dc = parseHex(pair.dark);
  v.setValueForMode(lightModeId, { ...lc, a: 1 });
  if (darkModeId !== lightModeId) v.setValueForMode(darkModeId, { ...dc, a: 1 });
}

// Add provider & semantic accent colors from lib/constants.ts & app/globals.css
const extraColors = [
  ["provider-google", "#0f766e", "#2dd4bf"],
  ["provider-outlook", "#1d4ed8", "#3b82f6"],
  ["provider-icloud", "#7c3aed", "#a78bfa"],
  ["chat-user", "#2563eb", "#3b82f6"],
  ["conflict-warn", "#f59e0b", "#fbbf24"],
];
for (const [name, lightHex, darkHex] of extraColors) {
  let v = varByName.get(name);
  if (!v) {
    v = figma.variables.createVariable(name, col, "COLOR");
    varByName.set(name, v);
  }
  v.setValueForMode(lightModeId, { ...parseHex(lightHex), a: 1 });
  if (darkModeId !== lightModeId) v.setValueForMode(darkModeId, { ...parseHex(darkHex), a: 1 });
}

for (const [name, val] of FLOAT_SPECS) {
  if (!varByName.has(name)) {
    const v = figma.variables.createVariable(name, dimCol, "FLOAT");
    v.setValueForMode(dimModeId, val);
    varByName.set(name, v);
  }
}

const V = (names) => {
  for (const n of (Array.isArray(names) ? names : [names])) {
    if (varByName.has(n)) return varByName.get(n);
  }
  return null;
};

const bindPaint = (node, prop, varNames, fallbackHex = "#ffffff", opacity = 1) => {
  const v = V(varNames);
  let paint = { type: "SOLID", color: parseHex(fallbackHex), opacity };
  if (v) paint = figma.variables.setBoundVariableForPaint(paint, "color", v);
  node[prop] = [paint];
};

const bindFloat = (node, field, varNames, fallbackVal) => {
  if (fallbackVal !== undefined) node[field] = fallbackVal;
  const v = V(varNames);
  if (v) {
    try { node.setBoundVariable(field, v); } catch {}
  }
};

function getOrReplacePage(name) {
  let p = figma.root.children.find(c => c.name === name);
  if (p) {
    for (const ch of [...p.children]) {
      try { ch.remove(); } catch {}
    }
  } else {
    p = figma.createPage();
    p.name = name;
  }
  return p;
}

for (const pn of ["Components", "States", "Screens", "Flows"]) {
  getOrReplacePage(pn);
}

function makeText(str, sizeVar, fallbackSize, colorVars, fallbackHex, weight = "Regular", maxW = null) {
  const t = figma.createText();
  t.fontName = { family: "Inter", style: weight };
  t.characters = String(str);
  bindFloat(t, "fontSize", sizeVar, fallbackSize);
  bindPaint(t, "fills", colorVars, fallbackHex);
  if (maxW) {
    t.textAutoResize = "HEIGHT";
    t.resize(maxW, Math.max(18, fallbackSize * 1.4));
  }
  return t;
}

function makeAutoFrame(name, dir = "VERTICAL", gapVar = ["space/2"], gapFallback = 8, padVar = ["space/3"], padFallback = 12) {
  const f = figma.createFrame();
  f.name = name;
  f.layoutMode = dir;
  f.primaryAxisSizingMode = "AUTO";
  f.counterAxisSizingMode = "AUTO";
  bindFloat(f, "itemSpacing", gapVar, gapFallback);
  bindFloat(f, "paddingTop", padVar, padFallback);
  bindFloat(f, "paddingBottom", padVar, padFallback);
  bindFloat(f, "paddingLeft", padVar, padFallback);
  bindFloat(f, "paddingRight", padVar, padFallback);
  f.fills = [];
  return f;
}

// ---------- 1. COMPONENTS PAGE (16 Component Sets, 41 Variants) ----------
const compPage = getOrReplacePage("Components");
await figma.setCurrentPageAsync(compPage);

const COMP_DEFS = [
  { name: "Button", source: "app/globals.css:142-161,components/SmartCalendarApp.tsx:703,850,891,916,949", desc: "Primary accent, secondary outline, focus, disabled & busy states",
    variants: [
      { label: "Variant=Primary, State=Default", w: 148, h: 38, bg: ["accent"], bgHex: "#0f766e", fg: ["on-accent"], fgHex: "#ffffff", text: "Confirm & Create" },
      { label: "Variant=Primary, State=Focus", w: 148, h: 38, bg: ["accent"], bgHex: "#0f766e", fg: ["on-accent"], fgHex: "#ffffff", stroke: ["text"], strokeHex: "#0f172a", sw: 3, text: "Create Plan" },
      { label: "Variant=Primary, State=Disabled", w: 148, h: 38, bg: ["accent"], bgHex: "#0f766e", fg: ["on-accent"], fgHex: "#ffffff", text: "Create Plan", op: 0.7 },
      { label: "Variant=Primary, State=Busy", w: 148, h: 38, bg: ["accent"], bgHex: "#0f766e", fg: ["on-accent"], fgHex: "#ffffff", text: "Working...", op: 0.7 },
      { label: "Variant=Secondary, State=Default", w: 148, h: 38, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Dark mode" },
      { label: "Variant=Secondary, State=Disabled", w: 148, h: 38, bg: ["panel"], bgHex: "#ffffff", fg: ["muted"], fgHex: "#4b5563", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Disconnect", op: 0.7 },
    ]
  },
  { name: "Text Input", source: "app/globals.css:132-140,components/SmartCalendarApp.tsx:623,632,644,795,804,813", desc: "Text, password, email & URL inputs",
    variants: [
      { label: "State=Empty", w: 240, h: 38, bg: ["panel"], bgHex: "#ffffff", fg: ["muted"], fgHex: "#4b5563", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Paste API key" },
      { label: "State=Filled", w: 240, h: 38, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "gpt-4o-mini" },
      { label: "State=Focus", w: 240, h: 38, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["accent"], strokeHex: "#0f766e", sw: 3, text: "alex@example.com" },
    ]
  },
  { name: "Textarea Composer", source: "app/globals.css:132-140,222-225,components/SmartCalendarApp.tsx:932-945", desc: "Natural language scheduling prompt textarea",
    variants: [
      { label: "State=Empty", w: 340, h: 72, bg: ["panel"], bgHex: "#ffffff", fg: ["muted"], fgHex: "#4b5563", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Tell your calendar what to schedule..." },
      { label: "State=Filled", w: 340, h: 72, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Block 6-7 PM tomorrow for badminton" },
      { label: "State=Focus", w: 340, h: 72, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["accent"], strokeHex: "#0f766e", sw: 3, text: "Schedule team sync Friday 10 AM" },
    ]
  },
  { name: "Select Dropdown", source: "app/globals.css:132-140,components/SmartCalendarApp.tsx:608,721,773", desc: "LLM provider & calendar selector dropdown",
    variants: [
      { label: "State=Default", w: 240, h: 38, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "OpenAI  ▾" },
      { label: "State=Focus", w: 240, h: 38, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["accent"], strokeHex: "#0f766e", sw: 3, text: "Ollama (Local)  ▾" },
      { label: "State=Disabled", w: 240, h: 38, bg: ["panel-muted"], bgHex: "#eef3f9", fg: ["muted"], fgHex: "#4b5563", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Configured Calendar  ▾", op: 0.7 },
    ]
  },
  { name: "Checkbox", source: "app/globals.css:119-123,components/SmartCalendarApp.tsx:673,689,751", desc: "Ollama backup toggle & calendar provider filter",
    variants: [
      { label: "State=Checked", w: 240, h: 32, bg: ["panel-muted"], bgHex: "#eef3f9", fg: ["text"], fgHex: "#0f172a", stroke: ["accent"], strokeHex: "#0f766e", sw: 1, text: "[✓]  Google Calendar" },
      { label: "State=Unchecked", w: 240, h: 32, bg: ["panel-muted"], bgHex: "#eef3f9", fg: ["muted"], fgHex: "#4b5563", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "[ ]  Enable Ollama backup" },
    ]
  },
  { name: "File Input", source: "components/SmartCalendarApp.tsx:833-840", desc: "Image to Event file picker",
    variants: [
      { label: "State=Default", w: 260, h: 40, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Choose File  |  invite-poster.png" },
      { label: "State=Disabled", w: 260, h: 40, bg: ["panel-muted"], bgHex: "#eef3f9", fg: ["muted"], fgHex: "#4b5563", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Choose File  |  Processing...", op: 0.7 },
    ]
  },
  { name: "Status Chip", source: "app/globals.css:95-111,components/SmartCalendarApp.tsx:696,758", desc: "Provider connection status badge",
    variants: [
      { label: "State=Connected", w: 120, h: 28, bg: ["panel"], bgHex: "#ffffff", fg: ["ok"], fgHex: "#0f766e", stroke: ["ok"], strokeHex: "#0f766e", sw: 1, radius: ["radius/full"], rFallback: 999, text: "Connected" },
      { label: "State=Disconnected", w: 120, h: 28, bg: ["panel"], bgHex: "#ffffff", fg: ["warn"], fgHex: "#b45309", stroke: ["warn"], strokeHex: "#b45309", sw: 1, radius: ["radius/full"], rFallback: 999, text: "Not connected" },
    ]
  },
  { name: "Panel Card", source: "app/globals.css:65-77,components/SmartCalendarApp.tsx:604,682,833", desc: "Left sidebar section card container",
    variants: [
      { label: "Section=Model", w: 280, h: 72, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, radius: ["radius/md"], rFallback: 14, text: "Model Integration\nProvider: OpenAI · gpt-4o-mini" },
      { label: "Section=Services", w: 280, h: 72, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, radius: ["radius/md"], rFallback: 14, text: "Calendar Services\nGoogle · Outlook · iCloud" },
      { label: "Section=Image", w: 280, h: 72, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, radius: ["radius/md"], rFallback: 14, text: "Image to Event\nUpload posters, invites, tickets" },
    ]
  },
  { name: "Provider Card", source: "app/globals.css:79-93,components/SmartCalendarApp.tsx:686,748", desc: "Per-provider connection & calendar selection card",
    variants: [
      { label: "State=Disconnected", w: 280, h: 68, bg: ["panel-muted"], bgHex: "#eef3f9", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Google Calendar  [Not connected]\n[Connect]" },
      { label: "State=Connected", w: 280, h: 76, bg: ["panel-muted"], bgHex: "#eef3f9", fg: ["text"], fgHex: "#0f172a", stroke: ["ok"], strokeHex: "#0f766e", sw: 1, text: "Google Calendar  [Connected]\nCalendar: Primary  ·  alex@example.com" },
      { label: "State=Error", w: 280, h: 76, bg: ["panel-muted"], bgHex: "#eef3f9", fg: ["error"], fgHex: "#b91c1c", stroke: ["error"], strokeHex: "#b91c1c", sw: 1, text: "Outlook Calendar  [Not connected]\nOAuth session expired. Try again." },
    ]
  },
  { name: "Chat Row", source: "app/globals.css:192-215,components/SmartCalendarApp.tsx:860-865", desc: "Conversation message row for You & Planner",
    variants: [
      { label: "Role=User", w: 340, h: 56, bg: ["panel-muted"], bgHex: "#eef3f9", fg: ["text"], fgHex: "#0f172a", stroke: ["chat-user"], strokeHex: "#2563eb", sw: 2, text: "You: Block 6-7 PM tomorrow for badminton" },
      { label: "Role=Assistant", w: 340, h: 64, bg: ["panel-muted"], bgHex: "#eef3f9", fg: ["text"], fgHex: "#0f172a", stroke: ["provider-google"], strokeHex: "#0f766e", sw: 2, text: "Planner: Drafted 1 event: Badminton (6:00 PM)\nModel: openai" },
    ]
  },
  { name: "Chat Log", source: "app/globals.css:180-190,components/SmartCalendarApp.tsx:858-869", desc: "Scrollable conversation log region",
    variants: [
      { label: "State=Empty", w: 360, h: 68, bg: ["panel"], bgHex: "#ffffff", fg: ["muted"], fgHex: "#4b5563", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, radius: ["radius/md"], rFallback: 14, text: "Example: \"For the next 6 days, block 6-7 PM for badminton.\"" },
      { label: "State=Populated", w: 360, h: 76, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, radius: ["radius/md"], rFallback: 14, text: "You: Block 6-7 PM for badminton\nPlanner: Ready to confirm 1 event." },
    ]
  },
  { name: "Plan Card", source: "app/globals.css:227-245,components/SmartCalendarApp.tsx:872-898", desc: "Pending draft confirmation card before writing to calendars",
    variants: [
      { label: "State=Ready", w: 360, h: 96, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, radius: ["radius/md"], rFallback: 14, text: "Ready to Confirm\n• Badminton · Thu 6:00 PM – 7:00 PM\n[Confirm & Create]   [Dismiss]" },
    ]
  },
  { name: "Conflict Card", source: "app/globals.css:298-300,components/SmartCalendarApp.tsx:902-926", desc: "Amber-bordered overlap resolution card",
    variants: [
      { label: "State=Detected", w: 360, h: 96, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["conflict-warn"], strokeHex: "#f59e0b", sw: 2, radius: ["radius/md"], rFallback: 14, text: "Conflicts Detected · 1 overlap(s)\nBadminton overlaps with Team Sync\n[Skip Conflicts]  [Force Create]  [Dismiss]" },
    ]
  },
  { name: "Alert Banner", source: "app/globals.css:302-305,components/SmartCalendarApp.tsx:929", desc: "Assertive error alert above composer",
    variants: [
      { label: "State=Error", w: 360, h: 44, bg: ["panel"], bgHex: "#ffffff", fg: ["error"], fgHex: "#b91c1c", stroke: ["error"], strokeHex: "#b91c1c", sw: 1, text: "Failed to connect Google: access was denied" },
    ]
  },
  { name: "Calendar Card", source: "app/globals.css:228,254-287,components/SmartCalendarApp.tsx:954-983", desc: "Unified FullCalendar view in Week, Month & Day modes",
    variants: [
      { label: "View=Week", w: 360, h: 96, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, radius: ["radius/md"], rFallback: 14, text: "Unified Calendar View · [Week] Month Day\nThu 10:00 AM Team Sync (Google) · 6:00 PM Badminton" },
      { label: "View=Month", w: 360, h: 96, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, radius: ["radius/md"], rFallback: 14, text: "Unified Calendar View · Week [Month] Day\nMonthly grid · 4 scheduled events" },
      { label: "View=Day", w: 360, h: 96, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, radius: ["radius/md"], rFallback: 14, text: "Unified Calendar View · Week Month [Day]\nToday · 10:00 AM Team Sync · 6:00 PM Badminton" },
    ]
  },
  { name: "Upcoming Events List", source: "app/globals.css:344-349,components/SmartCalendarApp.tsx:984-992", desc: "Accessible text list of upcoming events below FullCalendar",
    variants: [
      { label: "State=Populated", w: 360, h: 68, bg: ["panel"], bgHex: "#ffffff", fg: ["text"], fgHex: "#0f172a", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Upcoming events (text list)\n• Thu 6:00 PM – 7:00 PM Badminton (Google Calendar)" },
      { label: "State=Empty", w: 360, h: 56, bg: ["panel"], bgHex: "#ffffff", fg: ["muted"], fgHex: "#4b5563", stroke: ["border"], strokeHex: "#d1dbe8", sw: 1, text: "Upcoming events (text list)\n• No upcoming events loaded." },
    ]
  },
];

const setByName = {};
let cy = 120;
const pageHeader = makeAutoFrame("Components Header", "VERTICAL", ["space/1"], 4, ["space/4"], 16);
pageHeader.x = 40; pageHeader.y = 24;
pageHeader.appendChild(makeText("Producto — Components (16 component sets, 41 variants)", ["text/xl"], 24, ["text"], "#0f172a", "Bold"));
pageHeader.appendChild(makeText("Every variant and state combined via combineAsVariants; fills, strokes, text & dimensions bound to Producto tokens.", ["text/sm"], 13, ["muted"], "#4b5563"));
compPage.appendChild(pageHeader);

for (const def of COMP_DEFS) {
  const created = [];
  let maxH = 0;
  for (const v of def.variants) {
    const c = figma.createComponent();
    c.name = v.label;
    c.description = "Source: " + def.source + " — " + def.desc;
    c.resize(v.w, v.h);
    c.layoutMode = "VERTICAL";
    c.primaryAxisAlignItems = "CENTER";
    c.counterAxisAlignItems = "CENTER";
    bindFloat(c, "cornerRadius", v.radius || ["radius/sm"], v.rFallback ?? 10);
    bindFloat(c, "paddingLeft", ["space/3"], 12);
    bindFloat(c, "paddingRight", ["space/3"], 12);
    bindFloat(c, "paddingTop", ["space/2"], 8);
    bindFloat(c, "paddingBottom", ["space/2"], 8);
    bindPaint(c, "fills", v.bg, v.bgHex, v.op ?? 1);
    if (v.stroke) {
      bindPaint(c, "strokes", v.stroke, v.strokeHex, 1);
      c.strokeWeight = v.sw || 1;
    }
    const label = makeText(v.text, ["text/xs"], 12, v.fg, v.fgHex, "Medium", v.w - 24);
    label.textAlignHorizontal = "CENTER";
    c.appendChild(label);
    compPage.appendChild(c);
    created.push(c);
    if (v.h > maxH) maxH = v.h;
  }
  const compSet = figma.combineAsVariants(created, compPage);
  compSet.name = def.name;
  compSet.description = "Source: " + def.source + " — " + def.desc;
  compSet.x = 40;
  compSet.y = cy;
  compSet.layoutMode = "HORIZONTAL";
  compSet.primaryAxisSizingMode = "AUTO";
  compSet.counterAxisSizingMode = "AUTO";
  bindFloat(compSet, "itemSpacing", ["space/3"], 12);
  bindFloat(compSet, "paddingLeft", ["space/3"], 12);
  bindFloat(compSet, "paddingRight", ["space/3"], 12);
  bindFloat(compSet, "paddingTop", ["space/3"], 12);
  bindFloat(compSet, "paddingBottom", ["space/3"], 12);
  bindFloat(compSet, "cornerRadius", ["radius/md"], 14);
  bindPaint(compSet, "strokes", ["border"], "#d1dbe8", 1);
  compSet.strokeWeight = 1;
  setByName[def.name] = { set: compSet, def, variants: created };
  cy += maxH + 64;
}

// ---------- 2. STATES PAGE (16 Instance Rows) ----------
const statesPage = getOrReplacePage("States");
await figma.setCurrentPageAsync(statesPage);

const stHeader = makeAutoFrame("States Header", "VERTICAL", ["space/1"], 4, ["space/4"], 16);
stHeader.x = 40; stHeader.y = 24;
stHeader.appendChild(makeText("Producto — Component States (16 rows, live component instances)", ["text/xl"], 24, ["text"], "#0f172a", "Bold"));
stHeader.appendChild(makeText("Each cell is an instance of the corresponding ComponentSet variant on Components.", ["text/sm"], 13, ["muted"], "#4b5563"));
statesPage.appendChild(stHeader);

let sy = 120;
for (const def of COMP_DEFS) {
  const row = makeAutoFrame("Row · " + def.name, "VERTICAL", ["space/2"], 8, ["space/3"], 12);
  row.x = 40; row.y = sy;
  bindPaint(row, "fills", ["bg"], "#f3f6fb");
  bindPaint(row, "strokes", ["border"], "#d1dbe8");
  row.strokeWeight = 1;
  bindFloat(row, "cornerRadius", ["radius/md"], 14);
  row.appendChild(makeText(def.name + "  —  " + def.source, ["text/sm"], 13, ["text"], "#0f172a", "Semi Bold"));

  const strip = makeAutoFrame(def.name + " Instances", "HORIZONTAL", ["space/3"], 12, ["space/1"], 4);
  let maxVH = 40;
  for (const v of setByName[def.name].variants) {
    const cell = makeAutoFrame(v.name, "VERTICAL", ["space/1"], 4, ["space/1"], 2);
    cell.appendChild(v.createInstance());
    cell.appendChild(makeText(v.name, ["text/xs"], 12, ["muted"], "#4b5563"));
    strip.appendChild(cell);
    if (v.height > maxVH) maxVH = v.height;
  }
  row.appendChild(strip);
  statesPage.appendChild(row);
  sy += maxVH + 96;
}

// ---------- 3. SCREENS PAGE (14 Screens x Light & Dark, built from Instances) ----------
const screensPage = getOrReplacePage("Screens");
await figma.setCurrentPageAsync(screensPage);

const scHeader = makeAutoFrame("Screens Header", "VERTICAL", ["space/1"], 4, ["space/4"], 16);
scHeader.x = 40; scHeader.y = 24;
scHeader.appendChild(makeText("Producto — Screens (14 screens in Light & Dark modes, built from Component Instances)", ["text/xl"], 24, ["text"], "#0f172a", "Bold"));
scHeader.appendChild(makeText("Synthetic fixture data only (alex@example.com, Badminton, Team Sync). Dark frames bind Dark mode on Producto / Colour.", ["text/sm"], 13, ["muted"], "#4b5563"));
screensPage.appendChild(scHeader);

const SCREEN_DEFS = [
  { name: "Main Workspace — Empty & Disconnected", source: "components/SmartCalendarApp.tsx:596-997", w: 420,
    comps: [["Panel Card", 0], ["Provider Card", 0], ["Chat Log", 0], ["Textarea Composer", 0], ["Button", 2], ["Upcoming Events List", 1]] },
  { name: "Main Workspace — Connected & Populated", source: "components/SmartCalendarApp.tsx:596-997", w: 420,
    comps: [["Panel Card", 1], ["Provider Card", 1], ["Chat Log", 1], ["Calendar Card", 0], ["Upcoming Events List", 0]] },
  { name: "Model Integration — Ollama Local", source: "components/SmartCalendarApp.tsx:604-680", w: 340,
    comps: [["Select Dropdown", 1], ["Text Input", 1], ["Checkbox", 1]] },
  { name: "Calendar Services — iCloud Connected", source: "components/SmartCalendarApp.tsx:748-830", w: 340,
    comps: [["Status Chip", 0], ["Select Dropdown", 2], ["Button", 4]] },
  { name: "Calendar Services — Provider Error", source: "components/SmartCalendarApp.tsx:744,829", w: 340,
    comps: [["Provider Card", 2], ["Button", 4]] },
  { name: "Chat — Active Conversation", source: "components/SmartCalendarApp.tsx:858-869", w: 400,
    comps: [["Chat Row", 0], ["Chat Row", 1], ["Textarea Composer", 1], ["Button", 0]] },
  { name: "Plan Confirmation Card", source: "components/SmartCalendarApp.tsx:871-899", w: 400,
    comps: [["Plan Card", 0], ["Button", 0], ["Button", 4]] },
  { name: "Conflicts Detected Card", source: "components/SmartCalendarApp.tsx:901-927", w: 400,
    comps: [["Conflict Card", 0], ["Button", 0], ["Button", 4]] },
  { name: "Global Alert Banner", source: "components/SmartCalendarApp.tsx:929", w: 400,
    comps: [["Alert Banner", 0], ["Textarea Composer", 0]] },
  { name: "Calendar — Month View", source: "components/SmartCalendarApp.tsx:954-993", w: 400,
    comps: [["Calendar Card", 1], ["Upcoming Events List", 0]] },
  { name: "Calendar — Day View", source: "components/SmartCalendarApp.tsx:954-993", w: 400,
    comps: [["Calendar Card", 2], ["Upcoming Events List", 0]] },
  { name: "Route Error Boundary", source: "app/error.tsx:3-13", w: 360,
    comps: [["Alert Banner", 0], ["Button", 0]] },
  { name: "Global Error Boundary", source: "app/global-error.tsx:3-17", w: 360,
    comps: [["Alert Banner", 0], ["Button", 0]] },
  { name: "Not Found (404)", source: "app/not-found.tsx:3-10", w: 360,
    comps: [["Panel Card", 0], ["Button", 4]] },
];

const screenFrameByName = {};
const screenMap = [];

function buildScreenFrame(def, modeName, modeId, x, y) {
  const f = makeAutoFrame("Screen / " + def.name + " (" + modeName + ")", "VERTICAL", ["space/3"], 12, ["space/4"], 16);
  f.description = "Source: " + def.source;
  f.x = x; f.y = y;
  f.resize(def.w, 240);
  f.primaryAxisSizingMode = "AUTO";
  f.counterAxisSizingMode = "FIXED";
  bindPaint(f, "fills", ["bg"], modeName === "Dark" ? "#0b1120" : "#f3f6fb");
  bindPaint(f, "strokes", ["border"], modeName === "Dark" ? "#334155" : "#d1dbe8");
  f.strokeWeight = 1;
  bindFloat(f, "cornerRadius", ["radius/md"], 14);
  if (modeId) {
    try { f.setExplicitVariableModeForCollection(col, modeId); } catch {}
  }
  const top = makeAutoFrame("TopBar", "HORIZONTAL", ["space/2"], 8, ["space/1"], 4);
  top.appendChild(makeText("PRODUCTO · " + def.name, ["text/sm"], 13, ["text"], modeName === "Dark" ? "#f3f4f6" : "#0f172a", "Semi Bold"));
  top.appendChild(makeText("[" + modeName + "]", ["text/xs"], 12, ["muted"], modeName === "Dark" ? "#9ca3af" : "#4b5563", "Medium"));
  f.appendChild(top);
  f.appendChild(makeText("Source: " + def.source, ["text/xs"], 12, ["muted"], modeName === "Dark" ? "#9ca3af" : "#4b5563"));
  for (const [cname, vIdx] of def.comps) {
    const entry = setByName[cname];
    if (entry && entry.variants[vIdx]) {
      const inst = entry.variants[vIdx].createInstance();
      inst.name = cname + " · " + def.name;
      f.appendChild(inst);
    }
  }
  screensPage.appendChild(f);
  return f;
}

let sx = 40, sy2 = 120, rowMaxH = 0;
for (let i = 0; i < SCREEN_DEFS.length; i++) {
  const def = SCREEN_DEFS[i];
  const lightF = buildScreenFrame(def, "Light", lightModeId, sx, sy2);
  const darkF = buildScreenFrame(def, "Dark", darkModeId, sx + def.w + 24, sy2);
  screenFrameByName[def.name] = lightF;
  screenMap.push({ name: lightF.name, id: lightF.id, source: def.source, mode: "Light" });
  screenMap.push({ name: darkF.name, id: darkF.id, source: def.source, mode: "Dark" });
  rowMaxH = Math.max(rowMaxH, lightF.height, darkF.height);
  if (i % 2 === 1) {
    sx = 40;
    sy2 += rowMaxH + 48;
    rowMaxH = 0;
  } else {
    sx += (def.w + 24) * 2 + 64;
  }
}

// ---------- 4. FLOWS PAGE (7 Flows with Connectors) ----------
const flowsPage = getOrReplacePage("Flows");
await figma.setCurrentPageAsync(flowsPage);

const flHeader = makeAutoFrame("Flows Header", "VERTICAL", ["space/1"], 4, ["space/4"], 16);
flHeader.x = 40; flHeader.y = 24;
flHeader.appendChild(makeText("Producto — User Flows (7 journeys, connected screen steps)", ["text/xl"], 24, ["text"], "#0f172a", "Bold"));
flHeader.appendChild(makeText("Screen steps joined left-to-right with labelled createConnector() edges.", ["text/sm"], 13, ["muted"], "#4b5563"));
flowsPage.appendChild(flHeader);

const FLOW_DEFS = [
  { name: "Flow 1: First-Run & Provider Connection", steps: [
    { screen: "Main Workspace — Empty & Disconnected", action: "Connect OAuth / iCloud" },
    { screen: "Calendar Services — iCloud Connected", action: "Select calendar" },
    { screen: "Main Workspace — Connected & Populated", action: "" },
  ]},
  { name: "Flow 2: Natural Language Scheduling (Happy Path)", steps: [
    { screen: "Main Workspace — Connected & Populated", action: "Create Plan" },
    { screen: "Chat — Active Conversation", action: "Draft ready" },
    { screen: "Plan Confirmation Card", action: "Confirm & Create" },
    { screen: "Main Workspace — Connected & Populated", action: "" },
  ]},
  { name: "Flow 3: Conflict Detection & Resolution", steps: [
    { screen: "Plan Confirmation Card", action: "Overlap detected" },
    { screen: "Conflicts Detected Card", action: "Skip Conflicts / Force" },
    { screen: "Main Workspace — Connected & Populated", action: "" },
  ]},
  { name: "Flow 4: Image-to-Event Ingestion", steps: [
    { screen: "Main Workspace — Connected & Populated", action: "Upload image file" },
    { screen: "Plan Confirmation Card", action: "Confirm & Create" },
    { screen: "Main Workspace — Connected & Populated", action: "" },
  ]},
  { name: "Flow 5: Model Integration Switching (Ollama Local)", steps: [
    { screen: "Main Workspace — Connected & Populated", action: "Select Ollama" },
    { screen: "Model Integration — Ollama Local", action: "" },
  ]},
  { name: "Flow 6: Calendar View Switching", steps: [
    { screen: "Main Workspace — Connected & Populated", action: "Click Month" },
    { screen: "Calendar — Month View", action: "Click Day" },
    { screen: "Calendar — Day View", action: "" },
  ]},
  { name: "Flow 7: Error & Recovery", steps: [
    { screen: "Main Workspace — Connected & Populated", action: "API / OAuth failure" },
    { screen: "Global Alert Banner", action: "Unexpected error" },
    { screen: "Route Error Boundary", action: "Try again" },
    { screen: "Main Workspace — Connected & Populated", action: "" },
  ]},
];

let fy = 120;
for (const flow of FLOW_DEFS) {
  const title = makeText(flow.name, ["text/md"], 16, ["text"], "#0f172a", "Semi Bold");
  title.x = 40; title.y = fy;
  flowsPage.appendChild(title);

  let fx = 40;
  const stepY = fy + 32;
  const stepNodes = [];
  let maxStepH = 0;

  for (const st of flow.steps) {
    const srcFrame = screenFrameByName[st.screen];
    const card = srcFrame ? srcFrame.clone() : makeAutoFrame("FlowStep · " + st.screen, "VERTICAL");
    card.name = "FlowStep · " + st.screen;
    card.x = fx;
    card.y = stepY;
    flowsPage.appendChild(card);
    stepNodes.push({ node: card, action: st.action });
    fx += card.width + 130;
    if (card.height > maxStepH) maxStepH = card.height;
  }

  for (let i = 0; i < stepNodes.length - 1; i++) {
    const a = stepNodes[i];
    const b = stepNodes[i + 1];
    const conn = figma.createConnector();
    conn.name = "Edge · " + a.action;
    conn.connectorStart = { endpointNodeId: a.node.id, magnet: "RIGHT" };
    conn.connectorEnd = { endpointNodeId: b.node.id, magnet: "LEFT" };
    conn.connectorLineType = "ELBOWED";
    conn.connectorEndStrokeCap = "ARROW_EQUILATERAL";
    if (a.action && conn.text) {
      try { conn.text.characters = a.action; } catch {}
    }
    flowsPage.appendChild(conn);
  }
  fy = stepY + maxStepH + 72;
}

const componentMap = {
  product: "Producto",
  components: Object.values(setByName).map(entry => ({
    name: entry.def.name,
    id: entry.set.id,
    source: entry.def.source,
    variants: entry.variants.map(v => ({ name: v.name, id: v.id })),
  })),
  screens: screenMap,
  flows: FLOW_DEFS.map(f => ({ name: f.name, steps: f.steps.map(s => s.screen) })),
};

return componentMap;
`;

const out = execFileSync('openpencil', ['eval', figPath, '-w', '--stdin'], {
  input: pluginScript
    .replace('__COLOR_MODES__', JSON.stringify(colorModes))
    .replace('__FLOAT_SPECS__', JSON.stringify(floatSpecs)),
  encoding: 'utf8',
  maxBuffer: 20 * 1024 * 1024,
});

fs.writeFileSync(mapOutPath, out.trim() + '\n', 'utf8');
console.log('Wrote component-map.json and updated', figPath);
