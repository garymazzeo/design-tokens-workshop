/*
 * Calculations of sizes, durations and numbers — model.
 *
 * Reads CSS such as "calc({space.base} * 2)", with token names in braces,
 * checks its units and types as CSS does, and writes it again. It knows nothing
 * of the project: a token's type is asked for. Working out the result is the
 * browser's job.
 *
 * Loaded as a classic script before token-values-model.js, which finds it as
 * globalThis.calculationModel. Node loads it as CommonJS, for tests/.
 */
(function () {
  // Percentages of the screen, or of its small, large or dynamic size.
  const SCREEN_UNITS = ["", "s", "l", "d"].flatMap((size) => ["vw", "vh", "vmin", "vmax"].map((side) => size + side));
  const isScreenUnit = (unit) => SCREEN_UNITS.includes(unit);

  // The token types that can be calculated: what one is called, the types of
  // token it can use, and its units. The first two are the smaller and larger
  // one a static value can be in.
  const KINDS = {
    dimension: { word: "size", uses: ["dimension", "number"], units: ["px", "rem", ...SCREEN_UNITS] },
    duration: { word: "duration", uses: ["duration", "number"], units: ["ms", "s"] },
    number: { word: "number", uses: ["number"], units: [] },
  };
  const kindOfUnit = (unit) => Object.keys(KINDS).find((kind) => KINDS[kind].units.includes(unit)) ?? "number";
  const word = (kind) => KINDS[kind].word;

  // Each function with the fewest and most values it takes, and what to say
  // when it has another number of them.
  const FUNCTIONS = {
    calc: [1, 1, "calc() takes one calculation, with no commas."],
    min: [1, Infinity],
    max: [1, Infinity],
    clamp: [3, 3, "clamp() takes three values: the smallest, the preferred and the largest."],
    round: [2, 2, "round() takes a value and the step to round it to, such as round({size.a}, {size.b})."],
    pow: [2, 2, "pow() takes two numbers: a number and its power."],
  };
  const FUNCTION_NAMES = Object.keys(FUNCTIONS);
  const FUNCTION_LIST = FUNCTION_NAMES.map((name) => `${name}()`).join(", ").replace(/, ([^,]*)$/, " and $1");
  const STRATEGIES = ["nearest", "up", "down", "to-zero"];

  const STRAY_COMMA = "Commas can only go between the values of a function, such as min({size.a}, {size.b}).";
  const NEEDS_TOKEN = "A calculation needs at least one token, such as {space.base} * 2.";
  const NO_NAME = "Enter a token name between the braces.";
  const UNCLOSED_NAME = "Put a brace on each side of a token name, such as {space.base}.";
  const UNFINISHED = "This calculation isn't finished.";
  const NO_OPERATOR = "Put +, -, * or / between two values.";
  const BAD_MINUS = "A minus sign can only go before a number, such as -1 * {space.base}.";
  // Units that have no size of their own, away from an element.
  const ON_ELEMENT = /^(%|r?(em|ex|ch|cap|ic|lh)|cq(w|h|i|b|min|max))$/;
  // Screen-size units along the page's writing direction, which a project doesn't
  // have.
  const ON_WRITING = /^([sld]?v)([ib])$/;

  // What stops a calculation, as a message.
  class Problem extends Error {}
  const stop = (message) => {
    throw new Problem(message);
  };
  // What fn returns, or { error } when it stops.
  function tried(fn) {
    try {
      return fn();
    } catch (e) {
      if (e instanceof Problem) return { error: e.message };
      throw e;
    }
  }

  function checkUnit(n, unit) {
    if (kindOfUnit(unit) !== "number" || !unit) return;
    const typed = `${n}${unit}`;
    if (ON_ELEMENT.test(unit))
      stop(`${typed} can't be used, as ${unit} depends on the element the token is used on.`);
    const [, start, side] = unit.match(ON_WRITING) ?? [];
    if (side)
      stop(`${typed} can't be used, as ${unit} depends on the direction the page is written in. Use ${start}${side === "i" ? "w" : "h"}.`);
    stop(`${typed} can't be used. The units are px, rem, ms, s and screen-size units such as vw.`);
  }

  /* ── Reading ───────────────────────────────────────── */
  // A calculation is a tree of
  //   { is: "number", n, unit }        unit is "" for a plain number
  //   { is: "token", name }
  //   { is: "group", of }              what is in parentheses
  //   { is: "call", name, how, args }  how is round()'s strategy, or undefined
  //   { is: "math", op, left, right }  op is + - * or /
  //
  // Returns { root, names, units }, with the names of the tokens it uses and the
  // units typed in it, each once, or { error }. What was typed without a
  // function is put in calc().
  const read = (text) => tried(() => readAll(String(text)));

  function readAll(text) {
    const NUMBER = /(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)([a-z]+|%|)/iy;
    const SIGNED = /[-+−](?=[\d.])/y;
    const NAME = /\{([^{}]*)\}/y;
    const WORD = /[a-z][a-z-]*/iy;
    const names = new Set();
    const units = new Set();
    let at = 0;
    const space = () => {
      while (/\s/.test(text[at] ?? "")) at++;
    };
    const match = (pattern) => {
      pattern.lastIndex = at;
      const found = pattern.exec(text);
      if (found) at = pattern.lastIndex;
      return found;
    };
    // The next character, past any space, with a typographic minus as a hyphen.
    const next = () => {
      space();
      return text[at] === "−" ? "-" : text[at];
    };
    const take = (char) => next() === char && !!++at;

    function chain(ops, operand) {
      let left = operand();
      while (next() && ops.includes(next())) {
        const op = next();
        at++;
        left = { is: "math", op, left, right: operand() };
      }
      return left;
    }
    const sum = () => chain("+-", product);
    const product = () => chain("*/", value);

    function value() {
      if (!next()) stop(UNFINISHED);
      if (take("(")) return { is: "group", of: closed(sum) };
      const token = match(NAME);
      if (token) {
        const name = token[1].trim() || stop(NO_NAME);
        names.add(name);
        return { is: "token", name };
      }
      if ("{}".includes(next())) stop(UNCLOSED_NAME);
      const sign = match(SIGNED);
      const number = match(NUMBER);
      if (number) {
        const n = Number(`${sign && sign[0] !== "+" ? "-" : ""}${number[1]}`);
        const unit = number[2].toLowerCase();
        if (!Number.isFinite(n)) stop(`${number[1]} is too large.`);
        checkUnit(n, unit);
        if (unit) units.add(unit);
        return { is: "number", n, unit };
      }
      const called = match(WORD);
      if (called) return call(called[0].toLowerCase());
      stop(next() === "-" ? BAD_MINUS : "+*/,)".includes(next()) ? UNFINISHED : `${next()} can't be used in a calculation.`);
    }

    function closed(inside) {
      const found = inside();
      if (take(")")) return found;
      stop(!next() ? "Add a closing parenthesis." : next() === "," ? STRAY_COMMA : betweenValues());
    }

    // What to say about a character that comes where an operator should.
    const betweenValues = () => ("{}".includes(next()) && !/^\{[^{}]*\}/.test(text.slice(at)) ? UNCLOSED_NAME : NO_OPERATOR);

    function call(name) {
      if (next() !== "(") stop(`${name} can't be used in a calculation. Put a token's name in braces.`);
      if (!Object.hasOwn(FUNCTIONS, name)) stop(`${name}() can't be used here. A calculation can use ${FUNCTION_LIST}.`);
      at++;
      const how = name === "round" ? strategy() : undefined;
      const args = [];
      closed(() => {
        do args.push(sum());
        while (take(","));
      });
      const [fewest, most, message] = FUNCTIONS[name];
      if (args.length < fewest || args.length > most) stop(message);
      return { is: "call", name, how, args };
    }

    function strategy() {
      space();
      const start = at;
      const how = match(WORD)?.[0].toLowerCase();
      if (STRATEGIES.includes(how) && take(",")) return how;
      at = start;
    }

    const typed = sum();
    if (next() === ")") stop("There is a closing parenthesis too many.");
    if (next() === ",") stop(STRAY_COMMA);
    if (next()) stop(betweenValues());
    if (!names.size) stop(NEEDS_TOKEN);
    const inside = typed.is === "group" ? typed.of : typed;
    const root = inside.is === "call" ? inside : { is: "call", name: "calc", args: [inside] };
    return { root, names: [...names], units: [...units] };
  }

  /* ── Writing ───────────────────────────────────────── */
  // A calculation as CSS, with one space around each operator, as CSS needs
  // around + and -. tokenText gives the text for a token's name, and numberText
  // for a number and its unit; without them, both are as typed.
  function write(root, tokenText = (name) => `{${name}}`, numberText = (n, unit) => `${n}${unit}`) {
    const text = (x) => {
      if (x.is === "number") return numberText(x.n, x.unit);
      if (x.is === "token") return tokenText(x.name);
      if (x.is === "group") return `(${text(x.of)})`;
      if (x.is === "math") return `${text(x.left)} ${x.op} ${text(x.right)}`;
      return `${x.name}(${[...(x.how ? [x.how] : []), ...x.args.map(text)].join(", ")})`;
    };
    return text(root);
  }

  /* ── Checking ──────────────────────────────────────── */
  // What a calculation works out to, as { kind }, one of KINDS, by CSS's rules
  // for mixing them, or { error }. typeOf gives a token's type.
  const kindOf = (root, typeOf) => tried(() => ({ kind: kindIn(root, typeOf) }));

  function kindIn(x, typeOf) {
    const kind = (y) => kindIn(y, typeOf);
    if (x.is === "number") return kindOfUnit(x.unit);
    if (x.is === "token") return typeOf(x.name);
    if (x.is === "group") return kind(x.of);
    if (x.is === "math") return kindOfMath(x.op, kind(x.left), kind(x.right));
    const kinds = x.args.map(kind);
    const other = kinds.find((k) => k !== kinds[0]);
    if (x.name === "pow") {
      const wrong = kinds.find((k) => k !== "number");
      if (wrong) stop(`pow() takes only numbers, not a ${word(wrong)}.`);
    } else if (other) stop(`The values in ${x.name}() must all be of one kind, not a ${word(kinds[0])} and a ${word(other)}.`);
    return kinds[0];
  }

  function kindOfMath(op, left, right) {
    if (op === "*") {
      if (left !== "number" && right !== "number") stop(`A ${word(left)} can't be multiplied by a ${word(right)}. One of them has to be a number.`);
      return left === "number" ? right : left;
    }
    if (op === "/") {
      if (right !== "number") stop(`A ${word(left)} can't be divided by a ${word(right)}, only by a number.`);
      return left;
    }
    if (left !== right) stop(`A ${word(left)} and a ${word(right)} can't be added or subtracted.`);
    return left;
  }

  const calculationModel = { KINDS, FUNCTION_NAMES, kindOfUnit, isScreenUnit, read, write, kindOf };
  if (typeof module === "object" && module.exports) module.exports = calculationModel;
  else globalThis.calculationModel = calculationModel;
})();
