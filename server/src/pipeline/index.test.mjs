import { afterEach, describe, expect, it, vi } from "vitest";
import { analyze } from "./index.js";

describe("analyze", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.OLLAMA_MODEL;
    delete process.env.STT_URL;
  });

  it("uses text directly and returns the Analysis shape without STT", async () => {
    process.env.OLLAMA_MODEL = "test-model";
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        message: {
          content: JSON.stringify({
            intent: "PAYMENT_RECEIVED",
            name: "Raman",
            amountRupees: 200,
            note: null,
            phone: null,
            confidence: 0.96
          })
        }
      })
    })));

    const analysis = await analyze({
      waMessageId: "message-1",
      from: "contact-1",
      kind: "TEXT",
      text: "Raman ne 200 diye",
      receivedAt: "2026-12-03T00:00:00Z"
    }, ["Raman"]);

    expect(analysis).toEqual({
      transcript: "Raman ne 200 diye",
      sttConf: 1,
      llm: {
        intent: "PAYMENT_RECEIVED",
        name: "Raman",
        amountRupees: 200,
        note: null,
        phone: null,
        confidence: 0.96
      },
      parserAmountPaise: 20000,
      latencyMs: { stt: 0, llm: expect.any(Number) }
    });
  });

  it("reports STT_UNAVAILABLE when the STT service is not configured", async () => {
    await expect(analyze({
      waMessageId: "message-2",
      from: "contact-2",
      kind: "VOICE",
      audioPath: "voice.ogg",
      receivedAt: "2026-12-03T00:00:00Z"
    })).rejects.toMatchObject({ code: "STT_UNAVAILABLE" });
  });
});
