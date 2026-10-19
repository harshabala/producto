export type LLMProviderKind = "openai" | "gemini" | "openai_compatible" | "ollama";

export type CalendarProvider = "google" | "outlook" | "icloud";

export type RecurrenceFrequency = "daily" | "weekly";

export type Weekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";

export type RecurrenceRule = {
  frequency: RecurrenceFrequency;
  interval?: number;
  count?: number;
  untilISO?: string;
  byWeekday?: Weekday[];
};

export type ProviderCalendar = {
  id: string;
  name: string;
  primary?: boolean;
  canWrite?: boolean;
};

export type ProviderCalendarSelection = {
  calendarId: string;
  calendarName?: string;
};

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type LLMConfig = {
  provider: LLMProviderKind;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  enableOllamaFallback: boolean;
};

export type EventDraft = {
  title: string;
  description?: string;
  location?: string;
  startISO: string;
  endISO: string;
  allDay?: boolean;
  recurrence?: RecurrenceRule;
  providerTargets: CalendarProvider[];
};

export type CalendarEvent = {
  id: string;
  title: string;
  description?: string;
  location?: string;
  startISO: string;
  endISO: string;
  allDay?: boolean;
  provider: CalendarProvider;
};

export type DraftConflict = {
  draftIndex: number;
  occurrenceIndex: number;
  provider: CalendarProvider;
  draftTitle: string;
  draftStartISO: string;
  draftEndISO: string;
  conflictingEventId: string;
  conflictingTitle: string;
  conflictingStartISO: string;
  conflictingEndISO: string;
};

export type ProviderConnectionStatus = {
  connected: boolean;
  mode: "oauth" | "caldav";
  accountLabel?: string;
  selectedCalendar?: ProviderCalendarSelection;
  lastError?: string;
};

export type PlanResponse = {
  planId: string;
  summary: string;
  drafts: EventDraft[];
  /** "heuristic" when no model was reachable and the built-in offline parser produced the plan. */
  provider: LLMProviderKind | "heuristic";
  fallbackUsed: boolean;
};

export type PlanRequest = {
  prompt: string;
  timezone: string;
  providers: CalendarProvider[];
  llm: LLMConfig;
  existingEvents?: CalendarEvent[];
};

export type ConfirmRequest = {
  planId: string;
  providers: CalendarProvider[];
};

export type IngestImageRequest = {
  imageBase64: string;
  timezone: string;
  providers: CalendarProvider[];
  llm: LLMConfig;
};
