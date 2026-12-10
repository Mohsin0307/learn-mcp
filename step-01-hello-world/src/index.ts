import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

/**
 * The MCP handler is made once, when the Worker starts.
 * It holds no request data. For each request it calls `createServer()`,
 * which builds a fresh server and its tools.
 */
const handler = createMcpHandler(createServer);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // A small human-readable page at the root, so you can check the
    // Worker is live in a browser. It is not part of MCP.
    if (url.pathname === "/") {
      return new Response(
        "Stockroom hello server is running. The MCP endpoint is at /mcp.",
        { headers: { "content-type": "text/plain; charset=utf-8" } },
      );
    }

    // Everything else goes to the MCP handler, which serves /mcp and
    // answers 404 for any other path.
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
