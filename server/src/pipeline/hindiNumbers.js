const NUMBER_WORDS = new Map([
  ["zero", 0], ["shunya", 0], ["shoonya", 0], ["शून्य", 0],
  ["ek", 1], ["ik", 1], ["एक", 1],
  ["do", 2], ["दो", 2],
  ["teen", 3], ["तीन", 3],
  ["char", 4], ["chaar", 4], ["चार", 4],
  ["paanch", 5], ["panch", 5], ["पाँच", 5], ["पांच", 5],
  ["chhe", 6], ["cheh", 6], ["छह", 6],
  ["saat", 7], ["सात", 7],
  ["aath", 8], ["आठ", 8],
  ["nau", 9], ["नौ", 9],
  ["das", 10], ["दस", 10],
  ["gyarah", 11], ["ग्यारह", 11],
  ["barah", 12], ["बारह", 12],
  ["terah", 13], ["तेरह", 13],
  ["chaudah", 14], ["चौदह", 14],
  ["pandrah", 15], ["पंद्रह", 15], ["पन्द्रह", 15],
  ["solah", 16], ["सोलह", 16],
  ["satrah", 17], ["सत्रह", 17],
  ["atharah", 18], ["अठारह", 18],
  ["unnis", 19], ["उन्नीस", 19],
  ["bees", 20], ["बीस", 20],
  ["ikkis", 21], ["इक्कीस", 21],
  ["baais", 22], ["bais", 22], ["बाईस", 22], ["बाइस", 22],
  ["teis", 23], ["तेईस", 23],
  ["chaubis", 24], ["चौबीस", 24],
  ["pachis", 25], ["पच्चीस", 25],
  ["chhabis", 26], ["छब्बीस", 26],
  ["sattais", 27], ["सत्ताईस", 27],
  ["athais", 28], ["अट्ठाईस", 28],
  ["untis", 29], ["उनतीस", 29],
  ["tees", 30], ["तीस", 30],
  ["chalis", 40], ["chaalis", 40], ["चालीस", 40],
  ["pachaas", 50], ["pachas", 50], ["पचास", 50],
  ["saath", 60], ["साठ", 60],
  ["sattar", 70], ["सत्तर", 70],
  ["assi", 80], ["अस्सी", 80],
  ["nabbe", 90], ["नब्बे", 90],
  ["dedh", 1.5], ["डेढ़", 1.5],
  ["dhai", 2.5], ["ढाई", 2.5]
]);

const SCALES = new Map([
  ["sau", 100], ["सौ", 100], ["hundred", 100],
  ["hazaar", 1000], ["hazar", 1000], ["हजार", 1000], ["हज़ार", 1000],
  ["thousand", 1000], ["k", 1000],
  ["lakh", 100000], ["lac", 100000], ["लाख", 100000]
]);

const MODIFIERS = new Map([
  ["saade", 0.5], ["saadhe", 0.5], ["साढ़े", 0.5], ["साढे", 0.5],
  ["paune", -0.25], ["पौने", -0.25]
]);

const CURRENCY_WORDS = new Set([
  "₹", "rs", "inr", "rupee", "rupees", "rupaya", "rupaye", "rupya",
  "रुपया", "रुपए", "रुपये", "रुपी"
]);

const TOKEN_PATTERN = /₹|rs\.?|inr|[0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?|[\p{L}\p{M}]+/giu;
const DEVANAGARI_DIGITS = "०१२३४५६७८९";

function normalizeDigits(text) {
  return text.replace(/[०-९]/g, (digit) => String(DEVANAGARI_DIGITS.indexOf(digit)));
}

function tokenize(text) {
  const tokens = [];
  for (const match of normalizeDigits(text.normalize("NFKC")).toLowerCase().matchAll(TOKEN_PATTERN)) {
    const raw = match[0];
    const word = raw.replace(/\.$/, "");
    const start = match.index;
    const end = start + raw.length;

    if (CURRENCY_WORDS.has(word)) {
      tokens.push({ type: "currency", start, end });
      continue;
    }

    if (/^[0-9]/.test(raw)) {
      const value = Number(raw.replace(/,/g, ""));
      if (Number.isFinite(value)) {
        tokens.push({ type: "number", value, isDigit: true, start, end });
      }
      continue;
    }

    if (MODIFIERS.has(word)) {
      tokens.push({ type: "modifier", value: MODIFIERS.get(word), start, end });
    } else if (NUMBER_WORDS.has(word)) {
      tokens.push({ type: "number", value: NUMBER_WORDS.get(word), isDigit: false, start, end });
    } else if (SCALES.has(word)) {
      tokens.push({ type: "scale", value: SCALES.get(word), start, end });
    } else {
      tokens.push({ type: "other", start, end });
    }
  }
  return tokens;
}

function parseNumberTokens(tokens) {
  let total = 0;
  let current = 0;
  let modifier = 0;

  for (const token of tokens) {
    if (token.type === "modifier") {
      modifier = token.value;
    } else if (token.type === "number") {
      current += token.value + modifier;
      modifier = 0;
    } else if (token.type === "scale") {
      if (current === 0) current = 1 + modifier;
      modifier = 0;
      if (token.value === 100) {
        current *= token.value;
      } else {
        total += current * token.value;
        current = 0;
      }
    }
  }

  return total + current;
}

function getCandidates(tokens) {
  const candidates = [];
  const currencyPositions = tokens
    .filter((token) => token.type === "currency")
    .map((token) => token.start);

  for (let startIndex = 0; startIndex < tokens.length; startIndex += 1) {
    if (!["number", "scale", "modifier"].includes(tokens[startIndex].type)) continue;

    const numberTokens = [];
    let endIndex = startIndex;
    let previousMeaningfulToken = null;

    while (endIndex < tokens.length) {
      const token = tokens[endIndex];
      if (token.type === "currency") {
        endIndex += 1;
        continue;
      }
      if (token.type === "other") break;
      if (token.type === "number" && token.isDigit &&
          previousMeaningfulToken &&
          previousMeaningfulToken.type === "number") {
        break;
      }

      numberTokens.push(token);
      previousMeaningfulToken = token;
      endIndex += 1;
    }

    const rupees = parseNumberTokens(numberTokens);
    if (!Number.isFinite(rupees) || rupees < 0) continue;

    const first = tokens[startIndex];
    const last = tokens[Math.max(startIndex, endIndex - 1)];
    const currencyDistance = currencyPositions.reduce((closest, position) => {
      const distance = position < first.start
        ? first.start - position
        : position > last.end
          ? position - last.end
          : 0;
      return Math.min(closest, distance);
    }, Number.POSITIVE_INFINITY);

    candidates.push({
      rupees,
      currencyDistance,
      hasDigit: numberTokens.some((token) => token.isDigit),
      length: numberTokens.length,
      start: first.start
    });
  }

  return candidates;
}

export function parseAmount(text) {
  if (typeof text !== "string" || text.trim() === "") return null;

  const candidates = getCandidates(tokenize(text));
  if (candidates.length === 0) return null;

  candidates.sort((left, right) =>
    Number(right.currencyDistance <= 12) - Number(left.currencyDistance <= 12) ||
    left.currencyDistance - right.currencyDistance ||
    Number(right.hasDigit) - Number(left.hasDigit) ||
    right.length - left.length ||
    left.start - right.start
  );

  const paise = Math.round(candidates[0].rupees * 100);
  return Number.isSafeInteger(paise) ? paise : null;
}
