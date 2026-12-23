/** Default chat model for Officer Intel, Notes intake, and chat-video vision parsing. */
export const DEFAULT_OFFICER_INTEL_MODEL_ID = "gpt-6-luna";

/**
 * OpenAI reasoning-family models (GPT-5+ non-chat, GPT-6+) need explicit
 * `reasoning_effort: "none"` for GPT-4.x-style drop-in behavior (latency, sampling).
 */
export function openAiReasoningParityProviderOptions(
  modelId: string,
): { openai: { reasoningEffort: "none" } } | undefined {
  if (!modelId.startsWith("gpt-")) {
    return undefined;
  }
  const match = /^gpt-(\d+)(?:\.(\d+))?(?:-(.+))?$/.exec(modelId);
  if (!match) {
    return undefined;
  }
  const major = Number(match[1]);
  const minor = match[2] != null ? Number(match[2]) : 0;
  const variant = match[3] ?? "";
  if (variant.startsWith("chat")) {
    return undefined;
  }
  if (major >= 6 || (major === 5 && minor >= 1) || major === 5) {
    return { openai: { reasoningEffort: "none" } };
  }
  return undefined;
}