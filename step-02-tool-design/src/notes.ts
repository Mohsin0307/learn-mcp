/**
 * Notes storage for Stockroom.
 *
 * This file knows only one thing: how a note is saved and read in
 * Workers KV. It has no MCP code and no zod schemas. The tools in
 * `server.ts` describe a note to the model; this file stores it.
 *
 * Why KV and not memory: Cloudflare can run many copies of this Worker,
 * and it can stop any copy at any time. A note kept in a variable in
 * memory would vanish, or exist in one copy only. KV is a store that
 * every copy can read, so the next tool call sees the same notes.
 */

/** A note that belongs to one Stockroom customer. */
export interface Note {
  /** Stable id, for example "note_3f9a1c2b". */
  id: string;
  /** The customer the note is about, for example "Karachi Foods". */
  customer: string;
  /** The full note text. */
  text: string;
  /** ISO 8601 time the note was saved. */
  createdAt: string;
}

/**
 * The id shape the model must send. The schema in `server.ts` uses the
 * same pattern, so a wrong id fails before it reaches KV.
 */
export const NOTE_ID_PATTERN = /^note_[a-z0-9]{8}$/;

/** How many notes one call may read. Keeps CPU and KV reads small. */
export const MAX_NOTES_PER_CALL = 50;

/** Every note key starts with this, so `list` can find all of them. */
const KEY_PREFIX = "note:";

/** Turn a note id into the KV key. */
function noteKey(id: string): string {
  return `${KEY_PREFIX}${id}`;
}

/** Make a new random id. randomUUID is available in Workers. */
export function newNoteId(): string {
  const hex = crypto.randomUUID().replace(/-/g, "");
  return `note_${hex.slice(0, 8)}`;
}

/** The first 120 characters of the text, with "..." when it is cut. */
export function preview(text: string, length = 120): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= length ? clean : `${clean.slice(0, length)}...`;
}

/** Save a new note and return it. */
export async function createNote(
  kv: KVNamespace,
  customer: string,
  text: string,
): Promise<Note> {
  const note: Note = {
    id: newNoteId(),
    customer,
    text,
    createdAt: new Date().toISOString(),
  };

  await kv.put(noteKey(note.id), JSON.stringify(note));
  return note;
}

/** Read one note. Returns null when no note has that id. */
export async function readNote(
  kv: KVNamespace,
  id: string,
): Promise<Note | null> {
  const note = await kv.get<Note>(noteKey(id), "json");
  return note ?? null;
}

/** Delete one note. Returns false when no note has that id. */
export async function removeNote(
  kv: KVNamespace,
  id: string,
): Promise<boolean> {
  const note = await readNote(kv, id);
  if (note === null) return false;

  await kv.delete(noteKey(id));
  return true;
}

/**
 * Read every note, newest first, and filter by customer.
 * `total` counts the matches before the limit is applied.
 */
export async function listNotes(
  kv: KVNamespace,
  options: { customer?: string; limit: number },
): Promise<{ notes: Note[]; total: number }> {
  const ids: string[] = [];
  let cursor: string | undefined = undefined;

  // KV lists keys in pages. Read pages until the work is done or the
  // cap is reached. The cap keeps one call inside the CPU budget.
  while (ids.length < MAX_NOTES_PER_CALL) {
    const page: KVNamespaceListResult<unknown, string> = await kv.list({
      prefix: KEY_PREFIX,
      limit: 100,
      cursor,
    });
    for (const key of page.keys) {
      ids.push(key.name.slice(KEY_PREFIX.length));
    }
    if (page.list_complete) break;
    cursor = page.cursor;
  }

  const stored = await Promise.all(
    ids.slice(0, MAX_NOTES_PER_CALL).map((id) => readNote(kv, id)),
  );

  const wanted = options.customer?.toLowerCase();
  const matches = stored.filter(
    (note): note is Note =>
      note !== null &&
      (wanted === undefined || note.customer.toLowerCase().includes(wanted)),
  );

  matches.sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  );

  return { notes: matches.slice(0, options.limit), total: matches.length };
}
