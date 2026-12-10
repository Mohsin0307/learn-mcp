# Step 01 notes: Hello World

**Live `/mcp` URL:** `<fill in after you deploy, e.g. https://learn-mcp-step-01.<your-subdomain>.workers.dev/mcp>`

## What I built

A small remote MCP server on Cloudflare Workers, in TypeScript. It serves MCP over Streamable HTTP at `/mcp` and has two tools:

- `greet(name)` returns a friendly greeting that uses the name.
- `get_time(timezone?)` returns the current date and time. It uses UTC when the time zone is left out, and returns a clear error for an unknown zone.

Both tools are read-only. Both return a short text reply and structured content that matches a declared output schema.

## How it works, in brief

`src/index.ts` creates the MCP handler once, when the Worker starts. The handler holds no request data. For each request it calls `createServer()` in `src/server.ts`, which builds a new `McpServer` and registers the tools on it. So no state is shared between requests, and any copy of the Worker can answer any request. The Worker keeps no data in memory: that matters because the MCP spec (2026-07-28) has no protocol sessions.

The request shape matters too. Since 2026-07-28 there is no `initialize` handshake. A client sends the protocol version and its capabilities on every request: in the `Mcp-Protocol-Version` and `Mcp-Method` headers, and in the `io.modelcontextprotocol/...` keys of `params._meta`. If those disagree, the server answers 400. The test shows the correct shape.

## Run it locally

```bash
npm install
npm run dev      # http://localhost:8787/mcp
```

Open the MCP Inspector against `http://localhost:8787/mcp`, choose "Streamable HTTP" as the transport, then list the tools and call `greet` and `get_time`.

## Check it

```bash
npm run typecheck   # wrangler types && tsc, no output means pass
npm test            # 20 concurrent greet calls, each must keep its own name
```

## Deploy it

```bash
npx wrangler login
npm run deploy
```

`wrangler deploy` prints the live URL. The MCP URL is that URL plus `/mcp`. Then add it as a custom connector in claude.ai or Claude Desktop, and as a custom MCP server in ChatGPT.

## Choices I made

- `createMcpHandler` from `agents/mcp/server`, not the deprecated `McpAgent` class. It needs no Durable Object, because it is stateless.
- `@cloudflare/vitest-plugin` for tests, so they run in the real Workers runtime.
- A plain text page at `/` so you can check the Worker is live in a browser without a client.
- No secrets in this step. `.dev.vars.example` is a placeholder, and `.dev.vars` stays out of git.
