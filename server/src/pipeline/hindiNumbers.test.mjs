import { describe, expect, it } from "vitest";
import { parseAmount } from "./hindiNumbers.js";

describe("parseAmount", () => {
  it.each([
    ["sau", 10000],
    ["dedh sau", 15000],
    ["dhai sau", 25000],
    ["saade teen sau", 35000],
    ["paune do hazaar", 175000],
    ["2.5k", 250000],
    ["dhai hazaar", 250000],
    ["₹1,234.50", 123450],
    ["Rs. 250", 25000],
    ["500 rupaye", 50000],
    ["2 lakh", 20000000],
    ["barah sau pachaas", 125000],
    ["teen sau pachaas", 35000],
    ["do lakh pachaas hazaar", 25000000],
    ["saath", 6000],
    ["pachaas", 5000],
    ["saade teen", 350],
    ["paune do", 175],
    ["₹१२३", 12300],
    ["५०० रुपये", 50000],
    ["डेढ़ सौ", 15000],
    ["ढाई हजार", 250000],
    ["साढ़े तीन सौ", 35000],
    ["पौने दो हजार", 175000]
  ])("parses %s to %i paise", (text, expectedPaise) => {
    expect(parseAmount(text)).toBe(expectedPaise);
  });

  it.each([null, undefined, "", "   ", "no amount here", "Raman ne diye"])(
    "returns null for %s",
    (text) => {
      expect(parseAmount(text)).toBeNull();
    }
  );
});
