// Writes the Compose and Flutter token files of every token fixture into one directory, for a real compiler to check
// (.github/workflows/native-compile.yml runs kotlinc and dart analyze on them). The string tests in
// test/design-to-code.test.ts decode the literals by each language's documented escapes; only a compiler shows the
// file as a whole parses and type-checks (a missed keyword, a top-level name two collections share, an escape a lexer
// reads differently than its docs say).
//
//   bun test/native-compile/generate.ts <outDir>
//
// <outDir>/kotlin/<fixture>/DesignTokens.kt   package designtwin.fixtures.<fixture> (one package each, so one
//                                             kotlinc run compiles them all)
// <outDir>/flutter/                           a Flutter package: pubspec.yaml, analysis_options.yaml and
//                                             lib/<fixture>/design_tokens.dart
//
// Each file comes from the real CLI (design-to-code/tokens.ts --native), the way a consumer project gets it. The
// fixtures are the repo's own token catalogs (eval and live-test inputs) plus fixtures/*.json here: escaping.json
// (control characters, `$`, backslash runs, lone surrogates) and kinds.json (every native kind, reserved words, mode
// and type names that collide), scripts.json (a name in each of several scripts, in ASCII only here) and fixtures/styles/ (a catalog with the style files beside it, which --native reads; its
// golden/ is what test/tokens-native-styles.test.ts compares against). Exit 1 when the CLI fails or writes no file.
//
// Locally (kotlinc and flutter on PATH, the jars of compose-jars.txt in <jars>), the same checks as CI:
//   kotlinc -jvm-target 17 -Werror -cp <jars joined by ':'> -d <tmp>/tokens.jar <outDir>/kotlin
//   cd <outDir>/flutter, then: flutter pub get, then: dart analyze --fatal-warnings .
import fs from "node:fs";
import path from "node:path";
import { runSync } from "../../design-to-code/proc.ts";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const TOKENS = path.join(ROOT, "design-to-code", "tokens.ts");

/** fixture name (a Kotlin package segment and a Dart directory: lowercase, digits, `_`) → its tokens.json */
const FIXTURES: Record<string, string> = {
  escaping: "test/native-compile/fixtures/escaping.json",
  kinds: "test/native-compile/fixtures/kinds.json",
  scripts: "test/native-compile/fixtures/scripts.json",
  // with the style files beside it (styles.text.json …), which --native reads into the file's typography
  styles: "test/native-compile/fixtures/styles/tokens.json",
  livetest3: "test/fixtures/livetest3/design-system/tokens.json",
  build_screen: "claude-plugin/skills/build-screen/evals/files/design-system/tokens.json",
  design_in_figma: "claude-plugin/skills/design-in-figma/evals/files/design-system/tokens.json",
  audit_design: "claude-plugin/skills/audit-design/evals/files/store-project/design/export/design-system/tokens.json",
};

const PUBSPEC = `name: design_twin_native_compile
description: Generated Design Twin token files, analyzed in CI (never published).
publish_to: none
environment:
  sdk: ^3.5.0
dependencies:
  flutter:
    sdk: flutter
`;
// No lint package: the check is that the file compiles. Warnings fail `dart analyze`, infos are printed.
const ANALYSIS_OPTIONS = `analyzer:
  language:
    strict-casts: true
    strict-raw-types: true
`;

function generate(outDir: string, platform: "compose" | "flutter", name: string, input: string): string {
  const tmp = fs.mkdtempSync(path.join(outDir, `.${platform}-${name}-`));
  const args = [TOKENS, path.join(ROOT, input), tmp, "--native", platform];
  if (platform === "compose") args.push("--package", `designtwin.fixtures.${name}`);
  const r = runSync(process.execPath, args);
  const file = platform === "compose" ? "DesignTokens.kt" : "design_tokens.dart";
  const written = path.join(tmp, file);
  if (r.status !== 0 || !fs.existsSync(written)) {
    process.stderr.write(`${name} (${platform}): tokens.ts exited ${r.status}${r.error ? ` (${r.error.message})` : ""}, wrote ${fs.existsSync(written) ? file : "no " + file}\n${r.stdout}${r.stderr}`);
    process.exit(1);
  }
  const dest = platform === "compose" ? path.join(outDir, "kotlin", name, file) : path.join(outDir, "flutter", "lib", name, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(written, dest);
  fs.rmSync(tmp, { recursive: true, force: true });
  return dest;
}

const outArg = process.argv[2];
if (!outArg) { process.stderr.write("usage: bun test/native-compile/generate.ts <outDir>\n"); process.exit(2); }
const outDir = path.resolve(outArg);
fs.mkdirSync(path.join(outDir, "flutter"), { recursive: true });
fs.writeFileSync(path.join(outDir, "flutter", "pubspec.yaml"), PUBSPEC);
fs.writeFileSync(path.join(outDir, "flutter", "analysis_options.yaml"), ANALYSIS_OPTIONS);
for (const [name, input] of Object.entries(FIXTURES)) {
  for (const platform of ["compose", "flutter"] as const) process.stdout.write(`${path.relative(outDir, generate(outDir, platform, name, input))}\n`);
}
