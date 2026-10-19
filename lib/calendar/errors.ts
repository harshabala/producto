import type { CalendarEvent, CalendarProvider } from "@/lib/types";

/** Thrown when a provider fails part-way through a batch; carries the events it did create. */
export class ProviderCreateError extends Error {
  constructor(
    readonly provider: CalendarProvider,
    readonly created: CalendarEvent[],
    message: string
  ) {
    super(message);
    this.name = "ProviderCreateError";
  }
}

/** Creates drafts one at a time; on the first failure throws ProviderCreateError with everything created so far. */
export async function createEach<T>(
  provider: CalendarProvider,
  drafts: T[],
  createOne: (draft: T) => Promise<CalendarEvent>
): Promise<CalendarEvent[]> {
  const created: CalendarEvent[] = [];
  for (const draft of drafts) {
    try {
      created.push(await createOne(draft));
    } catch (error) {
      throw new ProviderCreateError(provider, created, error instanceof Error ? error.message : `Failed to create ${provider} event`);
    }
  }
  return created;
}
