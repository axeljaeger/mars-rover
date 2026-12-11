/// <reference types="webmcp-types" />
import { DestroyRef, DOCUMENT, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { z } from 'zod';

/**
 * WebMCP lets the page expose *tools* to an AI agent running in the browser
 * (`document.modelContext.registerTool`, Chrome 160 / origin trial).
 *
 * Conventions used here:
 * - Input is described **and validated** with a zod schema. The agent sees the
 *   JSON Schema, but the tool never trusts the agent: input is parsed again
 *   before `execute` runs.
 * - Tools are registered by the component that owns the feature and are
 *   unregistered (via AbortSignal) when it is destroyed, so the agent only sees
 *   tools that make sense on the current page.
 * - Tools call the same store/API methods as the UI, so the user watches the
 *   agent work in the real interface.
 */
export interface WebMcpToolDefinition<TInput extends z.ZodType> {
  /** snake_case, unique per page. */
  name: string;
  /** What the tool does and when to use it. Written for a language model. */
  description: string;
  input: TInput;
  annotations?: WebMCP.ToolAnnotations;
  execute: (input: z.output<TInput>, options: { signal: AbortSignal }) => unknown;
}

/** An empty input object, for tools without parameters. */
export const NoInput = z.object({});

/** JSON Schema for the agent: inlined (no `$ref` to named components) and describing the *input* side. */
export function toToolInputSchema(schema: z.ZodType): object {
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema, {
    io: 'input',
    metadata: z.registry(),
    unrepresentable: 'any',
  });
  return jsonSchema;
}

/**
 * Registers WebMCP tools for the lifetime of the calling component/service.
 * No-op on the server and in browsers without WebMCP.
 *
 * Must be called in an injection context.
 */
export function registerWebMcpTools(...tools: WebMcpToolDefinition<z.ZodType>[]): void {
  const modelContext = isPlatformBrowser(inject(PLATFORM_ID)) ? inject(DOCUMENT).modelContext : undefined;
  if (!modelContext) return;

  const registration = new AbortController();
  inject(DestroyRef).onDestroy(() => registration.abort());

  const registered = Promise.all(
    tools.map((tool) =>
      modelContext.registerTool(
        {
          name: tool.name,
          description: tool.description,
          inputSchema: toToolInputSchema(tool.input),
          annotations: tool.annotations,
          execute: async (rawInput: unknown, { signal }: { signal: AbortSignal }) => {
            const input = tool.input.safeParse(rawInput ?? {});
            if (!input.success) {
              // Returned, not thrown: the agent gets actionable feedback and can retry.
              return { error: 'Invalid input', issues: z.treeifyError(input.error) };
            }
            return (await tool.execute(input.data, { signal })) ?? { ok: true };
          },
        },
        { signal: registration.signal },
      ),
    ),
  );
  // Tell agents that ask for tools right now to wait for the async registration.
  modelContext.waitForToolsUntil(registered);
  registered.catch((error) => console.error('WebMCP tool registration failed', error));
}

/** Infers the input type for a single tool definition. */
export const defineTool = <TInput extends z.ZodType>(tool: WebMcpToolDefinition<TInput>) =>
  tool as unknown as WebMcpToolDefinition<z.ZodType>;
