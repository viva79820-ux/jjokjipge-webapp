import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function isFile(candidate) {
  return existsSync(candidate) && statSync(candidate).isFile();
}

function resolveSpecifier(specifier, parentFile, root) {
  const base = specifier.startsWith("@/")
    ? path.join(root, specifier.slice(2))
    : path.resolve(path.dirname(parentFile), specifier);
  const found = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ].find((candidate) => isFile(candidate));
  if (!found) throw new Error(`모듈을 찾지 못했습니다: ${specifier}`);
  return found;
}

export function loadTypeScriptModule(entryFile, root) {
  const cache = new Map();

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
    new Function("require", "exports", "module", compiled)(
      (specifier) => {
        if (specifier === "server-only") return {};
        if (specifier === "lunar-javascript") return require(specifier);
        if (specifier.startsWith("node:")) return require(specifier);
        if (specifier.startsWith(".") || specifier.startsWith("@/")) {
          return instantiate(resolveSpecifier(specifier, filename, root));
        }
        throw new Error(`지원하지 않는 패키지: ${specifier}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }

  return instantiate(path.resolve(entryFile));
}
