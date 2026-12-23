/*
 * Colors — model.
 *
 * Reading, writing and converting colors in every color space the 2025.10
 * Design Tokens format allows, and working out a color's hex fallback. A color
 * is { colorSpace, components, alpha? }, as the format stores it.
 *
 * Every space converts through linear sRGB, which can hold any color: its
 * numbers just go below 0 or above 1 for colors that sRGB can't show.
 *
 * Loaded as a classic script before token-values-model.js, which finds it as
 * globalThis.colorModel. Node loads it as CommonJS, for tests/.
 */
(function () {
  /* ── Color spaces ──────────────────────────────────── */
  // Each space's components, as [name, lowest, highest]. A hue stops short of
  // 360.
  const ANY = Infinity;
  const RGB = [["red", 0, 1], ["green", 0, 1], ["blue", 0, 1]];
  const XYZ = [["X", 0, 1], ["Y", 0, 1], ["Z", 0, 1]];
  const HUE = ["hue", 0, 360];
  const LAB = (top) => [["lightness", 0, top], ["a", -ANY, ANY], ["b", -ANY, ANY]];
  const LCH = (top) => [["lightness", 0, top], ["chroma", 0, ANY], HUE];
  const COLOR_SPACES = {
    srgb: RGB,
    oklch: LCH(1),
    oklab: LAB(1),
    hsl: [HUE, ["saturation", 0, 100], ["lightness", 0, 100]],
    hwb: [HUE, ["whiteness", 0, 100], ["blackness", 0, 100]],
    lch: LCH(100),
    lab: LAB(100),
    "display-p3": RGB,
    "srgb-linear": RGB,
    "a98-rgb": RGB,
    "prophoto-rgb": RGB,
    rec2020: RGB,
    "xyz-d65": XYZ,
    "xyz-d50": XYZ,
  };
  // Spaces CSS writes with a function of their own. The rest use color().
  const CSS_FUNCTIONS = new Set(["oklch", "oklab", "hsl", "hwb", "lch", "lab"]);

  // The names the color space list shows.
  const SPACE_NAMES = {
    oklch: "OKLCH",
    srgb: "sRGB (hex)",
    oklab: "OKLab",
    hsl: "HSL",
    hwb: "HWB",
    lch: "LCH",
    lab: "Lab",
    "display-p3": "Display P3",
    "srgb-linear": "Linear sRGB",
    "a98-rgb": "Adobe RGB (1998)",
    "prophoto-rgb": "ProPhoto RGB",
    rec2020: "Rec. 2020",
    "xyz-d65": "XYZ (D65)",
    "xyz-d50": "XYZ (D50)",
  };

  // What 100% is for each component, or null where a percent means nothing.
  const PERCENT = {
    oklch: [1, 0.4, null],
    oklab: [1, 0.4, 0.4],
    lch: [100, 150, null],
    lab: [100, 125, 125],
    hsl: [null, 100, 100],
    hwb: [null, 100, 100],
  };
  const percentOf = (space) => PERCENT[space] || [1, 1, 1];

  // How many decimals a converted component keeps. Enough that a hex color
  // comes back as the same hex.
  const DECIMALS = { oklch: [4, 5, 2], lch: [2, 2, 2], lab: [2, 2, 2], hsl: [2, 2, 2], hwb: [2, 2, 2] };
  const decimalsOf = (space) => DECIMALS[space] || [4, 4, 4];

  function colorHint(space) {
    return COLOR_SPACES[space]
      .map(([name, min, max]) => {
        if (min === -ANY) return name;
        if (name === "hue") return `hue from ${min} to under ${max}`;
        return max === ANY ? `${name} from ${min}` : `${name} ${min}–${max}`;
      })
      .join(", ");
  }

  function inColorSpace(space, components) {
    return (
      Object.hasOwn(COLOR_SPACES, space) &&
      Array.isArray(components) &&
      components.length === 3 &&
      COLOR_SPACES[space].every(([name, min, max], i) => {
        const n = components[i];
        if (n === "none") return true;
        return Number.isFinite(n) && n >= min && n <= max && !(name === "hue" && n === max);
      })
    );
  }

  const isAlpha = (v) => Number.isFinite(v) && v >= 0 && v <= 1;

  function isColor(v) {
    return (
      !!v &&
      typeof v === "object" &&
      inColorSpace(v.colorSpace, v.components) &&
      (v.alpha === undefined || isAlpha(v.alpha)) &&
      (v.hex === undefined || /^#[0-9a-f]{6}$/i.test(v.hex))
    );
  }

  /* ── Matrices ──────────────────────────────────────── */
  const times = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const product = (a, b) => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
  function inverse([[a, b, c], [d, e, f], [g, h, i]]) {
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
    const det = a * A + b * B + c * C;
    return [
      [A / det, (c * h - b * i) / det, (b * f - c * e) / det],
      [B / det, (a * i - c * g) / det, (c * d - a * f) / det],
      [C / det, (b * g - a * h) / det, (a * e - b * d) / det],
    ];
  }

  // Linear RGB to XYZ, from CSS Color 4. ProPhoto's is relative to D50.
  const SRGB_TO_XYZ = [
    [506752 / 1228815, 87881 / 245763, 12673 / 70218],
    [87098 / 409605, 175762 / 245763, 12673 / 175545],
    [7918 / 409605, 87881 / 737289, 1001167 / 1053270],
  ];
  const P3_TO_XYZ = [
    [608311 / 1250200, 189793 / 714400, 198249 / 1000160],
    [35783 / 156275, 247089 / 357200, 198249 / 2500400],
    [0, 32229 / 714400, 5220557 / 5000800],
  ];
  const A98_TO_XYZ = [
    [573536 / 994567, 263643 / 1420810, 187206 / 994567],
    [591459 / 1989134, 6239551 / 9945670, 374412 / 4972835],
    [53769 / 1989134, 351524 / 4972835, 4929758 / 4972835],
  ];
  const PROPHOTO_TO_XYZ_D50 = [
    [0.7977666449006423, 0.13518129740053308, 0.0313477341283922],
    [0.2880748288194013, 0.711835234241873, 0.00008993693872564],
    [0, 0, 0.8251046025104602],
  ];
  const REC2020_TO_XYZ = [
    [63426534 / 99577255, 20160776 / 139408157, 47086771 / 278816314],
    [26158966 / 99577255, 472592308 / 697040785, 8267143 / 139408157],
    [0, 19567812 / 697040785, 295819943 / 278816314],
  ];
  // Bradford chromatic adaptation.
  const D50_TO_D65 = [
    [0.955473421488075, -0.02309845494876471, 0.06325924320057072],
    [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
    [0.012314014864481998, -0.020507649298898964, 1.330365926242124],
  ];
  const XYZ_TO_SRGB = inverse(SRGB_TO_XYZ);
  const D50_WHITE = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];

  // OKLab, by Björn Ottosson, from linear sRGB.
  const SRGB_TO_LMS = [
    [0.4122214708, 0.5363325363, 0.0514459929],
    [0.2119034982, 0.6806995451, 0.1073969566],
    [0.0883024619, 0.2817188376, 0.6299787005],
  ];
  const LMS_TO_OKLAB = [
    [0.2104542553, 0.793617785, -0.0040720468],
    [1.9779984951, -2.428592205, 0.4505937099],
    [0.0259040371, 0.7827717662, -0.808675766],
  ];
  const LMS_TO_SRGB = inverse(SRGB_TO_LMS);
  const OKLAB_TO_LMS = inverse(LMS_TO_OKLAB);

  /* ── Transfer functions ────────────────────────────── */
  const signed = (f) => (v) => Math.sign(v) * f(Math.abs(v));
  const SRGB_CURVE = {
    toLinear: signed((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)),
    fromLinear: signed((v) => (v > 0.0031308 ? 1.055 * v ** (1 / 2.4) - 0.055 : 12.92 * v)),
  };
  const LINEAR = { toLinear: (v) => v, fromLinear: (v) => v };
  const A98_CURVE = { toLinear: signed((v) => v ** (563 / 256)), fromLinear: signed((v) => v ** (256 / 563)) };
  const PROPHOTO_CURVE = {
    toLinear: signed((v) => (v <= 16 / 512 ? v / 16 : v ** 1.8)),
    fromLinear: signed((v) => (v >= 1 / 512 ? v ** (1 / 1.8) : 16 * v)),
  };
  const [ALPHA_2020, BETA_2020] = [1.09929682680944, 0.018053968510807];
  const REC2020_CURVE = {
    toLinear: signed((v) => (v < BETA_2020 * 4.5 ? v / 4.5 : ((v + ALPHA_2020 - 1) / ALPHA_2020) ** (1 / 0.45))),
    fromLinear: signed((v) => (v >= BETA_2020 ? ALPHA_2020 * v ** 0.45 - (ALPHA_2020 - 1) : 4.5 * v)),
  };

  // An RGB or XYZ space: its curve, and its matrix to linear sRGB.
  function rgbSpace(curve, toSrgb) {
    const fromSrgb = inverse(toSrgb);
    return {
      toLinear: (c) => times(toSrgb, c.map(curve.toLinear)),
      fromLinear: (lin) => times(fromSrgb, lin).map(curve.fromLinear),
    };
  }
  const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const FROM_D50 = product(XYZ_TO_SRGB, D50_TO_D65);

  /* ── Lab and LCH ───────────────────────────────────── */
  const KAPPA = 24389 / 27;
  const EPSILON = 216 / 24389;

  function labToXyz([l, a, b]) {
    const fy = (l + 16) / 116, fx = a / 500 + fy, fz = fy - b / 200;
    const xyz = [
      fx ** 3 > EPSILON ? fx ** 3 : (116 * fx - 16) / KAPPA,
      l > KAPPA * EPSILON ? fy ** 3 : l / KAPPA,
      fz ** 3 > EPSILON ? fz ** 3 : (116 * fz - 16) / KAPPA,
    ];
    return xyz.map((v, i) => v * D50_WHITE[i]);
  }

  function xyzToLab(xyz) {
    const f = xyz.map((v, i) => v / D50_WHITE[i]).map((v) => (v > EPSILON ? Math.cbrt(v) : (KAPPA * v + 16) / 116));
    return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])];
  }

  // Polar to rectangular and back. A gray has no hue: 0.
  const fromPolar = ([l, c, h]) => [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
  function toPolar([l, a, b], gray) {
    const c = Math.hypot(a, b);
    return [l, c, c < gray ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
  }

  const labSpace = {
    toLinear: (c) => times(FROM_D50, labToXyz(c)),
    fromLinear: (lin) => xyzToLab(times(inverse(FROM_D50), lin)),
  };
  const oklabSpace = {
    toLinear: (c) => times(LMS_TO_SRGB, times(OKLAB_TO_LMS, c).map((v) => v ** 3)),
    fromLinear: (lin) => times(LMS_TO_OKLAB, times(SRGB_TO_LMS, lin).map(Math.cbrt)),
  };

  /* ── HSL and HWB ───────────────────────────────────── */
  function hslToRgb([h, s, l]) {
    [s, l] = [s / 100, l / 100];
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [f(0), f(8), f(4)];
  }

  function rgbToHsl([r, g, b]) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    let h = 0, s = 0;
    if (d > 1e-9) {
      s = l === 0 || l === 1 ? 0 : (max - l) / Math.min(l, 1 - l);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    if (s < 0) [h, s] = [h + 180, -s];
    return [h % 360, s * 100, l * 100];
  }

  function hwbToRgb([h, w, b]) {
    [w, b] = [w / 100, b / 100];
    if (w + b >= 1) return Array(3).fill(w / (w + b));
    return hslToRgb([h, 100, 50]).map((v) => v * (1 - w - b) + w);
  }

  function rgbToHwb(rgb) {
    return [rgbToHsl(rgb)[0], Math.min(...rgb) * 100, (1 - Math.max(...rgb)) * 100];
  }

  const viaSrgb = (to, from) => ({
    toLinear: (c) => to(c).map(SRGB_CURVE.toLinear),
    fromLinear: (lin) => from(lin.map(SRGB_CURVE.fromLinear)),
  });

  /* ── Every space ───────────────────────────────────── */
  const SPACES = {
    srgb: rgbSpace(SRGB_CURVE, IDENTITY),
    "srgb-linear": rgbSpace(LINEAR, IDENTITY),
    "display-p3": rgbSpace(SRGB_CURVE, product(XYZ_TO_SRGB, P3_TO_XYZ)),
    "a98-rgb": rgbSpace(A98_CURVE, product(XYZ_TO_SRGB, A98_TO_XYZ)),
    "prophoto-rgb": rgbSpace(PROPHOTO_CURVE, product(FROM_D50, PROPHOTO_TO_XYZ_D50)),
    rec2020: rgbSpace(REC2020_CURVE, product(XYZ_TO_SRGB, REC2020_TO_XYZ)),
    "xyz-d65": rgbSpace(LINEAR, XYZ_TO_SRGB),
    "xyz-d50": rgbSpace(LINEAR, FROM_D50),
    lab: labSpace,
    lch: { toLinear: (c) => labSpace.toLinear(fromPolar(c)), fromLinear: (lin) => toPolar(labSpace.fromLinear(lin), 0.0015) },
    oklab: oklabSpace,
    oklch: { toLinear: (c) => oklabSpace.toLinear(fromPolar(c)), fromLinear: (lin) => toPolar(oklabSpace.fromLinear(lin), 0.00002) },
    hsl: viaSrgb(hslToRgb, rgbToHsl),
    hwb: viaSrgb(hwbToRgb, rgbToHwb),
  };

  // A missing component counts as 0.
  const numbers = (components) => components.map((n) => (n === "none" ? 0 : n));
  const toLinear = (color) => SPACES[color.colorSpace].toLinear(numbers(color.components));

  function rounded(space, components) {
    const places = decimalsOf(space);
    return components.map((n, i) => {
      let v = Number(n.toFixed(places[i])) || 0; // no -0
      if (COLOR_SPACES[space][i][0] === "hue" && v >= 360) v -= 360;
      return v;
    });
  }

  // Whether linear sRGB can be shown in sRGB, up to half a step of hex.
  const HALF_STEP = 0.5 / 255;
  const fitsSrgb = (lin) => lin.map(SRGB_CURVE.fromLinear).every((v) => v >= -HALF_STEP && v <= 1 + HALF_STEP);

  // Whether components are inside a space, allowing for rounding.
  function fitsSpace(space, components) {
    return COLOR_SPACES[space].every(([, min, max], i) => {
      const slack = max === ANY ? 0 : (max - min) * 1e-4;
      return components[i] >= min - slack && components[i] <= max + slack;
    });
  }

  // The color nearest to lin that fits, found by lowering its OKLCH chroma and
  // keeping its lightness and hue.
  function nearest(lin, fits) {
    const [l, c, h] = SPACES.oklch.fromLinear(lin);
    const at = (chroma) => SPACES.oklch.toLinear([Math.min(1, Math.max(0, l)), chroma, h]);
    let [low, high] = [0, c];
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (fits(at(mid))) low = mid;
      else high = mid;
    }
    return at(low);
  }

  const clampTo = (space, components) =>
    components.map((n, i) => {
      const [name, min, max] = COLOR_SPACES[space][i];
      return name === "hue" ? n : Math.min(max, Math.max(min, n));
    });

  // The color in another space, as { color, exact }. A space that can't show
  // it gets the nearest color it can, and exact is false.
  function convertColor(color, space) {
    const lin = toLinear(color);
    let components = SPACES[space].fromLinear(lin);
    let exact = true;
    if (!fitsSpace(space, components)) {
      exact = false;
      components = SPACES[space].fromLinear(nearest(lin, (x) => fitsSpace(space, SPACES[space].fromLinear(x))));
    }
    // sRGB is shown and typed as hex, so it keeps to hex steps.
    if (space === "srgb") components = clampTo(space, components).map((v) => Math.round(255 * v) / 255);
    const out = { colorSpace: space, components: rounded(space, clampTo(space, components)) };
    if (color.alpha !== undefined) out.alpha = color.alpha;
    return { color: out, exact };
  }

  // The six-digit hex color nearest to a color, as { hex, exact }. exact is
  // false when sRGB can't show the color.
  function hexFallback(color) {
    let lin = toLinear(color);
    const exact = fitsSrgb(lin);
    if (!exact) lin = nearest(lin, fitsSrgb);
    const hex = lin
      .map(SRGB_CURVE.fromLinear)
      .map((v) => Math.round(255 * Math.min(1, Math.max(0, v))).toString(16).padStart(2, "0"))
      .join("");
    return { hex: `#${hex}`, exact };
  }

  /* ── Reading what was typed ────────────────────────── */
  const NUMBER = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?";
  const HEX = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

  // "50%" or "0.5". A bare number over 1 is a percent.
  function readAlpha(text) {
    const match = String(text).trim().match(new RegExp(`^(${NUMBER})(%?)$`, "i"));
    if (!match) return null;
    const n = Number(match[1]);
    const alpha = match[2] || n > 1 ? n / 100 : n;
    return isAlpha(alpha) ? alpha : null;
  }

  function readHexColor(text) {
    let hex = text.match(HEX)[1].toLowerCase();
    if (hex.length < 6) hex = hex.replace(/./g, "$&$&");
    const [r, g, b, a] = hex.match(/../g).map((pair) => Number((parseInt(pair, 16) / 255).toFixed(4)));
    return { color: { colorSpace: "srgb", components: [r, g, b] }, alpha: a, hex: `#${hex.slice(0, 6)}` };
  }

  // One component as typed: a number, a percent, a hue in degrees, or none.
  function readComponent(text, space, i) {
    if (text.toLowerCase() === "none") return "none";
    const match = text.match(new RegExp(`^(${NUMBER})(%|deg)?$`, "i"));
    if (!match) return null;
    const n = Number(match[1]);
    const isHue = COLOR_SPACES[space][i][0] === "hue";
    const scale = percentOf(space)[i];
    if (match[2] === "%") return scale === null ? null : Number(((n * scale) / 100).toPrecision(12));
    if (match[2] && !isHue) return null;
    return isHue && (n < 0 || n >= 360) ? ((n % 360) + 360) % 360 : n;
  }

  const example = (space) =>
    space === "srgb"
      ? "a hex color, such as #3366ff"
      : space === "oklch"
        ? "oklch(0.58 0.22 264), the three numbers alone, or a hex color"
        : `${colorText(convertColor({ colorSpace: "oklch", components: [0.58, 0.22, 264] }, space).color)}, the three numbers alone, or a hex color`;

  // Reads a color as typed: a hex color, a CSS color such as oklch(0.58 0.22
  // 264) or color(display-p3 1 0 0), or three numbers in space. A hex color
  // is converted to space; a CSS color keeps its own. An alpha can follow a
  // slash. Returns { color, hex? } or { error }, where hex is the hex that was
  // typed, and the color has an alpha only when one was typed.
  function readColorText(text, space = "oklch") {
    let body = String(text).trim();
    let alphaText = null;
    const slash = body.match(/^(.*?)\s*\/\s*([^/]*?)\s*\)?\s*$/);
    if (slash && !HEX.test(body)) {
      body = slash[1] + (/\(/.test(slash[1]) && !/\)$/.test(slash[1]) ? ")" : "");
      alphaText = slash[2];
    }
    const alpha = alphaText === null ? undefined : readAlpha(alphaText);
    if (alpha === null) return { error: "Enter an opacity from 0% to 100% after the slash." };
    if (HEX.test(body)) {
      const typed = readHexColor(body);
      const color = space === "srgb" ? typed.color : convertColor(typed.color, space).color;
      const a = alpha ?? typed.alpha;
      return { color: a === undefined ? color : { ...color, alpha: a }, hex: typed.hex };
    }
    let into = space;
    let args = body;
    const call = body.match(/^([a-z][a-z0-9-]*)\(\s*(.*?)\s*\)$/i);
    if (call) {
      const name = call[1].toLowerCase();
      if (name === "color") {
        const [first, ...rest] = call[2].split(/[\s,]+/);
        into = first?.toLowerCase();
        args = rest.join(" ");
        if (!Object.hasOwn(COLOR_SPACES, into) || CSS_FUNCTIONS.has(into))
          return { error: `color() takes one of these spaces: ${Object.keys(COLOR_SPACES).filter((s) => !CSS_FUNCTIONS.has(s)).join(", ")}.` };
      } else if (CSS_FUNCTIONS.has(name)) {
        [into, args] = [name, call[2]];
      } else return { error: `Enter ${example(space)}.` };
    } else if (space === "srgb" && !/\d\s*[\s,]\s*\S/.test(body)) {
      return { error: `Enter ${example(space)}.` };
    }
    const parts = args.trim().split(/\s*,\s*|\s+/);
    const components = parts.length === 3 ? parts.map((p, i) => readComponent(p, into, i)) : [];
    if (!inColorSpace(into, components)) {
      if (parts.length === 3 && !components.includes(null))
        return { error: `Enter three ${into} numbers: ${colorHint(into)}.` };
      return { error: `Enter ${example(space)}.` };
    }
    const color = { colorSpace: into, components };
    return { color: alpha === undefined ? color : { ...color, alpha } };
  }

  // CSS's color names, for reading a color inside CSS.
  const CSS_NAMES = new Map(
    `
    aliceblue=f0f8ff antiquewhite=faebd7 aqua=00ffff aquamarine=7fffd4 azure=f0ffff beige=f5f5dc bisque=ffe4c4
    black=000000 blanchedalmond=ffebcd blue=0000ff blueviolet=8a2be2 brown=a52a2a burlywood=deb887 cadetblue=5f9ea0
    chartreuse=7fff00 chocolate=d2691e coral=ff7f50 cornflowerblue=6495ed cornsilk=fff8dc crimson=dc143c cyan=00ffff
    darkblue=00008b darkcyan=008b8b darkgoldenrod=b8860b darkgray=a9a9a9 darkgreen=006400 darkgrey=a9a9a9
    darkkhaki=bdb76b darkmagenta=8b008b darkolivegreen=556b2f darkorange=ff8c00 darkorchid=9932cc darkred=8b0000
    darksalmon=e9967a darkseagreen=8fbc8f darkslateblue=483d8b darkslategray=2f4f4f darkslategrey=2f4f4f
    darkturquoise=00ced1 darkviolet=9400d3 deeppink=ff1493 deepskyblue=00bfff dimgray=696969 dimgrey=696969
    dodgerblue=1e90ff firebrick=b22222 floralwhite=fffaf0 forestgreen=228b22 fuchsia=ff00ff gainsboro=dcdcdc
    ghostwhite=f8f8ff gold=ffd700 goldenrod=daa520 gray=808080 green=008000 greenyellow=adff2f grey=808080
    honeydew=f0fff0 hotpink=ff69b4 indianred=cd5c5c indigo=4b0082 ivory=fffff0 khaki=f0e68c lavender=e6e6fa
    lavenderblush=fff0f5 lawngreen=7cfc00 lemonchiffon=fffacd lightblue=add8e6 lightcoral=f08080 lightcyan=e0ffff
    lightgoldenrodyellow=fafad2 lightgray=d3d3d3 lightgreen=90ee90 lightgrey=d3d3d3 lightpink=ffb6c1
    lightsalmon=ffa07a lightseagreen=20b2aa lightskyblue=87cefa lightslategray=778899 lightslategrey=778899
    lightsteelblue=b0c4de lightyellow=ffffe0 lime=00ff00 limegreen=32cd32 linen=faf0e6 magenta=ff00ff maroon=800000
    mediumaquamarine=66cdaa mediumblue=0000cd mediumorchid=ba55d3 mediumpurple=9370db mediumseagreen=3cb371
    mediumslateblue=7b68ee mediumspringgreen=00fa9a mediumturquoise=48d1cc mediumvioletred=c71585
    midnightblue=191970 mintcream=f5fffa mistyrose=ffe4e1 moccasin=ffe4b5 navajowhite=ffdead navy=000080
    oldlace=fdf5e6 olive=808000 olivedrab=6b8e23 orange=ffa500 orangered=ff4500 orchid=da70d6 palegoldenrod=eee8aa
    palegreen=98fb98 paleturquoise=afeeee palevioletred=db7093 papayawhip=ffefd5 peachpuff=ffdab9 peru=cd853f
    pink=ffc0cb plum=dda0dd powderblue=b0e0e6 purple=800080 rebeccapurple=663399 red=ff0000 rosybrown=bc8f8f
    royalblue=4169e1 saddlebrown=8b4513 salmon=fa8072 sandybrown=f4a460 seagreen=2e8b57 seashell=fff5ee
    sienna=a0522d silver=c0c0c0 skyblue=87ceeb slateblue=6a5acd slategray=708090 slategrey=708090 snow=fffafa
    springgreen=00ff7f steelblue=4682b4 tan=d2b48c teal=008080 thistle=d8bfd8 tomato=ff6347 turquoise=40e0d0
    violet=ee82ee wheat=f5deb3 white=ffffff whitesmoke=f5f5f5 yellow=ffff00 yellowgreen=9acd32
    `
      .trim()
      .split(/\s+/)
      .map((pair) => pair.split("=")),
  );

  // Reads one raw color inside CSS: a name, a hex color with its #, or a CSS
  // color such as oklch(0.58 0.22 264 / 50%). Returns { color, css }, where css is
  // how it is written, or null.
  function readCssColor(text) {
    const css = text.trim().toLowerCase();
    if (css === "transparent") return { color: { colorSpace: "srgb", components: [0, 0, 0], alpha: 0 }, css };
    if (CSS_NAMES.has(css)) return { color: readHexColor(CSS_NAMES.get(css)).color, css };
    if (!/^#|\(.*\)$/.test(css)) return null;
    const { color } = readColorText(css, "srgb");
    if (!color) return null;
    return { color, css: css.startsWith("#") ? css : cssFileColor(color) };
  }

  /* ── Mixing ────────────────────────────────────────── */
  // The names of components that mean the same in two spaces, where they differ.
  const SAME_COMPONENT = { X: "red", Y: "green", Z: "blue", saturation: "chroma" };
  const componentNames = (space) => COLOR_SPACES[space].map(([name]) => SAME_COMPONENT[name] ?? name);

  // A color's components in another space, not rounded, as browsers convert
  // colors to mix them. A component that is none stays none where the space has
  // the same one, and a gray has no hue there. A color already in the space is
  // left as it is, so a gray written with a hue keeps it.
  function componentsToMix(color, space) {
    if (color.colorSpace === space) return color.components;
    const from = componentNames(color.colorSpace);
    const missing = new Set(from.filter((_, i) => color.components[i] === "none"));
    const components = SPACES[space].fromLinear(toLinear(color));
    if (space === "oklch" && components[1] < 0.00002) missing.add("hue");
    return componentNames(space).map((name, i) => (missing.has(name) ? "none" : components[i]));
  }

  // Mixes two colors as CSS's color-mix() does: in space, taking share of the
  // second and the rest from the first. The result is in that space, not rounded.
  // One color's none takes the other's component, hues go the shorter way
  // around, and a see-through color counts for less.
  function mixColors(space, first, second, share) {
    const [a, b] = [first, second].map((color) => componentsToMix(color, space));
    const [alphaA, alphaB] = [first.alpha ?? 1, second.alpha ?? 1];
    const between = (x, y) => x * (1 - share) + y * share;
    const alpha = between(alphaA, alphaB);
    const components = COLOR_SPACES[space].map(([name], i) => {
      const x = a[i] === "none" ? b[i] : a[i];
      const y = b[i] === "none" ? a[i] : b[i];
      if (x === "none") return "none";
      if (name === "hue") {
        const turn = ((((y - x) % 360) + 540) % 360) - 180;
        return (((x + (turn === -180 && y > x ? 180 : turn) * share) % 360) + 360) % 360;
      }
      return alpha ? between(x * alphaA, y * alphaB) / alpha : 0;
    });
    return { colorSpace: space, components, alpha };
  }

  /* ── Writing colors ────────────────────────────────── */
  const num = (n) => (n === "none" ? n : String(n));

  // A color as it is typed: oklch(0.58 0.22 264), a hex color in sRGB, or
  // color(display-p3 1 0 0). withAlpha adds an opacity that isn't 100%.
  function colorText(color, withAlpha = false) {
    if (!isColor(color)) return "";
    const { colorSpace: space, components } = color;
    let text;
    if (space === "srgb") text = color.hex || hexFallback(color).hex;
    else if (space === "hsl" || space === "hwb")
      text = `${space}(${num(components[0])} ${num(components[1])}% ${num(components[2])}%)`;
    else if (CSS_FUNCTIONS.has(space)) text = `${space}(${components.map(num).join(" ")})`;
    else text = `color(${space} ${components.map(num).join(" ")})`;
    return withAlpha && color.alpha !== undefined && color.alpha < 1 ? `${text} / ${alphaText(color.alpha)}` : text;
  }

  const alphaText = (alpha) => `${Number(((alpha ?? 1) * 100).toFixed(1))}%`;

  // An OKLCH color as CSS for reading, not for keeping: lightness and chroma to
  // 3 decimals, hue to 1, and the opacity only when it isn't full.
  function roundedText({ components: [l, c, h], alpha }) {
    const round = (n, places) => (n === "none" ? n : Number(n.toFixed(places)));
    const opacity = alphaText(alpha);
    const hue = round(h, 1);
    return `oklch(${round(l, 3)} ${round(c, 3)} ${hue === 360 ? 0 : hue}${opacity === "100%" ? "" : ` / ${opacity}`})`;
  }

  // A color in its own space as CSS, with the opacity given, or none.
  function inOwnSpace({ colorSpace, components }, alpha) {
    const isPercent = colorSpace === "hsl" || colorSpace === "hwb";
    const parts = components.map((n, i) => (isPercent && i > 0 && n !== "none" ? `${n}%` : n)).join(" ");
    const opacity = alpha === undefined ? "" : ` / ${alpha}`;
    return CSS_FUNCTIONS.has(colorSpace) ? `${colorSpace}(${parts}${opacity})` : `color(${colorSpace} ${parts}${opacity})`;
  }

  // The color as CSS for a swatch, or null. Made only from checked parts, since
  // a project file can hold anything.
  const cssColor = (v) => (isColor(v) ? inOwnSpace(v, v.alpha ?? 1) : null);

  // The color as the CSS file has it, or null: an opacity only when it isn't
  // full.
  const cssFileColor = (v) => (isColor(v) ? inOwnSpace(v, v.alpha === 1 ? undefined : v.alpha) : null);

  const colorModel = {
    COLOR_SPACES,
    SPACE_NAMES,
    colorHint,
    inColorSpace,
    isAlpha,
    isColor,
    convertColor,
    hexFallback,
    readAlpha,
    readColorText,
    readCssColor,
    mixColors,
    colorText,
    alphaText,
    roundedText,
    cssColor,
    cssFileColor,
  };
  if (typeof module === "object" && module.exports) module.exports = colorModel;
  else globalThis.colorModel = colorModel;
})();
