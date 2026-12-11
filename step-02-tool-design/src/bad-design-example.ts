/**
 * A deliberately bad tool. This file is NOT used by the Worker.
 *
 * It exists so the difference is visible in code. Compare it with the
 * four tools in `server.ts`, and read TOOL-DESIGN-COMPARISON.md.
 *
 * What is wrong here:
 *  - One vague name, "notes", for four different jobs.
 *  - A description the model cannot use: "Notes."
 *  - One loose input schema: every field is optional and untyped in
 *    meaning, so a wrong call still passes validation.
 *  - No output schema, so the host cannot check the result.
 *  - No annotations, so the host cannot tell a read from a delete.
 *  - A reply of "ok", which tells the model nothing to work with.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function createBadlyDesignedServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-bad-design", version: "1.0.0" });

  server.registerTool(
    "notes",
    {
      description: "Notes.",
      inputSchema: z.object({
        action: z.string().describe("What to do."),
        id: z.string().optional(),
        data: z.string().optional(),
      }),
    },
    async () => {
      // No error message, no id, no structured content.
      return { content: [{ type: "text" as const, text: "ok" }] };
    },
  );

  return server;
}
