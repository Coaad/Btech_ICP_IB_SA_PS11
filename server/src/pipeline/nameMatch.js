function normalizeName(value = "") {
  return String(value).normalize("NFKC").toLocaleLowerCase("en-IN").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

function jaroWinkler(left, right) {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (a === b) return 1;
  if (!a || !b) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatches = Array(a.length).fill(false);
  const bMatches = Array(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i += 1) {
    for (let j = Math.max(0, i - range); j <= Math.min(i + range, b.length - 1); j += 1) {
      if (!bMatches[j] && a[i] === b[j]) { aMatches[i] = true; bMatches[j] = true; matches += 1; break; }
    }
  }
  if (!matches) return 0;
  let k = 0;
  let transpositions = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (!aMatches[i]) continue;
    while (!bMatches[k]) k += 1;
    if (a[i] !== b[k]) transpositions += 1;
    k += 1;
  }
  const m = matches;
  const jaro = (m / a.length + m / b.length + (m - transpositions / 2) / m) / 3;
  let prefix = 0;
  while (prefix < Math.min(4, a.length, b.length) && a[prefix] === b[prefix]) prefix += 1;
  return jaro + prefix * 0.1 * (1 - jaro);
}

function rankContacts(name, contacts) {
  return contacts.map((contact) => {
    const candidates = [contact.name, ...(contact.aliases || [])];
    const score = Math.max(...candidates.map((candidate) => jaroWinkler(name, candidate)));
    return { contact, score };
  }).sort((a, b) => b.score - a.score);
}

export { normalizeName, jaroWinkler, rankContacts };
