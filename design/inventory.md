# Producto — Design Inventory

Generated from source code inspection (`app/`, `components/`, `lib/`). Every row cites its exact `file:line`.

## Screens (14)

| # | Screen | Surface / Trigger | Source |
|---|--------|-------------------|--------|
| 1 | Main Workspace — Empty / Disconnected | Initial load with no providers connected and empty chat | `components/SmartCalendarApp.tsx:596-997` |
| 2 | Main Workspace — Connected & Populated | Providers connected, calendar events loaded in `timeGridWeek` | `components/SmartCalendarApp.tsx:596-997` |
| 3 | Model Integration — Ollama Local | Left panel when `llmConfig.provider === "ollama"` (hides API key & base URL) | `components/SmartCalendarApp.tsx:604-680` |
| 4 | Calendar Services — iCloud Connected | iCloud card when `providerStatus.icloud.connected === true` | `components/SmartCalendarApp.tsx:748-830` |
| 5 | Calendar Services — Provider Error | Provider card showing inline `lastError` message | `components/SmartCalendarApp.tsx:744,829` |
| 6 | Chat — Active Conversation | Chat log with alternating `You` and `Planner` message cards | `components/SmartCalendarApp.tsx:858-869` |
| 7 | Plan Confirmation Card | `Ready to Confirm` draft summary, event list, Confirm & Create / Dismiss | `components/SmartCalendarApp.tsx:871-899` |
| 8 | Conflicts Detected Card | Amber-bordered `conflict-card` with Skip Conflicts / Force Create / Dismiss | `components/SmartCalendarApp.tsx:901-927` |
| 9 | Global Alert Banner | Assertive `role="alert"` error banner above composer | `components/SmartCalendarApp.tsx:929` |
| 10 | Calendar — Month View | FullCalendar switched to `dayGridMonth` | `components/SmartCalendarApp.tsx:954-993` |
| 11 | Calendar — Day View | FullCalendar switched to `timeGridDay` | `components/SmartCalendarApp.tsx:954-993` |
| 12 | Route Error Boundary | `Something went wrong` fallback with `Try again` action | `app/error.tsx:3-13` |
| 13 | Global Error Boundary | `Producto is unavailable` root fallback with `Reload` action | `app/global-error.tsx:3-17` |
| 14 | Not Found (404) | `Page not found` with `Back to calendar` link | `app/not-found.tsx:3-10` |

## Components (16 component sets, 41 variants/states)

| # | Component | Variants | States | Source |
|---|-----------|----------|--------|--------|
| 1 | Button | Primary, Secondary | Default, Focus, Disabled, Busy (`Working...`) | `app/globals.css:142-161`, `components/SmartCalendarApp.tsx:703,850,891,916,949` |
| 2 | Text Input | Text, Password, Email, URL | Empty (placeholder), Filled, Focus | `app/globals.css:132-140`, `components/SmartCalendarApp.tsx:623,632,644,795,804,813` |
| 3 | Textarea (Composer) | Default | Empty, Filled, Focus | `app/globals.css:132-140,222-225`, `components/SmartCalendarApp.tsx:932-945` |
| 4 | Select Dropdown | Default | Default, Focus, Disabled | `app/globals.css:132-140`, `components/SmartCalendarApp.tsx:608,721,773` |
| 5 | Checkbox | Default | Checked, Unchecked | `app/globals.css:119-123`, `components/SmartCalendarApp.tsx:673,689,751` |
| 6 | File Input (Image Upload) | Default | Default, Disabled (busy) | `components/SmartCalendarApp.tsx:833-840` |
| 7 | Status Chip | Provider status | Connected (`--ok`), Disconnected (`--warn`) | `app/globals.css:95-111`, `components/SmartCalendarApp.tsx:696,758` |
| 8 | Panel Card | Model Integration, Calendar Services, Image to Event | Default | `app/globals.css:65-77`, `components/SmartCalendarApp.tsx:604,682,833` |
| 9 | Provider Card | OAuth (Google/Outlook), CalDAV (iCloud) | Disconnected, Connected, Error | `app/globals.css:79-93`, `components/SmartCalendarApp.tsx:686,748` |
| 10 | Chat Row | User (`#2563eb`), Assistant (`#0f766e`) | Default | `app/globals.css:192-215`, `components/SmartCalendarApp.tsx:860-865` |
| 11 | Chat Log | Default | Empty (example prompt), Populated | `app/globals.css:180-190`, `components/SmartCalendarApp.tsx:858-869` |
| 12 | Plan Card | Ready to Confirm | Visible | `app/globals.css:227-245`, `components/SmartCalendarApp.tsx:872-898` |
| 13 | Conflict Card | Conflicts Detected | Visible (`#f59e0b` border) | `app/globals.css:298-300`, `components/SmartCalendarApp.tsx:902-926` |
| 14 | Alert Banner | Error | Error (`--error`) | `app/globals.css:302-305`, `components/SmartCalendarApp.tsx:929` |
| 15 | Calendar Card & FullCalendar | Week (`timeGridWeek`), Month (`dayGridMonth`), Day (`timeGridDay`) | Active | `app/globals.css:228,254-287`, `components/SmartCalendarApp.tsx:954-983` |
| 16 | Upcoming Events List | Default | Populated, Empty | `app/globals.css:344-349`, `components/SmartCalendarApp.tsx:984-992` |

