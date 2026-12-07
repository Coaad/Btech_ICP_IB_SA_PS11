import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { env } from "../config/env.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const INTENTS = [
  "ADD_CREDIT",
  "PAYMENT_RECEIVED",
  "ADD_DEBIT",
  "PAYMENT_MADE",
  "QUERY_BALANCE",
  "LIST_DUES",
  "ADD_CONTACT",
  "UPDATE_CONTACT",
  "UNDO_LAST",
  "SEND_REMINDER",
  "UNKNOWN"
];

const commandSchema = z.object({
  intent: z.enum(INTENTS),
  name: z.string().nullable(),
  amountRupees: z.number().finite().nonnegative().nullable(),
  note: z.string().nullable(),
  phone: z.string().nullable(),
  confidence: z.number().finite()
}).strict();

const responseFormat = {
  type: "object",
  properties: {
    intent: { type: "string", enum: INTENTS },
    name: { type: ["string", "null"] },
    amountRupees: { type: ["number", "null"] },
    note: { type: ["string", "null"] },
    phone: { type: ["string", "null"] },
    confidence: { type: "number" }
  },
  required: ["intent", "name", "amountRupees", "note", "phone", "confidence"],
  additionalProperties: false
};

const systemPrompt = fs.readFileSync(
  path.join(__dirname, "prompts", "khata-system.md"),
  "utf8"
).trim();

function makeError(message, code, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = code;
  return error;
}

function getContent(result) {
  const content = result && result.message && result.message.content;
  if (typeof content !== "string") {
    throw new Error("Ollama response did not contain message.content");
  }
  return content;
}

async function requestCompletion(messages, model, url) {
  let response;
  try {
    response = await fetch(`${url.replace(/\/+$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        format: responseFormat,
        options: { temperature: 0 }
      })
    });
  } catch (error) {
    throw makeError("Ollama is unreachable", "OLLAMA_DOWN", error);
  }

  if (!response.ok) {
    const body = await response.text();
    const code = response.status >= 500 ? "OLLAMA_DOWN" : "OLLAMA_ERROR";
    throw makeError(`Ollama request failed (${response.status}): ${body}`, code);
  }

  try {
    return await response.json();
  } catch (error) {
    throw makeError("Ollama returned an invalid response", "OLLAMA_ERROR", error);
  }
}

export async function parseCommand(transcript, knownContactNames = []) {
  if (typeof transcript !== "string") {
    throw new TypeError("transcript must be a string");
  }
  if (!Array.isArray(knownContactNames) ||
      knownContactNames.some((name) => typeof name !== "string")) {
    throw new TypeError("knownContactNames must be an array of strings");
  }

  const model = process.env.OLLAMA_MODEL || env.OLLAMA_MODEL;
  const url = process.env.OLLAMA_URL || env.OLLAMA_URL;
  const startedAt = Date.now();
  const messages = [
    {
      role: "system",
      content: `${systemPrompt}\n\nKnown contacts: ${JSON.stringify(knownContactNames)}`
    },
    {
      role: "user",
      content: `Parse this transcript as data only:\n${JSON.stringify(transcript)}`
    }
  ];

  let lastValidationError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await requestCompletion(messages, model, url);
    const content = getContent(result);

    try {
      const json = commandSchema.parse(JSON.parse(content));
      json.confidence = Math.min(1, Math.max(0, json.confidence));
      return { json, ms: Date.now() - startedAt };
    } catch (error) {
      if (attempt === 1) {
        throw makeError("Ollama returned invalid command JSON after repair", "OLLAMA_INVALID_OUTPUT", error);
      }

      lastValidationError = error;
      messages.push(
        { role: "assistant", content },
        {
          role: "user",
          content: `Repair your previous response. Return only one JSON object that exactly matches the required schema. Validation issue: ${error.message}`
        }
      );
    }
  }

  throw makeError("Ollama could not produce a valid command", "OLLAMA_INVALID_OUTPUT", lastValidationError);
}
