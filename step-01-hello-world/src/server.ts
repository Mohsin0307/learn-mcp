import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * Build a fresh MCP server and register our tools on it.
 *
 * `createMcpHandler` calls this function once per request. That is why the
 * server is made here and not at module level: two requests at the same time
 * must never share one server object.
 */
export function createServer(): McpServer {
  const server = new McpServer(
    { name: "learn-mcp-step-01", version: "1.0.0" },
    {
      instructions:
        "This server has two small tools. Use greet to say hello to a person, and get_time for the current date and time.",
    },
  );

  // Tool 1: greet. A required name, and a friendly sentence back.
  server.registerTool(
    "greet",
    {
      title: "Greet a person",
      description:
        "Return a friendly greeting for one person. Give it a name and it answers with a short sentence that uses that name.",
      inputSchema: z.object({
        name: z
          .string()
          .min(1)
          .max(80)
          .describe('The name of the person to greet, for example "Ayesha".'),
      }),
      outputSchema: z.object({
        name: z.string(),
        greeting: z.string(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      const cleanName = name.trim();

      // The schema allows one character, but it could be a space.
      // Return a clear error the model can recover from, not an exception.
      if (cleanName.length === 0) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "The name was empty. Call greet again with a real name, for example \"Ayesha\".",
            },
          ],
        };
      }

      const greeting = `Hello, ${cleanName}! Welcome to Stockroom's MCP server.`;

      return {
        content: [{ type: "text" as const, text: greeting }],
        structuredContent: { name: cleanName, greeting },
      };
    },
  );

  // Tool 2: get_time. An optional time zone, so the model picks it only when needed.
  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Return the current date and time. Leave the timezone out to get UTC, or pass an IANA time zone name such as \"Asia/Karachi\".",
      inputSchema: z.object({
        timezone: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe(
            'IANA time zone name, for example "Asia/Karachi" or "Europe/London". Defaults to "UTC".',
          ),
      }),
      outputSchema: z.object({
        timezone: z.string(),
        iso: z.string(),
        formatted: z.string(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const zone = timezone?.trim() || "UTC";
      const now = new Date();

      let formatted: string;
      try {
        formatted = new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);
      } catch {
        // Intl throws on unknown zones. Turn that into a readable error.
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Unknown time zone "${zone}". Use an IANA name such as "Asia/Karachi", or leave the timezone out for UTC.`,
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: `The current time in ${zone} is ${formatted}.`,
          },
        ],
        structuredContent: { timezone: zone, iso: now.toISOString(), formatted },
      };
    },
  );

  return server;
}
