import { describe, expect, it } from "vitest";

import {
  DEFAULT_OFFICER_INTEL_MODEL_ID,
  openAiReasoningParityProviderOptions,
} from "./llm-config.shared";

describe("DEFAULT_OFFICER_INTEL_MODEL_ID", () => {
  it("points at gpt-6-luna", () => {
    expect(DEFAULT_OFFICER_INTEL_MODEL_ID).toBe("gpt-6-luna");
  });
});

describe("openAiReasoningParityProviderOptions", () => {
  it("sets reasoningEffort none for gpt-6-luna", () => {
    expect(openAiReasoningParityProviderOptions("gpt-6-luna")).toEqual({
      openai: { reasoningEffort: "none" },
    });
  });

  it("sets reasoningEffort none for GPT-5 reasoning models", () => {
    expect(openAiReasoningParityProviderOptions("gpt-5.6-luna")).toEqual({
      openai: { reasoningEffort: "none" },
    });
  });

  it("skips legacy GPT-4.x chat models", () => {
    expect(openAiReasoningParityProviderOptions("gpt-4o-mini")).toBeUndefined();
    expect(openAiReasoningParityProviderOptions("gpt-4.1-mini")).toBeUndefined();
  });

  it("skips chat-latest variants", () => {
    expect(
      openAiReasoningParityProviderOptions("gpt-5.1-chat-latest"),
    ).toBeUndefined();
  });
});