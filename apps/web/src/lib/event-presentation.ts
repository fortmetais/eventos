type EventReference = { id: string; slug?: string | null };

export function eventReference(event: EventReference) {
  return event.slug || event.id;
}

export function findEventByReference<T extends EventReference>(
  events: readonly T[] | null | undefined,
  reference: string | null | undefined,
) {
  if (!reference) return undefined;
  return events?.find(
    (event) => event.id === reference || event.slug === reference,
  );
}

export function publicEventPath(event: EventReference) {
  return `/eventos/${encodeURIComponent(eventReference(event))}`;
}

export function normalizeEventSlug(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, "-");
}
