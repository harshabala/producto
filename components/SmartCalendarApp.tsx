"use client";

import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import dynamic from "next/dynamic";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import timeGridPlugin from "@fullcalendar/timegrid";
import type {
  CalendarEvent,
  ProviderCalendar,
  CalendarProvider,
  DraftConflict,
  LLMConfig,
  PlanResponse,
  ProviderConnectionStatus,
  RecurrenceRule
} from "@/lib/types";
import { PROVIDER_COLORS, PROVIDER_LABELS } from "@/lib/constants";
import { contextEventsForPlan, describeDraftTime, toFullCalendarEvent, upcomingEvents } from "@/lib/ui/calendarView";

const FullCalendar = dynamic(() => import("@fullcalendar/react"), { ssr: false });

const PROVIDERS: CalendarProvider[] = ["google", "outlook", "icloud"];

const DEFAULT_LLM_CONFIG: LLMConfig = {
  provider: "openai",
  model: "gpt-4o-mini",
  baseUrl: "",
  ollamaBaseUrl: "http://localhost:11434",
  apiKey: "",
  ollamaModel: "llama3.1:8b",
  enableOllamaFallback: true
};

const DEFAULT_PROVIDER_STATUS: Record<CalendarProvider, ProviderConnectionStatus> = {
  google: { connected: false, mode: "oauth" },
  outlook: { connected: false, mode: "oauth" },
  icloud: { connected: false, mode: "caldav" }
};

const EMPTY_CALENDAR_OPTIONS: Record<CalendarProvider, ProviderCalendar[]> = {
  google: [],
  outlook: [],
  icloud: []
};

type ChatRow = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type ConfirmPayload =
  | {
      summary: string;
      created: number;
      events: CalendarEvent[];
      conflicts?: DraftConflict[];
      failures?: Array<{ provider: CalendarProvider; created: number }>;
    }
  | {
      error: string;
      conflicts?: DraftConflict[];
    };

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Unable to read image"));
    reader.readAsDataURL(file);
  });
}

