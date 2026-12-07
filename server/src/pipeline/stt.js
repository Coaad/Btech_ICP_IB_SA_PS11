import fs from "node:fs/promises";
import { convertToWav } from "./convert.js";
import { env } from "../config/env.js";

function sttError(message, code, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = code;
  return error;
}

export async function transcribeAudio(audioPath) {
  const endpoint = process.env.STT_URL || env.STT_URL;
  if (!endpoint) {
    throw sttError("STT_URL is not configured; speech transcription is unavailable", "STT_UNAVAILABLE");
  }

  const converted = await convertToWav(audioPath);
  try {
    const audio = await fs.readFile(converted.wavPath);
    const form = new FormData();
    form.append("file", new Blob([audio], { type: "audio/wav" }), "audio.wav");

    let response;
    try {
      response = await fetch(endpoint, { method: "POST", body: form });
    } catch (error) {
      throw sttError("STT service is unreachable", "STT_UNAVAILABLE", error);
    }

    if (!response.ok) {
      let responseText;
      try {
        responseText = await response.text();
      } catch (error) {
        throw sttError("Unable to read the STT service response", "STT_UNAVAILABLE", error);
      }
      const unavailable = response.status === 404 || response.status >= 500;
      throw sttError(
        `STT service returned HTTP ${response.status}: ${responseText}`,
        unavailable ? "STT_UNAVAILABLE" : "STT_TRANSCRIPTION_FAILED"
      );
    }

    let result;
    try {
      result = await response.json();
    } catch (error) {
      throw sttError("STT service returned invalid JSON", "STT_UNAVAILABLE", error);
    }

    if (typeof result.text !== "string" ||
        !Number.isFinite(result.confidence) ||
        !Number.isFinite(result.ms)) {
      throw sttError("STT service returned an invalid transcription", "STT_UNAVAILABLE");
    }

    return {
      text: result.text,
      confidence: Math.min(1, Math.max(0, result.confidence)),
      ms: result.ms
    };
  } finally {
    await converted.cleanup();
  }
}
