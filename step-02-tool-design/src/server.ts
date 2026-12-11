import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  NOTE_ID_PATTERN,
  createNote,
  listNotes,
  preview,
  readNote,
  removeNote,
} from "./notes";

/**
 * Build a fresh MCP server for one request and register the notes tools.
 *
 * The server takes `env` so the tools can reach the NOTES KV binding.
 * `createMcpHandler` calls this function once per request, so two
 * requests never share a server object or a note in memory.
 */
export function createServer(env: Env): McpServer {
  const kv = env.NOTES;

  const server = new McpServer(
    { name: "learn-mcp-step-02", version: "1.0.0" },
    {
      instructions:
        "Notes tools for Stockroom's sales reps. Call list_notes to see the ids of saved notes, get_note to read one note in full, create_note to save a new note, and delete_note to remove one. Note ids are not guessable, so always get an id from list_notes first.",
    },
  );

  // ---------------------------------------------------------------------
  // Read tool 1: list_notes
  // ---------------------------------------------------------------------
  server.registerTool(
    "list_notes",
    {
      title: "List customer notes",
      description:
        "List saved notes about Stockroom's customers, newest first. Each item has the note id, the customer, the saved time and a short preview of the text. Use this tool to find a note id. It does not read the full text and it does not search inside the note text; call get_note with an id to read one note in full.",
      inputSchema: z.object({
        customer: z
          .string()
          .min(1)
          .max(80)
          .optional()
          .describe(
            'Keep only notes whose customer name contains this text, for example "Karachi". Leave it out to list all customers.',
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe("Maximum number of notes to return. The cap is 50."),
      }),
      outputSchema: z.object({
        notes: z.array(
          z.object({
            id: z.string(),
            customer: z.string(),
            createdAt: z.string(),
            preview: z.string(),
          }),
        ),
        total: z.number().int(),
        returned: z.number().int(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ customer, limit }) => {
      const { notes, total } = await listNotes(kv, { customer, limit });
      const returned = notes.length;

      const lines =
        returned === 0
          ? [
              "No notes match this request. Call create_note to save a new note, or call list_notes again without a customer filter.",
            ]
          : [
              `Showing ${returned} of ${total} note(s), newest first:`,
              ...notes.map(
                (note) =>
                  `- ${note.id} | ${note.customer} | ${note.createdAt} | ${preview(note.text)}`,
              ),
              "Call get_note with one id to read the full text.",
            ];

      return {
        content: [{ type: "text" as const, text: lines.join("\n") }],
        structuredContent: {
          notes: notes.map((note) => ({
            id: note.id,
            customer: note.customer,
            createdAt: note.createdAt,
            preview: preview(note.text),
          })),
          total,
          returned,
        },
      };
    },
  );

  // ---------------------------------------------------------------------
  // Read tool 2: get_note
  // ---------------------------------------------------------------------
  server.registerTool(
    "get_note",
    {
      title: "Read one customer note",
      description:
        "Read the full text of one saved note. Give it an id in the form note_ followed by 8 letters or digits, as returned by list_notes. If you do not know the id, call list_notes first. This tool changes nothing.",
      inputSchema: z.object({
        id: z
          .string()
          .regex(NOTE_ID_PATTERN)
          .describe(
            'The note id from list_notes, for example "note_3f9a1c2b".',
          ),
      }),
      outputSchema: z.object({
        note: z.object({
          id: z.string(),
          customer: z.string(),
          text: z.string(),
          createdAt: z.string(),
        }),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const note = await readNote(kv, id);

      // A missing note is not an exception. It is a result the model can
      // act on: read the id list, then call again with a real id.
      if (note === null) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `No note has the id "${id}". Call list_notes to get a current id, then call get_note again.`,
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: `Note ${note.id} about ${note.customer}, saved ${note.createdAt}:\n${note.text}`,
          },
        ],
        structuredContent: { note },
      };
    },
  );

  // ---------------------------------------------------------------------
  // Write tool: create_note
  // ---------------------------------------------------------------------
  server.registerTool(
    "create_note",
    {
      title: "Save a new customer note",
      description:
        "Save a new note about a Stockroom customer, for example \"Called Ali at Karachi Foods, wants a price list on Friday\". Put the customer name in `customer` and the whole note in `text`. The tool returns the new note id, so a later get_note or delete_note call can use it. This tool adds data; it never changes or deletes an existing note.",
      inputSchema: z.object({
        customer: z
          .string()
          .min(1)
          .max(80)
          .describe(
            'The customer the note is about, for example "Karachi Foods".',
          ),
        text: z
          .string()
          .min(1)
          .max(2000)
          .describe(
            "The full note text, in the words of the sales rep. Keep it under 2000 characters.",
          ),
      }),
      outputSchema: z.object({
        note: z.object({
          id: z.string(),
          customer: z.string(),
          text: z.string(),
          createdAt: z.string(),
        }),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ customer, text }) => {
      const cleanCustomer = customer.trim();
      const cleanText = text.trim();

      // The schema allows a string of spaces only. Catch that here,
      // before an empty note is saved.
      if (cleanCustomer.length === 0 || cleanText.length === 0) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "The customer name and the note text must both hold real words. Call create_note again with a customer name and a note text.",
            },
          ],
        };
      }

      const note = await createNote(kv, cleanCustomer, cleanText);

      return {
        content: [
          {
            type: "text" as const,
            text: `Saved note ${note.id} about ${note.customer}. Use this id with get_note or delete_note.`,
          },
        ],
        structuredContent: { note },
      };
    },
  );

  // ---------------------------------------------------------------------
  // Write tool: delete_note
  // ---------------------------------------------------------------------
  server.registerTool(
    "delete_note",
    {
      title: "Delete one customer note",
      description:
        "Delete one saved note for good. Give it an id in the form note_ followed by 8 letters or digits, as returned by list_notes. If you do not know the id, call list_notes first, because a deleted note cannot be restored. Deleting the same id twice returns an error, not a crash.",
      inputSchema: z.object({
        id: z
          .string()
          .regex(NOTE_ID_PATTERN)
          .describe(
            'The note id from list_notes, for example "note_3f9a1c2b".',
          ),
      }),
      outputSchema: z.object({
        deletedId: z.string(),
        customer: z.string(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const note = await readNote(kv, id);

      if (note === null) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `No note has the id "${id}", so nothing was deleted. Call list_notes to get a current id, then call delete_note again.`,
            },
          ],
        };
      }

      await removeNote(kv, id);

      return {
        content: [
          {
            type: "text" as const,
            text: `Deleted note ${id} about ${note.customer}.`,
          },
        ],
        structuredContent: { deletedId: id, customer: note.customer },
      };
    },
  );

  return server;
}
