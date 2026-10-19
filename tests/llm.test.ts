import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detectImageMime } from "@/lib/llm/adapters";
import { runLLM, runVision } from "@/lib/llm/router";
import type { ChatMessage, LLMConfig } from "@/lib/types";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]) }));

const fetchMock = vi.fn();
const messages: ChatMessage[] = [
  { role: "system", content: "Return strict JSON." },
  { role: "user", content: "gym tomorrow" }
];
const sent = (index = 0) => JSON.parse(String((fetchMock.mock.calls[index][1] as RequestInit).body));
const openAIReply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("LLM adapters ask for JSON output", () => {
  it("OpenAI uses JSON mode", async () => {
    fetchMock.mockResolvedValue(openAIReply("{}"));
    await runLLM(messages, { provider: "openai", apiKey: "k", enableOllamaFallback: false });
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://api.openai.com/v1/chat/completions");
    expect(sent().response_format).toEqual({ type: "json_object" });
  });

  it("OpenAI-compatible endpoints are not sent options they may not support", async () => {
    fetchMock.mockResolvedValue(openAIReply("{}"));
    await runLLM(messages, { provider: "openai_compatible", apiKey: "k", baseUrl: "https://llm.example.com/v1", enableOllamaFallback: false });
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://llm.example.com/v1/chat/completions");
    expect(sent().response_format).toBeUndefined();
  });

  it("Gemini sends the system prompt as systemInstruction, JSON mime type, and the key in a header", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }), { status: 200 }));
    await runLLM(messages, { provider: "gemini", apiKey: "secret-key", enableOllamaFallback: false });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).not.toContain("secret-key");
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ "x-goog-api-key": "secret-key" });
    const body = sent();
    expect(body.systemInstruction.parts[0].text).toBe("Return strict JSON.");
    expect(body.contents).toHaveLength(1);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
  });

  it("Ollama uses format json", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: { content: "{}" } }), { status: 200 }));
    await runLLM(messages, { provider: "ollama", ollamaBaseUrl: "http://localhost:11434", enableOllamaFallback: false });
    expect(sent().format).toBe("json");
  });
});

describe("router", () => {
  const config: LLMConfig = { provider: "openai", apiKey: "k", model: "gpt-4o-mini", ollamaBaseUrl: "http://localhost:11434", enableOllamaFallback: true };

  it("falls back to Ollama with the Ollama model, not the cloud model name", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 })).mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: "{}" } }), { status: 200 }));
    const result = await runLLM(messages, config);
    expect(result).toMatchObject({ providerUsed: "ollama", fallbackUsed: true });
    expect(sent(1).model).toBe("llama3.1:8b");
  });

  it("does not fall back when disabled", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));
    await expect(runLLM(messages, { ...config, enableOllamaFallback: false })).rejects.toThrow(/status 500/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("labels images with their real type", async () => {
    fetchMock.mockResolvedValue(openAIReply("{}"));
    const jpeg = "/9j/4AAQSkZJRgABAQAAAQABAAD";
    await runVision("extract", jpeg, { ...config, enableOllamaFallback: false });
    expect(sent().messages[0].content[1].image_url.url.startsWith("data:image/jpeg;base64,")).toBe(true);
  });
});

describe("detectImageMime", () => {
  it("recognises common formats from their magic bytes", () => {
    expect(detectImageMime("iVBORw0KGgo")).toBe("image/png");
    expect(detectImageMime("/9j/4AAQ")).toBe("image/jpeg");
    expect(detectImageMime("R0lGODlh")).toBe("image/gif");
    expect(detectImageMime("UklGRiQAAABXRUJQ")).toBe("image/webp");
    expect(detectImageMime("AAAA")).toBe("image/png");
  });
});
