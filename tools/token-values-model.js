/*
 * Token values — model.
 *
 * What the values page works on without a DOM: the current tier's tokens with
 * their values, and the rules for setting one. Token names come only from the
 * naming model, which also keeps the values so they are saved with the names.
 *
 * Loaded as a classic script after token-naming-model.js, whose functions are
 * then global. Node loads both files as CommonJS, for tests/.
 */

const namingModel =
  typeof module === "object" && module.exports ? require("./token-naming-model.js") : globalThis;

// Reads what was typed for one token type. Each returns { value } or { error }.
const VALUE_READERS = {
  number(text) {
    const value = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text) ? Number(text) : NaN;
    return Number.isFinite(value) ? { value } : { error: "Enter a number, such as 1.5." };
  },
};

function canEditValue(type) {
  return namingModel.currentTier() === "tier1" && Object.hasOwn(VALUE_READERS, type);
}

// The current tier's categories in order, each with its tokens. A token's name
// is what its value is stored under, and its label is the name as the naming
// builder shows it. A name the category makes twice is listed once.
function valueList() {
  const tokens = namingModel.allTokens(); // same order as the preview's tokens
  let next = 0;
  return namingModel.tokenPreview().map((c) => {
    const byName = new Map();
    c.tokens.forEach(({ name: label }) => {
      const { path, type } = tokens[next++];
      const name = path.join(".");
      if (byName.has(name)) return;
      const value = namingModel.valueEntry(name)?.value;
      byName.set(name, { name, label, type, canEdit: canEditValue(type), value });
    });
    return { name: c.name, tokens: [...byName.values()] };
  });
}

// Sets a token's value in the current tier from what was typed. An empty text
// clears it. Returns {} or { error }; on error the saved value is kept.
function setTokenValue(name, text) {
  const token = namingModel.allTokens().find((t) => t.path.join(".") === name);
  if (!token) return { error: "This token no longer exists." };
  if (!canEditValue(token.type)) return { error: "This token can't be given a value yet." };
  const typed = String(text).trim();
  if (!typed) {
    namingModel.setValueEntry(name, null);
    return {};
  }
  const { value, error } = VALUE_READERS[token.type](typed);
  if (error) return { error };
  namingModel.setValueEntry(name, { ...namingModel.valueEntry(name), value });
  return {};
}

if (typeof module === "object" && module.exports) {
  module.exports = { valueList, setTokenValue };
}
