import { parseAmount } from "./hindiNumbers.js";
import { parseCommand } from "./llm.js";
import { transcribeAudio } from "./stt.js";

function jobError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export async function analyze(job, knownContactNames = []) {
  if (!job || typeof job !== "object") {
    throw jobError("A job object is required", "INVALID_JOB");
  }

  let transcript;
  let sttConf;
  let sttMs;
  if (job.kind === "TEXT") {
    if (typeof job.text !== "string") {
      throw jobError("Text jobs must include a text string", "INVALID_JOB");
    }
    transcript = job.text;
    sttConf = 1;
    sttMs = 0;
  } else if (job.kind === "VOICE") {
    if (typeof job.audioPath !== "string" || job.audioPath.trim() === "") {
      throw jobError("Voice jobs must include an audioPath", "INVALID_JOB");
    }
    const transcription = await transcribeAudio(job.audioPath);
    transcript = transcription.text;
    sttConf = transcription.confidence;
    sttMs = transcription.ms;
  } else {
    throw jobError(`Unsupported job kind: ${String(job.kind)}`, "INVALID_JOB");
  }

  const parsed = await parseCommand(transcript, knownContactNames);
  return {
    transcript,
    sttConf,
    llm: parsed.json,
    parserAmountPaise: parseAmount(transcript),
    latencyMs: {
      stt: sttMs,
      llm: parsed.ms
    }
  };
}
