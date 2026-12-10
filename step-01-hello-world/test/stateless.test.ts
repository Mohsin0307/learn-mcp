import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";

const MCP_URL = "https://example.com/mcp";

/**
 * Send one real MCP `tools/call` request to the Worker.
 * `exports.default` is the Worker's own fetch handler, so this tests HTTP,
 * routing and the MCP handler together, the same path a Claude client uses.
 *
 * Since the 2026-07-28 spec there is no handshake. Every request carries the
 * protocol version and the client capabilities:
 *  - in the `Mcp-Protocol-Version` and `Mcp-Method` HTTP headers, and
 *  - in the namespaced keys of the request's `_meta`.
 * The server rejects a request when those disagree.
 */
function callGreet(requestId: number, name: string): Promise<Response> {
  return exports.default.fetch(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/call",
      "mcp-name": "greet",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: requestId,
      method: "tools/call",
      params: {
        name: "greet",
        arguments: { name },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": {
            name: "step-01-test",
            version: "1.0.0",
          },
        },
      },
    }),
  });
}

it("keeps 20 concurrent greet calls separate", async () => {
  // Twenty different names, all in flight at the same time.
  const names = Array.from({ length: 20 }, (_, index) => `learner-${index}`);

  const responses = await Promise.all(
    names.map((name, index) => callGreet(index + 1, name)),
  );

  const bodies = await Promise.all(responses.map((response) => response.text()));

  responses.forEach((response) => {
    expect(response.status).toBe(200);
  });

  // Every reply must use its own name, and no other name from the batch.
  bodies.forEach((body, index) => {
    expect(body).toContain(`Hello, learner-${index}!`);

    for (const other of names) {
      if (other !== names[index]) {
        // Check the whole greeting, not just the name: "learner-1" is a
        // part of "learner-10", so a bare name check would give a false hit.
        expect(body).not.toContain(`Hello, ${other}!`);
      }
    }
  });
});
