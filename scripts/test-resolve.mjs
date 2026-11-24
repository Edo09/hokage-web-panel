// Module resolution for `npm test`: node:test runs the panel's .ts sources with
// Node's built-in type stripping. Vite and tsc resolve the panel's imports on
// their own; plain Node can't, so this fills the gaps:
//   - "@/..." is src/ (the alias in vite.config.ts and tsconfig "paths");
//   - imports leave out the extension ("./utils" → "./utils.ts");
//   - the Supabase client reads import.meta.env at load, which Node doesn't
//     have, so it maps to a stub that throws if a test ever calls it.
// Only .ts runs under `npm test` (Node can't strip JSX): pure rules live in
// src/lib. Test-only: nothing in the panel imports this file.
import { statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = new URL("../src/", import.meta.url);
const SUPABASE_CLIENT = new URL("lib/supabaseClient.ts", SRC).href;
const SUPABASE_STUB = new URL("./test-stubs/supabaseClient.mjs", import.meta.url).href;

const SUFFIXES = ["", ".ts", "/index.ts"];

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isOwnFile(url) {
  return url != null && url.startsWith("file:") && !url.includes("/node_modules/");
}

/** "@/…" and extensionless relative imports from the panel's own files → a file URL. */
function findOwnFile(specifier, parentURL) {
  let base = null;
  if (specifier.startsWith("@/")) {
    base = new URL(specifier.slice(2), SRC);
  } else if (isOwnFile(parentURL) && (specifier.startsWith("./") || specifier.startsWith("../"))) {
    base = new URL(specifier, parentURL);
  }
  if (base == null) return null;
  const path = fileURLToPath(base);
  for (const suffix of SUFFIXES) {
    if (isFile(path + suffix)) return pathToFileURL(path + suffix).href;
  }
  return null;
}

export function resolve(specifier, context, nextResolve) {
  const found = findOwnFile(specifier, context.parentURL);
  if (found === SUPABASE_CLIENT) return { url: SUPABASE_STUB, format: "module", shortCircuit: true };

  const result = found != null ? { url: found, shortCircuit: true } : nextResolve(specifier, context);
  if (isOwnFile(result.url) && result.url.endsWith(".ts")) {
    return { ...result, format: "module-typescript" };
  }
  return result;
}
