# Tool design: a bad toolset and a good one

The model never reads this code. It sees only each tool's name, description, input schema and annotations. Those four things decide whether the model calls the right tool with the right arguments. Below is the same job done badly, then done well.

The bad version is in `src/bad-design-example.ts`. The good version is the four tools in `src/server.ts`.

## The bad tool

```ts
server.registerTool("notes", {
  description: "Notes.",
  inputSchema: z.object({
    action: z.string(),
    id: z.string().optional(),
    data: z.string().optional(),
  }),
}, async () => ({ content: [{ type: "text", text: "ok" }] }));
```

| Problem | Effect |
|---|---|
| One name, `notes`, for four jobs | The model cannot tell a read from a delete, so it guesses. |
| Description `"Notes."` | Says nothing about when to call it, so it competes with every other tool. |
| Four loose fields | `action` accepts any text, so a misspelled or invented action still passes. Nothing is required, so a call with no arguments is valid. |
| No `outputSchema` | The host cannot check the result, and the next turn has no reliable data. |
| No annotations | The host cannot tell that a call may delete data, so it may not ask for a confirmation. |
| Reply `"ok"` | The model gets no id, no customer, no hint about what changed. |

The likely failure: the user says "delete the Karachi note". The model calls `notes` with `action: "delete"` and no id, the tool replies `ok`, and the note is still there. Or worse: with a loose `data` field, the model sends a new note and believes it replaced the old one.

## The good toolset

Four narrow tools, each with one job:

- `list_notes(customer?, limit)` — ids and previews, newest first.
- `get_note(id)` — one full note.
- `create_note(customer, text)` — saves and returns the new id.
- `delete_note(id)` — deletes one note, marked `destructiveHint: true`.

What makes them better:

1. **Names say the job.** `list_notes` and `get_note` differ in one word, and that word is the difference in behaviour. The model has to choose between two clear options, not decode one vague tool.
2. **Descriptions say when, and when not.** `list_notes` says it gives previews and does not search the text, and it names the next tool: "call get_note with an id". `get_note` and `delete_note` both say to call `list_notes` first when the id is unknown. This is the "use the other tool instead" rule.
3. **Schemas are guardrails.** `customer` is required, at most 80 characters. `text` is at most 2000. `limit` is an integer from 1 to 50 with a default of 20. `id` must match `^note_[a-z0-9]{8}$`, so an invented id such as `"1234"` fails before it touches KV, and the model gets a message it can fix.
4. **Structured output.** Each tool returns text plus `structuredContent` that matches an `outputSchema`. A host can validate it, and the model has exact ids and times to use in the next call.
5. **Annotations tell the host what is safe.** `readOnlyHint` on the two read tools lets the host auto-approve them. `destructiveHint: true` on `delete_note` makes the host ask for confirmation. Claude and ChatGPT use these hints for permission prompts, not for choosing a tool.
6. **Errors are results, not exceptions.** A missing note returns `isError: true` with "No note has the id ... Call list_notes to get a current id, then call get_note again." The model can recover in one step. An exception would only end the call.
7. **Read and write are separate tools.** The Anthropic Directory review rejects one tool that does both GET and DELETE, even if the description warns about it.

## What to take to the next step

- Write the description for a reader who cannot see the code, and add "does not ..." where a neighbouring tool could be confused.
- Put every limit you can into the schema: required fields, lengths, regexes, enums, defaults.
- Return text for humans and structured content for hosts.
- Mark every read tool `readOnlyHint`, and every delete `destructiveHint`.
- Make every error say what to do next.
- Split reads and writes into different tools.
