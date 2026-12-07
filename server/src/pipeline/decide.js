function clamp01(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : fallback;
}

function amountPaiseFromLlm(llm = {}) {
  if (Number.isSafeInteger(llm.amountPaise)) return llm.amountPaise;
  if (Number.isFinite(Number(llm.amountRupees))) return Math.round(Number(llm.amountRupees) * 100);
  if (Number.isFinite(Number(llm.amount))) return Math.round(Number(llm.amount) * 100);
  return null;
}

function decide({ sttConf = 1, llm = {}, parserAmountPaise = null, match = {}, settings = {} }) {
  const stt = clamp01(sttConf, 1);
  const llmConf = clamp01(llm.confidence, 0);
  let checks = 1;
  const llmAmountPaise = amountPaiseFromLlm(llm);
  if (parserAmountPaise != null && llmAmountPaise != null && parserAmountPaise !== llmAmountPaise) checks -= 0.4;
  const candidates = match.candidates || [];
  const bestNameScore = Number(match.best?.score ?? match.score ?? candidates[0]?.score ?? 1);
  if (Number.isFinite(bestNameScore) && bestNameScore < 0.85) checks -= 0.3;
  const ambiguous = Boolean(match.ambiguous) || (candidates.length > 1 && Number(candidates[0].score) - Number(candidates[1].score) <= 0.05);
  if (ambiguous) checks -= 0.3;
  checks = clamp01(checks);
  const final = 0.35 * stt + 0.35 * llmConf + 0.30 * checks;
  const intent = llm.intent || "UNKNOWN";
  const amountPaise = parserAmountPaise ?? llmAmountPaise;
  const bigAmountPaise = Number(settings.bigAmountPaise ?? Number(settings.bigAmountRupees ?? 5000) * 100);
  const reasons = [];
  if (final < Number(settings.confThreshold ?? 0.75)) reasons.push("LOW_CONFIDENCE");
  if (amountPaise != null && amountPaise >= bigAmountPaise) reasons.push("BIG_AMOUNT");
  if (intent === "UNDO_LAST" || intent === "SEND_REMINDER") reasons.push("SENSITIVE_INTENT");
  if (ambiguous) reasons.push("AMBIGUOUS_NAME");
  if (intent === "UNKNOWN") reasons.push("UNKNOWN_INTENT");
  if (match.nameNotInTranscript) reasons.push("NAME_NOT_IN_TRANSCRIPT");
  if (parserAmountPaise != null && llmAmountPaise != null && parserAmountPaise !== llmAmountPaise) reasons.push("AMOUNT_MISMATCH");
  return { sttConf: stt, llmConf, checks, final, needsConfirm: reasons.length > 0, reasons, ambiguous, llmAmountPaise, amountPaise };
}

export { decide, amountPaiseFromLlm };
