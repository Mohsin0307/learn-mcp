import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";

const MCP_URL = "https://example.com/mcp";

/**
 * One tool result, as the SDK sends it back.
 * `isError` is absent on success.
 */
interface ToolResult {
  isError?: boolean;
  content?: Array<{ type: string; text?: string }>;
  // Each tool returns a different shape, so the test reads it loosely.
  structuredContent?: Record<string, unknown>;
}

/**
 * Send one real MCP `tools/call` request to the Worker.
 *
 * `exports.default` is the Worker's own fetch handler, so this tests HTTP,
 * routing, the MCP handler and the KV binding together, the same path a
 * Claude client uses.
 *
 * Since the 2026-07-28 spec there is no handshake. Every request carries
 * the protocol version, the method and the tool name in HTTP headers, and
 * the protocol version and client info in `params._meta`.
 */
async function callTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ status: number; result: ToolResult }> {
  const response = await exports.default.fetch(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/call",
      "mcp-name": name,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": {
            name: "step-02-test",
            version: "1.0.0",
          },
        },
      },
    }),
  });

  const body = await response.text();

  // The handler answers with one JSON body, or with an SSE stream when it
  // sends an extra message first. Accept both shapes.
  const envelope = body.trim().startsWith("{")
    ? JSON.parse(body)
    : JSON.parse(
        body
          .split("\n")
          .find((line) => line.startsWith("data:"))!
          .slice("data:".length)
          .trim(),
      );

  return { status: response.status, result: envelope.result as ToolResult };
}

/** The text of the first content block, which is what a model reads. */
function textOf(result: ToolResult): string {
  return result.content?.[0]?.text ?? "";
}

it("saves a note and reads the same text back", async () => {
  const text = "Called Ali at Karachi Foods, wants a price list on Friday.";

  const created = await callTool("create_note", {
    customer: "Karachi Foods",
    text,
  });

  expect(created.status).toBe(200);
  expect(created.result.isError).toBeFalsy();

  const note = created.result.structuredContent?.note as {
    id: string;
    customer: string;
    text: string;
    createdAt: string;
  };

  // The id shape is part of the contract, so check it.
  expect(note.id).toMatch(/^note_[a-z0-9]{8}$/);
  expect(note.customer).toBe("Karachi Foods");
  expect(note.text).toBe(text);

  const read = await callTool("get_note", { id: note.id });

  expect(read.result.isError).toBeFalsy();
  expect(textOf(read.result)).toContain(text);
  expect(textOf(read.result)).toContain(note.id);
});

it("lists notes newest first and filters by customer", async () => {
  // A unique customer name, so this test does not see notes from other
  // tests that share the same local KV store.
  const customer = `Filter Foods ${Date.now()}`;

  const first = await callTool("create_note", {
    customer,
    text: "First note for this customer.",
  });
  const second = await callTool("create_note", {
    customer: `${customer} Branch`,
    text: "Second note for this customer.",
  });
  await callTool("create_note", {
    customer: "Someone Else Ltd",
    text: "This note must not match the filter.",
  });

  const listed = await callTool("list_notes", { customer, limit: 10 });
  const notes = listed.result.structuredContent?.notes as Array<{
    id: string;
    customer: string;
    preview: string;
  }>;

  expect(listed.result.isError).toBeFalsy();
  expect(notes).toHaveLength(2);

  const ids = notes.map((note) => note.id);
  const firstId = (first.result.structuredContent?.note as { id: string }).id;
  const secondId = (second.result.structuredContent?.note as { id: string }).id;

  expect(ids).toContain(firstId);
  expect(ids).toContain(secondId);
  expect(ids[0]).toBe(secondId); // newest first

  // The total counts the matches, and the other customer is not included.
  expect(listed.result.structuredContent?.total).toBe(2);
  const customers = notes.map((note) => note.customer);
  expect(customers).not.toContain("Someone Else Ltd");
});

it("returns a recoverable error for an unknown note id", async () => {
  const missingId = "note_00000000";

  const read = await callTool("get_note", { id: missingId });

  expect(read.status).toBe(200);
  expect(read.result.isError).toBe(true);
  expect(textOf(read.result)).toContain(missingId);
  expect(textOf(read.result)).toContain("list_notes");

  const deleted = await callTool("delete_note", { id: missingId });

  expect(deleted.result.isError).toBe(true);
  expect(textOf(deleted.result)).toContain("list_notes");
});

it("deletes a note once and reports the second delete", async () => {
  const created = await callTool("create_note", {
    customer: "Delete Test Ltd",
    text: "This note is removed by the test.",
  });
  const id = (created.result.structuredContent?.note as { id: string }).id;

  const deleted = await callTool("delete_note", { id });

  expect(deleted.result.isError).toBeFalsy();
  expect(deleted.result.structuredContent?.deletedId).toBe(id);

  const read = await callTool("get_note", { id });
  expect(read.result.isError).toBe(true);

  const again = await callTool("delete_note", { id });
  expect(again.result.isError).toBe(true);
});

it("keeps 10 concurrent create_note calls separate", async () => {
  const textFor = (index: number) => `Concurrent note number ${index}.`;

  const created = await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      callTool("create_note", {
        customer: `Concurrent Customer ${index}`,
        text: textFor(index),
      }),
    ),
  );

  const notes = created.map(
    (item) =>
      item.result.structuredContent?.note as {
        id: string;
        customer: string;
        text: string;
      },
  );

  // Ten different ids, or two notes shared one KV key.
  expect(new Set(notes.map((note) => note.id)).size).toBe(10);

  // Every note keeps its own text.
  notes.forEach((note, index) => {
    expect(note.customer).toBe(`Concurrent Customer ${index}`);
    expect(note.text).toBe(textFor(index));
  });

  // And each id reads back its own note, not a neighbour's.
  const reads = await Promise.all(
    notes.map((note) => callTool("get_note", { id: note.id })),
  );

  reads.forEach((read, index) => {
    expect(textOf(read.result)).toContain(textFor(index));
  });
});
