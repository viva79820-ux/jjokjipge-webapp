import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadTree(specifier) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    if (existsSync(path) && statSync(path).isDirectory()) {
      const index = ["index.ts", "index.tsx", "index.js"]
        .map((item) => join(path, item))
        .find((item) => existsSync(item));
      if (index) return index;
    }
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name === "server-only") return {};
        if (name === "lunar-javascript") return require(name);
        if (name.startsWith("node:")) return require(name);
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const { buildPreviewText } = loadTree("../lib/ai-saju/preview-text.ts");
const { calculateSaju } = loadTree("../lib/saju/index.ts");

test("정통 종합사주 첫 줄은 계절 장면 없이 사람입니다로 끝난다", () => {
  const stems = [..."戊己庚辛壬癸甲乙丙丁"];
  const keys = ["wood", "fire", "earth", "metal", "water"];
  const headlines = [];
  for (const [index, stem] of stems.entries()) {
    const base = calculateSaju({
      calendar: "solar",
      year: 2024,
      month: 2,
      day: 4 + index,
      hour: 10,
      minute: 30,
    });
    assert.equal(base.ok, true);
    assert.equal(base.chart.day.stem, stem);
    for (const key of keys) {
      const elements = { wood: 1, fire: 1, earth: 1, metal: 1, water: 1 };
      elements[key] = 4;
      const preview = buildPreviewText(
        { ...base.chart, elements },
        "dosa",
      );
      headlines.push(preview.traditional.headline);
    }
  }
  assert.equal(headlines.length, 50);
  for (const headline of headlines) {
    assert.match(headline, /사람입니다\.$/);
    assert.doesNotMatch(headline, /할 때, /);
    assert.doesNotMatch(headline, /^,/);
  }
});
