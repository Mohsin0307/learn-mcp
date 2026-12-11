import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

/**
 * The tools need the NOTES KV binding, and the binding arrives in `env`
 * on each request. `createMcpHandler` does not pass `env` to its server
 * factory, so the handler is made for each request here, with `env`
 * captured in the closure.
 *
 * This keeps the Worker stateless. A handler holds no request data, and
 * every request gets its own server, its own tools and its own `env`.
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // A small page at the root, so you can check the Worker is live in a
    // browser. It is not part of MCP.
    if (url.pathname === "/") {
      return new Response(
        "Stockroom notes server is running. The MCP endpoint is at /mcp.",
        { headers: { "content-type": "text/plain; charset=utf-8" } },
      );
    }

    // Everything else goes to the MCP handler, which serves /mcp and
    // answers 404 for any other path.
    const handler = createMcpHandler(() => createServer(env));
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
