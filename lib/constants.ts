import type { CalendarProvider } from "@/lib/types";

export const PROVIDER_LABELS: Record<CalendarProvider, string> = {
  google: "Google Calendar",
  outlook: "Outlook Calendar",
  icloud: "iCloud Calendar (CalDAV)"
};

export const PROVIDER_COLORS: Record<CalendarProvider, string> = {
  google: "#0f766e",
  outlook: "#1d4ed8",
  icloud: "#7c3aed"
};
