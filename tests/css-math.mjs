// Stands in for the browser in tests: works out a CSS calculation in px, as the
// values page does by giving it to an element. It knows only what the values
// model passes on: numbers, px, + - * / and the functions a calculation can use.
// Like a browser, it gives NaN when the result isn't a finite number.

const STRATEGIES = { nearest: Math.round, up: Math.ceil, down: Math.floor, "to-zero": Math.trunc };
const FUNCTIONS = {
  calc: (x) => x,
  min: Math.min,
  max: Math.max,
  clamp: (low, x, high) => Math.max(low, Math.min(x, high)),
  pow: Math.pow,
  round: (...args) => {
    const [how, x, step] = args.length === 3 ? args : [Math.round, ...args];
    return how(x / step) * step;
  },
};

export function cssMath(css) {
  const js = css
    .replace(/(\d)px\b/g, "$1")
    .replace(/\b(nearest|up|down|to-zero)\b/g, (how) => `S["${how}"]`)
    .replace(/\b(calc|min|max|clamp|round|pow)\(/g, "F.$1(");
  const rest = js.replace(/S\["[a-z-]+"\]|F\.[a-z]+/g, "").replace(/\d(?:e[+-]?\d+)?/g, "");
  if (/[^\s().,+*/-]/.test(rest)) throw new Error(`Not CSS math the stand-in knows: ${css}`);
  const px = new Function("F", "S", `return ${js}`)(FUNCTIONS, STRATEGIES);
  return Number.isFinite(px) ? px : NaN;
}
