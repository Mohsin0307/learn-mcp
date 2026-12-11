# Step 02 notes: Designing Good Tools

**Live `/mcp` URL:** `<fill in after you deploy, e.g. https://learn-mcp-step-02.<your-subdomain>.workers.dev/mcp>`

## What I built

A remote MCP server on Cloudflare Workers, in TypeScript, with four notes tools. The notes live in a Workers KV namespace bound as `NOTES`, so every copy of the Worker reads the same notes.

| Tool | What it does | Annotations |
|---|---|---|
| `list_notes` | Lists notes, newest first. Optional `customer` filter and a `limit`. Returns ids, customers, times and previews. | `readOnlyHint: true` |
| `get_note` | Reads the full text of one note by id. | `readOnlyHint: true` |
| `create_note` | Saves a new note with a customer and text. Returns the new id. | `destructiveHint: false`, `idempotentHint: false` |
| `delete_note` | Deletes one note by id. | `destructiveHint: true` |

Each tool returns a short text summary for the model and `structuredContent` that matches a declared `outputSchema`. When a note is missing or the input is empty, the tool returns `isError: true` with a next step, not a thrown exception.

## Why KV and not memory

Cloudflare runs many copies of a Worker and can stop any copy at any time. A note held in a variable would exist in one copy only, or vanish. Workers KV is a store outside the Worker, so the next call reads the same data. KV is eventually consistent: a new note can take up to a minute to reach other regions. That is fine for notes.

## How the files fit together

- `src/index.ts` makes one MCP handler per request, with `env` in the closure, so the tools can reach `env.NOTES`.
- `src/server.ts` builds a fresh `McpServer` per request and registers the four tools. It holds the names, descriptions, schemas and annotations.
- `src/notes.ts` is storage only: it makes ids, and reads and writes notes in KV. It has no MCP code.
- `src/bad-design-example.ts` is a deliberately bad tool. Nothing imports it; it is there to compare with `server.ts`.
- `TOOL-DESIGN-COMPARISON.md` explains the difference in words.

## Create the KV namespace (once)

```bash
npx wrangler kv namespace create NOTES
```

Wrangler prints an `id`. Paste it into `kv_namespaces` in `wrangler.jsonc`, in place of the placeholder of zeros. The binding name `NOTES` must stay the same, because the code reads `env.NOTES`.

## Run it locally

```bash
npm install
npm run dev      # http://localhost:8787/mcp
```

Local runs use a local KV store, so the namespace id does not matter for `npm run dev` and `npm test`.

## Check it

```bash
npm run typecheck   # wrangler types && tsc, no output means pass
npm test            # 5 tests: create, read, list, delete, 10 concurrent creates
```

## Deploy it

```bash
npm run deploy
```

The MCP URL is the printed URL plus `/mcp`. Add it as a custom connector in claude.ai or Claude Desktop, and as a custom MCP server in ChatGPT.

## Prompts to test tool selection

1. "Save a note for Karachi Foods: Ali wants the price list on Friday."
2. "What notes do we have for Karachi Foods?"
3. "Read me the full note about the price list."
4. "Delete that note, I added it to the wrong customer."
5. "Show me every note we have, newest first."

The model should call `create_note`, then `list_notes`, then `get_note`, then `delete_note`, then `list_notes`. A well-described toolset gets those calls right without hints from the user.

## Choices I made

- `createMcpHandler` from `agents/mcp/server`, stateless, no Durable Object. The handler is made per request because the tools need `env`.
- Read and write tools are separate tools, as the Anthropic Directory review rules require.
- Ids look like `note_3f9a1c2b` and the schema uses a regex, so a made-up id fails before it reaches KV.
- `list_notes` returns previews, not full texts, to keep the reply small. `get_note` returns one full note.
- No secrets in this step. `.dev.vars.example` is a placeholder only.