## User Flows (7)

| # | Flow | Steps (in order) | Source |
|---|------|------------------|--------|
| 1 | First-Run & Provider Connection | `Main Workspace — Empty / Disconnected` → (Connect OAuth / iCloud CalDAV) → `Main Workspace — Connected & Populated` | `components/SmartCalendarApp.tsx:360-431,682-831` |
| 2 | Natural Language Scheduling (Happy Path) | `Main Workspace — Connected & Populated` → (Create Plan) → `Chat — Active Conversation` → `Plan Confirmation Card` → (Confirm & Create) → `Main Workspace — Connected & Populated` | `components/SmartCalendarApp.tsx:433-548,858-899,931-952` |
| 3 | Conflict Detection & Resolution | `Plan Confirmation Card` → (Confirm & Create with overlap) → `Conflicts Detected Card` → (Skip Conflicts / Force Create) → `Main Workspace — Connected & Populated` | `components/SmartCalendarApp.tsx:489-548,901-927` |
| 4 | Image-to-Event Ingestion | `Main Workspace — Connected & Populated` → (Upload image) → `Plan Confirmation Card` → (Confirm & Create) → `Main Workspace — Connected & Populated` | `components/SmartCalendarApp.tsx:550-594,833-840` |
| 5 | Model Integration Switching (Ollama Local) | `Main Workspace — Connected & Populated` → (Select Ollama Local) → `Model Integration — Ollama Local` | `components/SmartCalendarApp.tsx:604-680` |
| 6 | Calendar View Switching | `Main Workspace — Connected & Populated` → (Month) → `Calendar — Month View` → (Day) → `Calendar — Day View` | `components/SmartCalendarApp.tsx:954-983` |
| 7 | Error & Recovery | `Main Workspace — Connected & Populated` → (API / OAuth failure) → `Global Alert Banner` → (Runtime error) → `Route Error Boundary` → (Try again) → `Main Workspace — Connected & Populated` | `components/SmartCalendarApp.tsx:287-295,929`, `app/error.tsx:3-13` |

## Modes & Breakpoints

| Mode / Breakpoint | Behavior | Source |
|---|---|---|
| Light | `:root` palette (`--bg: #f3f6fb`, `--panel: #ffffff`, `--accent: #0f766e`) | `app/globals.css:1-13` |
| Dark | `:root.dark` palette (`--bg: #0b1120`, `--panel: #111827`, `--accent: #2dd4bf`) | `app/globals.css:15-28` |
| Reduced Motion | `@media (prefers-reduced-motion: reduce)` clamps animation & transition durations to `0.01ms` | `app/globals.css:351-356` |
| Desktop (`> 1080px`) | Two-column grid: `360px` left panel + `1fr` workspace | `app/globals.css:45-49` |
| Tablet / Mobile (`<= 1080px`, `<= 900px`) | Single-column stacked grid, vertical workspace header | `app/globals.css:307-321,358-362` |
| Keyboard Focus & Skip Link | `:focus-visible` 3px `--accent` outline + `.skip-link` to `#calendar-region` | `app/globals.css:323-342`, `components/SmartCalendarApp.tsx:598` |

---
**Totals:** 14 screens, 16 components, 41 variants/states, 7 flows.
