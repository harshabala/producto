import { fetchWithTimeout } from "@/lib/security/http";
import { assertSafeOutboundUrl, llmUrlPolicy } from "@/lib/security/netGuard";
import type { ChatMessage, LLMConfig, LLMProviderKind } from "@/lib/types";

type LLMAdapter = {
  kind: LLMProviderKind;
  chat: (messages: ChatMessage[], config: LLMConfig) => Promise<string>;
  vision?: (prompt: string, imageBase64: string, config: LLMConfig) => Promise<string>;
};

/** Validates a user-supplied LLM endpoint (SSRF guard). A server-configured OLLAMA_BASE_URL is trusted. */
export async function checkLlmEndpoint(endpoint: string): Promise<void> {
  const trusted = process.env.OLLAMA_BASE_URL;
  if (trusted) {
    try {
      if (new URL(endpoint).origin === new URL(trusted).origin) return;
    } catch {
      /* fall through to normal validation */
    }
  }
  await assertSafeOutboundUrl(endpoint, llmUrlPolicy());
}

function defaultOllamaBase(config: LLMConfig): string {
  return trimTrailingSlash(config.ollamaBaseUrl ?? process.env.OLLAMA_BASE_URL ?? "http://localhost:11434");
}

const LLM_TIMEOUT_MS = 60_000;

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function firstNonEmpty(parts: Array<string | undefined>): string | undefined {
  return parts.find((part) => typeof part === "string" && part.trim().length > 0);
}

async function openAIChat(messages: ChatMessage[], config: LLMConfig): Promise<string> {
  if (!config.apiKey) {
    throw new Error("Missing API key for OpenAI provider");
  }
  const base = trimTrailingSlash(config.baseUrl ?? "https://api.openai.com/v1");
  const endpoint = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;

  await checkLlmEndpoint(endpoint);
  const response = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model ?? "gpt-4o-mini",
      messages,
      temperature: 0.1
    })
  }, LLM_TIMEOUT_MS);

  if (!response.ok) {
    throw new Error(`OpenAI chat request failed with status ${response.status}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("OpenAI response did not include content");
  }

  return content;
}

async function openAICompatibleChat(messages: ChatMessage[], config: LLMConfig): Promise<string> {
  if (!config.baseUrl) {
    throw new Error("OpenAI-compatible provider requires a base URL");
  }
  return openAIChat(messages, config);
}

async function openAICompatibleVision(prompt: string, imageBase64: string, config: LLMConfig): Promise<string> {
  if (!config.baseUrl) {
    throw new Error("OpenAI-compatible provider requires a base URL");
  }
  return openAIVision(prompt, imageBase64, config);
}

async function openAIVision(prompt: string, imageBase64: string, config: LLMConfig): Promise<string> {
  if (!config.apiKey) {
    throw new Error("Missing API key for OpenAI vision request");
  }
  const base = trimTrailingSlash(config.baseUrl ?? "https://api.openai.com/v1");
  const endpoint = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;

  await checkLlmEndpoint(endpoint);
  const response = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model ?? "gpt-4o-mini",
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            {
              type: "image_url",
              image_url: {
                url: `data:image/png;base64,${imageBase64}`
              }
            }
          ]
        }
      ]
    })
  }, LLM_TIMEOUT_MS);

  if (!response.ok) {
    throw new Error(`OpenAI vision request failed with status ${response.status}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("OpenAI vision response did not include content");
  }

  return content;
}

function toGeminiRole(role: ChatMessage["role"]): "user" | "model" {
  return role === "assistant" ? "model" : "user";
}

function readGeminiText(payload: unknown): string {
  const data = payload as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const text = firstNonEmpty(parts.map((part) => part.text));
  if (!text) {
    throw new Error("Gemini response did not include content");
  }
  return text;
}

async function geminiChat(messages: ChatMessage[], config: LLMConfig): Promise<string> {
  if (!config.apiKey) {
    throw new Error("Missing API key for Gemini provider");
  }

  const model = encodeURIComponent(config.model ?? "gemini-2.0-flash");
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  await checkLlmEndpoint(endpoint);
  const response = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": config.apiKey
    },
    body: JSON.stringify({
      contents: messages.map((message) => ({
        role: toGeminiRole(message.role),
        parts: [{ text: message.content }]
      }))
    })
  }, LLM_TIMEOUT_MS);

  if (!response.ok) {
    throw new Error(`Gemini chat request failed with status ${response.status}`);
  }

  const payload = await response.json();
  return readGeminiText(payload);
}

async function geminiVision(prompt: string, imageBase64: string, config: LLMConfig): Promise<string> {
  if (!config.apiKey) {
    throw new Error("Missing API key for Gemini vision request");
  }

  const model = encodeURIComponent(config.model ?? "gemini-2.0-flash");
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  await checkLlmEndpoint(endpoint);
  const response = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": config.apiKey
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: "image/png",
                data: imageBase64
              }
            }
          ]
        }
      ]
    })
  }, LLM_TIMEOUT_MS);

  if (!response.ok) {
    throw new Error(`Gemini vision request failed with status ${response.status}`);
  }

  const payload = await response.json();
  return readGeminiText(payload);
}

async function ollamaChat(messages: ChatMessage[], config: LLMConfig): Promise<string> {
  const endpoint = `${defaultOllamaBase(config)}/api/chat`;

  await checkLlmEndpoint(endpoint);
  const response = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: config.ollamaModel ?? config.model ?? "llama3.1:8b",
      stream: false,
      messages
    })
  }, LLM_TIMEOUT_MS);

  if (!response.ok) {
    throw new Error(`Ollama chat request failed with status ${response.status}`);
  }

  const data = (await response.json()) as {
    message?: { content?: string };
  };

  const content = data.message?.content;
  if (!content) {
    throw new Error("Ollama response did not include content");
  }

  return content;
}

async function ollamaVision(prompt: string, imageBase64: string, config: LLMConfig): Promise<string> {
  const endpoint = `${defaultOllamaBase(config)}/api/chat`;

  await checkLlmEndpoint(endpoint);
  const response = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: config.ollamaModel ?? config.model ?? "llava:latest",
      stream: false,
      messages: [
        {
          role: "user",
          content: prompt,
          images: [imageBase64]
        }
      ]
    })
  }, LLM_TIMEOUT_MS);

  if (!response.ok) {
    throw new Error(`Ollama vision request failed with status ${response.status}`);
  }

  const data = (await response.json()) as {
    message?: { content?: string };
  };

  const content = data.message?.content;
  if (!content) {
    throw new Error("Ollama vision response did not include content");
  }

  return content;
}

const openAIAdapter: LLMAdapter = {
  kind: "openai",
  chat: openAIChat,
  vision: openAIVision
};

const geminiAdapter: LLMAdapter = {
  kind: "gemini",
  chat: geminiChat,
  vision: geminiVision
};

const openAICompatibleAdapter: LLMAdapter = {
  kind: "openai_compatible",
  chat: openAICompatibleChat,
  vision: openAICompatibleVision
};

const ollamaAdapter: LLMAdapter = {
  kind: "ollama",
  chat: ollamaChat,
  vision: ollamaVision
};

export function getAdapter(kind: LLMProviderKind): LLMAdapter {
  switch (kind) {
    case "openai":
      return openAIAdapter;
    case "gemini":
      return geminiAdapter;
    case "openai_compatible":
      return openAICompatibleAdapter;
    case "ollama":
      return ollamaAdapter;
    default:
      return ollamaAdapter;
  }
}
