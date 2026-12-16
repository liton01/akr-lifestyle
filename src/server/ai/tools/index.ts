import "server-only";
import type { AiTool } from "../registry";
import { actionTools } from "./actions";
import { inventoryTools } from "./inventory";
import { orderTools } from "./orders";
import { reportTools } from "./reports";
import { salesTools } from "./sales";

/**
 * Every AKR AI tool. To add one, define it with defineTool() in the matching file and add it to
 * that file's list; the registry handles permissions, validation, logging and the AI wiring.
 * There is deliberately no tool that runs SQL, changes permissions or settings, or moves money.
 */
export const AI_TOOLS: readonly AiTool[] = [...orderTools, ...inventoryTools, ...salesTools, ...reportTools, ...actionTools] as unknown as readonly AiTool[];

export function findTool(name: string): AiTool | undefined {
  return AI_TOOLS.find((t) => t.name === name);
}