function dedupeById(events: CalendarEvent[]): CalendarEvent[] {
  const seen = new Set<string>();
  return events.filter((event) => {
    const key = `${event.provider}:${event.id}:${event.startISO}:${event.endISO}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function formatRecurrence(recurrence: RecurrenceRule | undefined): string | null {
  if (!recurrence) {
    return null;
  }

  if (recurrence.frequency === "daily") {
    const count = recurrence.count ? ` for ${recurrence.count} occurrence(s)` : "";
    return `Repeats every ${recurrence.interval ?? 1} day(s)${count}`;
  }

  if (recurrence.frequency === "weekly") {
    const weekdays = recurrence.byWeekday?.length ? recurrence.byWeekday.join(", ") : "same weekday";
    const count = recurrence.count ? ` for ${recurrence.count} occurrence(s)` : "";
    return `Repeats every ${recurrence.interval ?? 1} week(s) on ${weekdays}${count}`;
  }

  return null;
}

function describePlanSource(plan: PlanResponse): string {
  if (plan.provider === "heuristic") return "No model was reachable, so the offline parser made this draft. Check it before confirming.";
  return `Model: ${plan.provider}${plan.fallbackUsed ? " (Ollama fallback)" : ""}`;
}

function statusLabel(status: ProviderConnectionStatus): string {
  return status.connected ? "Connected" : "Not connected";
}

export function SmartCalendarApp() {
  const [llmConfig, setLlmConfig] = useState<LLMConfig>(DEFAULT_LLM_CONFIG);
  const [enabledProviders, setEnabledProviders] = useState<Record<CalendarProvider, boolean>>({
    google: true,
    outlook: true,
    icloud: true
  });
  const [providerStatus, setProviderStatus] = useState<Record<CalendarProvider, ProviderConnectionStatus>>(DEFAULT_PROVIDER_STATUS);
  const [providerCalendars, setProviderCalendars] = useState<Record<CalendarProvider, ProviderCalendar[]>>(
    EMPTY_CALENDAR_OPTIONS
  );
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [input, setInput] = useState("");
  const [chatRows, setChatRows] = useState<ChatRow[]>([]);
  const [pendingPlan, setPendingPlan] = useState<PlanResponse | null>(null);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<DraftConflict[] | null>(null);
  const [icloudForm, setIcloudForm] = useState({
    appleId: "",
    appPassword: "",
    calendarUrl: ""
  });

  const selectedProviders = useMemo(
    () => PROVIDERS.filter((provider) => enabledProviders[provider]),
    [enabledProviders]
  );

  const providerConnectionKey = useMemo(
    () => PROVIDERS.map((provider) => (providerStatus[provider]?.connected ? "1" : "0")).join(""),
    [providerStatus]
  );

  const providerCalendarKey = useMemo(
    () =>
      PROVIDERS.map((provider) => providerStatus[provider]?.selectedCalendar?.calendarId ?? defaultCalendarForProvider(provider)).join(
        "|"
      ),
    [providerStatus]
  );

  function defaultCalendarForProvider(provider: CalendarProvider): string {
    return provider === "google" ? "primary" : "";
  }

  async function refreshProviderStatus() {
    try {
      const response = await fetch("/api/auth/status");
      const payload = (await response.json()) as {
        providers?: Record<CalendarProvider, ProviderConnectionStatus>;
      };

      if (response.ok && payload.providers) {
        setProviderStatus({ ...DEFAULT_PROVIDER_STATUS, ...payload.providers });
      }
    } catch {
      // Ignore provider status polling failures.
    }
  }

  async function refreshProviderCalendars(provider: CalendarProvider) {
    if (!providerStatus[provider]?.connected) {
      setProviderCalendars((current) => ({ ...current, [provider]: [] }));
      return;
    }

    try {
      const response = await fetch(`/api/calendars/list?provider=${provider}`);
      const payload = (await response.json()) as {
        calendars?: ProviderCalendar[];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error ?? `Failed to load ${provider} calendars`);
      }

      setProviderCalendars((current) => ({ ...current, [provider]: payload.calendars ?? [] }));
    } catch {
      setProviderCalendars((current) => ({ ...current, [provider]: [] }));
    }
  }

  async function selectProviderCalendar(provider: CalendarProvider, calendarId: string) {
    if (!calendarId) {
      return;
    }

    const options = providerCalendars[provider] ?? [];
    const selected = options.find((calendar) => calendar.id === calendarId);

    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/calendars/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          calendarId,
          calendarName: selected?.name
        })
      });

      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Failed to select calendar");
      }

      await refreshProviderStatus();
    } catch (selectionError) {
      const message = selectionError instanceof Error ? selectionError.message : "Unable to select calendar";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const savedTheme = (window.localStorage.getItem("producto-theme") ??
      window.localStorage.getItem("smart-calendar-theme")) as "light" | "dark" | null;
    if (savedTheme === "dark" || savedTheme === "light") {
      setTheme(savedTheme);
    }

    const savedConfig =
      window.localStorage.getItem("producto-llm-config") ??
      window.localStorage.getItem("smart-calendar-llm-config");
    if (savedConfig) {
      try {
        const parsed = JSON.parse(savedConfig) as LLMConfig;
        setLlmConfig({ ...DEFAULT_LLM_CONFIG, ...parsed });
      } catch {
        // Ignore malformed local config.
      }
    }

    const savedProviders =
      window.localStorage.getItem("producto-providers") ??
      window.localStorage.getItem("smart-calendar-providers");
    if (savedProviders) {
      try {
        const parsed = JSON.parse(savedProviders) as Record<CalendarProvider, boolean>;
        setEnabledProviders((current) => ({ ...current, ...parsed }));
      } catch {
        // Ignore malformed provider selection.
      }
    }

    const params = new URLSearchParams(window.location.search);
    const oauthProvider = params.get("oauth");
    const oauthStatus = params.get("status");
    const oauthMessage = params.get("message");

    if (oauthProvider && oauthStatus === "connected") {
      setChatRows((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `${oauthProvider} connection successful.`
        }
      ]);
    }

    if (oauthProvider && oauthStatus === "error") {
      const friendly: Record<string, string> = {
        access_denied: "access was denied",
        invalid_state: "the sign-in session expired or did not match this browser, please try again",
        oauth_not_configured: "this server has no credentials configured for that provider",
        oauth_exchange_failed: "the provider rejected the sign-in"
      };
      setError(`Failed to connect ${oauthProvider}: ${friendly[oauthMessage ?? ""] ?? "unknown error"}`);
    }

    if (oauthProvider) {
      window.history.replaceState({}, "", window.location.pathname);
    }

    void refreshProviderStatus();
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    window.localStorage.setItem("producto-theme", theme);
  }, [theme]);

  useEffect(() => {
    window.localStorage.setItem("producto-llm-config", JSON.stringify(llmConfig));
  }, [llmConfig]);

  useEffect(() => {
    window.localStorage.setItem("producto-providers", JSON.stringify(enabledProviders));
  }, [enabledProviders]);

  useEffect(() => {
    for (const provider of PROVIDERS) {
      if (providerStatus[provider]?.connected) {
        void refreshProviderCalendars(provider);
      } else {
        setProviderCalendars((current) => ({ ...current, [provider]: [] }));
      }
    }
    // Intentionally keyed on a stable connection signature to avoid refetch loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerConnectionKey]);

  useEffect(() => {
    const query = new URLSearchParams({ providers: selectedProviders.join(",") }).toString();
    let cancelled = false;
    fetch(`/api/calendar/events?${query}`)
      .then(async (response) => {
        const payload = (await response.json()) as { events?: CalendarEvent[]; error?: string };
        if (!response.ok) throw new Error(payload.error ?? "Failed to load calendar events.");
        if (!cancelled) setEvents(payload.events ?? []);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Failed to load calendar events.");
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProviders, providerConnectionKey, providerCalendarKey]);

  const onProviderToggle = (provider: CalendarProvider) => {
    setEnabledProviders((current) => {
      const next = { ...current, [provider]: !current[provider] };
      const activeCount = Object.values(next).filter(Boolean).length;
      if (activeCount === 0) {
        return current;
      }
      return next;
    });
  };

  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const upcomingList = useMemo(() => upcomingEvents(events), [events]);

  function beginOAuth(provider: "google" | "outlook") {
    const returnTo = window.location.pathname;
    window.location.href = `/api/auth/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`;
  }

  async function disconnectProvider(provider: CalendarProvider) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider })
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Failed to disconnect provider");
      }
      await refreshProviderStatus();
      setChatRows((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `${PROVIDER_LABELS[provider]} disconnected.`
        }
      ]);
    } catch (disconnectError) {
      const message = disconnectError instanceof Error ? disconnectError.message : "Unable to disconnect provider";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function connectICloud() {
    if (!icloudForm.appleId || !icloudForm.appPassword || !icloudForm.calendarUrl) {
      setError("iCloud requires Apple ID, app-specific password, and CalDAV calendar URL.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/icloud/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(icloudForm)
      });

      const payload = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Failed to connect iCloud");
      }

      await refreshProviderStatus();
      setChatRows((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "iCloud CalDAV connected successfully."
        }
      ]);
    } catch (connectError) {
      const message = connectError instanceof Error ? connectError.message : "Unable to connect iCloud";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function requestPlan() {
    if (!input.trim()) {
      return;
    }

    setBusy(true);
    setError(null);
    setConflicts(null);

    const userText = input.trim();
    setInput("");

    setChatRows((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        role: "user",
        content: userText
      }
    ]);

    try {
      const response = await fetch("/api/chat/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: userText,
          timezone,
          providers: selectedProviders,
          llm: llmConfig,
          existingEvents: contextEventsForPlan(events)
        })
      });

      const payload = (await response.json()) as PlanResponse | { error: string };
      if (!response.ok || "error" in payload) {
        throw new Error("error" in payload ? payload.error : "Plan request failed");
      }

      setPendingPlan(payload);
      setChatRows((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `${payload.summary}\n${describePlanSource(payload)}`
        }
      ]);
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "Unable to generate plan";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmPlan(strategy: "abort" | "skip" | "force" = "abort") {
    if (!pendingPlan) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/chat/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: pendingPlan.planId,
          confirmed: true,
          providers: selectedProviders,
          conflictStrategy: strategy
        })
      });

      const payload = (await response.json()) as ConfirmPayload;

      if (response.status === 409 && "error" in payload && payload.conflicts?.length) {
        setConflicts(payload.conflicts);
        setChatRows((current) => [
          ...current,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: payload.error
          }
        ]);
        return;
      }

      if (!response.ok || "error" in payload) {
        throw new Error("error" in payload ? payload.error : "Confirm failed");
      }

      setEvents((current) => dedupeById([...current, ...payload.events]));
      if (payload.failures?.length) {
        setError(payload.summary);
      }
      setChatRows((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: payload.summary
        }
      ]);
      setPendingPlan(null);
      setConflicts(null);
    } catch (confirmError) {
      const message = confirmError instanceof Error ? confirmError.message : "Unable to confirm plan";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function onImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const imageBase64 = await toBase64(file);
      const response = await fetch("/api/image/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64,
          timezone,
          providers: selectedProviders,
          llm: llmConfig
        })
      });

      const payload = (await response.json()) as PlanResponse | { error: string };
      if (!response.ok || "error" in payload) {
        throw new Error("error" in payload ? payload.error : "Image ingest failed");
      }

      setPendingPlan(payload);
      setConflicts(null);
      setChatRows((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `Image import ready: ${payload.summary}`
        }
      ]);
    } catch (ingestError) {
      const message = ingestError instanceof Error ? ingestError.message : "Unable to process image";
      setError(message);
    } finally {
      event.target.value = "";
      setBusy(false);
    }
  }

  return (
    <>
    <a className="skip-link" href="#calendar-region">Skip to calendar</a>
    <main className="page">
      <aside className="left-panel">
        <h1>Producto</h1>
        <p className="muted">Conversational planning + image event import + multi-calendar sync.</p>

        <section className="panel-card">
          <h2>Model Integration</h2>
          <label>
            Provider
            <select
              value={llmConfig.provider}
              onChange={(event) => setLlmConfig((current) => ({ ...current, provider: event.target.value as LLMConfig["provider"] }))}
            >
              <option value="openai">OpenAI</option>
              <option value="gemini">Gemini</option>
              <option value="openai_compatible">Any OpenAI-compatible API</option>
              <option value="ollama">Ollama (Local)</option>
            </select>
          </label>

          {llmConfig.provider !== "ollama" ? (
            <>
              <label>
                API Key
                <input
                  type="password"
                  placeholder="Paste API key"
                  value={llmConfig.apiKey ?? ""}
                  onChange={(event) => setLlmConfig((current) => ({ ...current, apiKey: event.target.value }))}
                />
              </label>
              <label>
                API Base URL (optional)
                <input
                  type="text"
                  placeholder="https://api.openai.com/v1"
                  value={llmConfig.baseUrl ?? ""}
                  onChange={(event) => setLlmConfig((current) => ({ ...current, baseUrl: event.target.value }))}
                />
              </label>
            </>
          ) : null}

          <label>
            Model
            <input
              type="text"
              value={llmConfig.model ?? ""}
              onChange={(event) => setLlmConfig((current) => ({ ...current, model: event.target.value }))}
              placeholder={llmConfig.provider === "gemini" ? "gemini-2.0-flash" : "gpt-4o-mini"}
            />
          </label>

          <label>
            Ollama Fallback Model
            <input
              type="text"
              value={llmConfig.ollamaModel ?? ""}
              onChange={(event) => setLlmConfig((current) => ({ ...current, ollamaModel: event.target.value }))}
              placeholder="llama3.1:8b"
            />
          </label>

          <label>
            Ollama Base URL
            <input
              type="text"
              value={llmConfig.ollamaBaseUrl ?? ""}
              onChange={(event) => setLlmConfig((current) => ({ ...current, ollamaBaseUrl: event.target.value }))}
              placeholder="http://localhost:11434"
            />
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={llmConfig.enableOllamaFallback}
              onChange={(event) => setLlmConfig((current) => ({ ...current, enableOllamaFallback: event.target.checked }))}
            />
            Enable Ollama backup if cloud API fails
          </label>
        </section>

        <section className="panel-card">
          <h2>Calendar Services</h2>

          {(["google", "outlook"] as const).map((provider) => (
            <div key={provider} className="provider-card">
              <div className="provider-row">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={enabledProviders[provider]}
                    onChange={() => onProviderToggle(provider)}
                  />
                  {PROVIDER_LABELS[provider]}
                </label>
                <span className={`status-chip ${providerStatus[provider]?.connected ? "connected" : "disconnected"}`}>
                  {statusLabel(providerStatus[provider])}
                </span>
              </div>

              <div className="row-actions">
                {providerStatus[provider]?.connected ? (
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => disconnectProvider(provider)}
                    disabled={busy}
                  >
                    Disconnect
                  </button>
                ) : (
                  <button className="secondary" type="button" onClick={() => beginOAuth(provider)} disabled={busy}>
                    Connect
                  </button>
                )}
              </div>

              {providerStatus[provider]?.connected ? (
                <label>
                  Calendar
                  <select
                    value={providerStatus[provider]?.selectedCalendar?.calendarId ?? defaultCalendarForProvider(provider)}
                    onChange={(event) => void selectProviderCalendar(provider, event.target.value)}
                    disabled={busy}
                  >
                    {providerCalendars[provider].length ? (
                      providerCalendars[provider].map((calendar) => (
                        <option key={calendar.id} value={calendar.id}>
                          {calendar.name}
                          {calendar.primary ? " (Primary)" : ""}
                        </option>
                      ))
                    ) : (
                      <option value={defaultCalendarForProvider(provider)}>Default Calendar</option>
                    )}
                  </select>
                </label>
              ) : null}

              {providerStatus[provider]?.accountLabel ? (
                <p className="muted small">Account: {providerStatus[provider].accountLabel}</p>
              ) : null}

              {providerStatus[provider]?.lastError ? <p className="error small">{providerStatus[provider].lastError}</p> : null}
            </div>
          ))}

          <div className="provider-card">
            <div className="provider-row">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={enabledProviders.icloud}
                  onChange={() => onProviderToggle("icloud")}
                />
                {PROVIDER_LABELS.icloud}
              </label>
              <span className={`status-chip ${providerStatus.icloud?.connected ? "connected" : "disconnected"}`}>
                {statusLabel(providerStatus.icloud)}
              </span>
            </div>

            {providerStatus.icloud?.connected ? (
              <>
                <div className="row-actions">
                  <button className="secondary" type="button" onClick={() => disconnectProvider("icloud")} disabled={busy}>
                    Disconnect
                  </button>
                </div>

                <label>
                  Calendar
                  <select
                    value={providerStatus.icloud?.selectedCalendar?.calendarId ?? ""}
                    onChange={(event) => void selectProviderCalendar("icloud", event.target.value)}
                    disabled={busy || !providerCalendars.icloud.length}
                  >
                    {providerCalendars.icloud.length ? (
                      providerCalendars.icloud.map((calendar) => (
                        <option key={calendar.id} value={calendar.id}>
                          {calendar.name}
                          {calendar.primary ? " (Primary)" : ""}
                        </option>
                      ))
                    ) : (
                      <option value={providerStatus.icloud?.selectedCalendar?.calendarId ?? ""}>Configured Calendar</option>
                    )}
                  </select>
                </label>
              </>
            ) : (
              <>
                <label>
                  Apple ID
                  <input
                    type="email"
                    placeholder="name@icloud.com"
                    value={icloudForm.appleId}
                    onChange={(event) => setIcloudForm((current) => ({ ...current, appleId: event.target.value }))}
                  />
                </label>
                <label>
                  App-specific Password
                  <input
                    type="password"
                    placeholder="xxxx-xxxx-xxxx-xxxx"
                    value={icloudForm.appPassword}
                    onChange={(event) => setIcloudForm((current) => ({ ...current, appPassword: event.target.value }))}
                  />
                </label>
                <label>
                  Calendar URL (CalDAV)
                  <input
                    type="url"
                    placeholder="https://caldav.icloud.com/.../"
                    value={icloudForm.calendarUrl}
                    onChange={(event) => setIcloudForm((current) => ({ ...current, calendarUrl: event.target.value }))}
                  />
                </label>
                <div className="row-actions">
                  <button className="secondary" type="button" onClick={connectICloud} disabled={busy}>
                    Connect iCloud
                  </button>
                </div>
              </>
            )}

            {providerStatus.icloud?.accountLabel ? <p className="muted small">Account: {providerStatus.icloud.accountLabel}</p> : null}
            {providerStatus.icloud?.lastError ? <p className="error small">{providerStatus.icloud.lastError}</p> : null}
          </div>
        </section>

        <section className="panel-card">
          <h2>Image to Event</h2>
          <label>
            Image file
            <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={onImageChange} disabled={busy} aria-describedby="image-hint" />
          </label>
          <p id="image-hint" className="muted">Upload posters, invites, screenshots, or tickets. You review the events before anything is created.</p>
        </section>
      </aside>

      <section className="workspace">
        <header className="workspace-header">
          <div>
            <h2>Talk To Your Calendar</h2>
            <p className="muted">Ask in natural language, review summary, and confirm to create events.</p>
          </div>
          <button
            className="secondary"
            onClick={() => setTheme((current) => (current === "light" ? "dark" : "light"))}
            type="button"
          >
            {theme === "light" ? "Dark mode" : "Light mode"}
          </button>
        </header>

        <div className="chat-log" role="log" aria-live="polite" aria-label="Conversation">
          {chatRows.length ? (
            chatRows.map((row) => (
              <article key={row.id} className={`chat-row ${row.role}`}>
                <strong>{row.role === "user" ? "You" : "Planner"}</strong>
                <p>{row.content}</p>
              </article>
            ))
          ) : (
            <p className="muted">Example: "For the next 6 days, block 6-7 PM for badminton."</p>
          )}
        </div>

        {pendingPlan ? (
          <section className="plan-card">
            <h3>Ready to Confirm</h3>
            <p>{pendingPlan.summary}</p>
            <p className="muted small">
              Times in {timezone}. Will be added to: {selectedProviders.map((provider) => PROVIDER_LABELS[provider]).join(", ")}.
            </p>
            <ul>
              {pendingPlan.drafts.map((draft, index) => {
                const recurrenceText = formatRecurrence(draft.recurrence);
                return (
                  <li key={`${draft.title}-${index}`}>
                    <strong>{draft.title}</strong> · {describeDraftTime(draft)}
                    {draft.location ? ` · ${draft.location}` : ""}
                    {recurrenceText ? ` · ${recurrenceText}` : ""}
                  </li>
                );
              })}
            </ul>
            <div className="row-actions">
              <button onClick={() => confirmPlan("abort")} type="button" disabled={busy}>
                Confirm & Create
              </button>
              <button className="secondary" onClick={() => setPendingPlan(null)} type="button" disabled={busy}>
                Dismiss
              </button>
            </div>
          </section>
        ) : null}

        {conflicts?.length ? (
          <section className="plan-card conflict-card">
            <h3>Conflicts Detected</h3>
            <p>{conflicts.length} overlap(s) detected against connected calendars.</p>
            <ul>
              {conflicts.slice(0, 8).map((conflict, index) => (
                <li key={`${conflict.provider}-${conflict.draftIndex}-${conflict.occurrenceIndex}-${index}`}>
                  <strong>{conflict.draftTitle}</strong> ({PROVIDER_LABELS[conflict.provider]}) overlaps with{" "}
                  <strong>{conflict.conflictingTitle}</strong> ·{" "}
                  {describeDraftTime({ startISO: conflict.conflictingStartISO, endISO: conflict.conflictingEndISO })}
                </li>
              ))}
              {conflicts.length > 8 ? <li>…and {conflicts.length - 8} more.</li> : null}
            </ul>
            <div className="row-actions">
              <button type="button" onClick={() => confirmPlan("skip")} disabled={busy}>
                Skip Conflicts
              </button>
              <button className="secondary" type="button" onClick={() => confirmPlan("force")} disabled={busy}>
                Force Create
              </button>
              <button className="secondary" type="button" onClick={() => setConflicts(null)} disabled={busy}>
                Dismiss
              </button>
            </div>
          </section>
        ) : null}

        <div role="alert" aria-live="assertive">{error ? <p className="error">{error}</p> : null}</div>

        <div className="composer">
          <textarea
            aria-label="What should be scheduled"
            aria-describedby="composer-hint"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !busy) {
                event.preventDefault();
                void requestPlan();
              }
            }}
            placeholder="Tell your calendar what to schedule..."
            rows={3}
          />
          <p id="composer-hint" className="muted small">
            Press Ctrl+Enter (Cmd+Enter on Mac) to create the plan. Nothing is added until you confirm.
          </p>
          <button onClick={requestPlan} type="button" disabled={busy || !input.trim()}>
            {busy ? "Working..." : "Create Plan"}
          </button>
        </div>

        <section className="calendar-card" id="calendar-region" aria-labelledby="calendar-heading" tabIndex={-1}>
          <h3 id="calendar-heading">Unified Calendar View</h3>
          <p className="muted small">
            Keyboard: Tab to the toolbar buttons to change view or date. Events are focusable; press Enter on an event for details. A
            text list of the same events follows the calendar.
          </p>
          <div className="calendar-shell">
            <FullCalendar
              plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
              initialView="timeGridWeek"
              height="auto"
              eventInteractive
              navLinks
              navLinkDayClick="timeGridDay"
              headerToolbar={{
                left: "prev,next today",
                center: "title",
                right: "dayGridMonth,timeGridWeek,timeGridDay"
              }}
              events={events.map((event) => {
                const base = toFullCalendarEvent(event);
                return {
                  ...base,
                  title: `${event.title} (${PROVIDER_LABELS[event.provider]})`,
                  backgroundColor: PROVIDER_COLORS[event.provider],
                  borderColor: PROVIDER_COLORS[event.provider]
                };
              })}
            />
          </div>
          <h4 id="events-list-heading">Upcoming events (text list)</h4>
          <ul aria-labelledby="events-list-heading" className="events-list">
            {upcomingList.map((event) => (
              <li key={`${event.provider}-${event.id}-${event.startISO}`}>
                <time dateTime={event.startISO}>{describeDraftTime(event)}</time> {event.title} ({PROVIDER_LABELS[event.provider]})
              </li>
            ))}
            {upcomingList.length === 0 ? <li>No upcoming events loaded.</li> : null}
          </ul>
        </section>
      </section>
    </main>
    </>
  );
}
