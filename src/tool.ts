import type { z } from "zod";
import type { ToolResult } from "./report.js";

/**
 * Una tool = nombre + descripción + schema de entrada + función.
 * La misma definición la usan el servidor MCP (src/server.ts) y el CLI (src/cli.ts).
 *
 * La DESCRIPCIÓN es clave: es lo que lee el modelo para decidir cuándo llamarla.
 */
export type ToolDef<S extends z.ZodRawShape = z.ZodRawShape> = {
  name: string;
  title: string;
  description: string;
  shape: S;
  /** Pistas para el cliente: todas nuestras tools son de solo lectura. */
  annotations: { readOnlyHint: boolean; openWorldHint: boolean };
  run: (args: z.output<z.ZodObject<S>>) => Promise<ToolResult>;
};

export const defineTool = <S extends z.ZodRawShape>(d: ToolDef<S>) => d;
