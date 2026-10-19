import { getAdapter } from "@/lib/llm/adapters";
import type { ChatMessage, LLMConfig } from "@/lib/types";

type RunResult = {
  text: string;
  providerUsed: LLMConfig["provider"];
  fallbackUsed: boolean;
};

function buildFallbackConfig(config: LLMConfig): LLMConfig {
  return {
    provider: "ollama",
    enableOllamaFallback: false,
    ollamaBaseUrl: config.ollamaBaseUrl,
    // Never send the cloud model name (e.g. gpt-4o-mini) to Ollama.
    model: config.ollamaModel || "llama3.1:8b",
    ollamaModel: config.ollamaModel || "llama3.1:8b"
  };
}

export async function runLLM(messages: ChatMessage[], config: LLMConfig): Promise<RunResult> {
  const primaryAdapter = getAdapter(config.provider);

  try {
    const text = await primaryAdapter.chat(messages, config);
    return {
      text,
      providerUsed: config.provider,
      fallbackUsed: false
    };
  } catch (primaryError) {
    if (!config.enableOllamaFallback || config.provider === "ollama") {
      throw primaryError;
    }

    const fallbackConfig = buildFallbackConfig(config);
    const fallbackAdapter = getAdapter("ollama");
    const text = await fallbackAdapter.chat(messages, fallbackConfig);

    return {
      text,
      providerUsed: "ollama",
      fallbackUsed: true
    };
  }
}

export async function runVision(prompt: string, imageBase64: string, config: LLMConfig): Promise<RunResult> {
  const primaryAdapter = getAdapter(config.provider);

  const runWith = async (providerConfig: LLMConfig, fallbackUsed: boolean): Promise<RunResult> => {
    const adapter = getAdapter(providerConfig.provider);
    if (!adapter.vision) {
      throw new Error(`Provider ${providerConfig.provider} does not support vision route`);
    }
    const text = await adapter.vision(prompt, imageBase64, providerConfig);
    return {
      text,
      providerUsed: providerConfig.provider,
      fallbackUsed
    };
  };

  try {
    if (!primaryAdapter.vision) {
      throw new Error(`Provider ${config.provider} does not support vision`);
    }
    return await runWith(config, false);
  } catch (primaryError) {
    if (!config.enableOllamaFallback || config.provider === "ollama") {
      throw primaryError;
    }

    const fallbackConfig = buildFallbackConfig(config);
    return runWith(fallbackConfig, true);
  }
}
