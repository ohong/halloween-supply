import { spawn } from "node:child_process";

interface Step {
  label: string;
  cmd: string;
  args: string[];
}

function run(step: Step): Promise<{ label: string; code: number; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(step.cmd, step.args, { stdio: ["ignore", "pipe", "pipe"], env: process.env });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.on("close", (code) => resolve({ label: step.label, code: code ?? 1, output }));
  });
}

const typegen = await run({ label: "next typegen", cmd: "bunx", args: ["next", "typegen"] });
if (typegen.code !== 0) {
  process.stderr.write(typegen.output);
  process.exit(typegen.code);
}

const results = await Promise.all([
  run({ label: "tsc", cmd: "bunx", args: ["tsc", "--noEmit"] }),
  run({ label: "lint", cmd: "bun", args: ["run", "lint"] }),
  run({ label: "test", cmd: "bun", args: ["run", "test"] }),
]);

let failed = false;
for (const result of results) {
  if (result.code !== 0) {
    failed = true;
    process.stderr.write(`\n[${result.label}] failed (exit ${result.code}):\n${result.output}\n`);
  } else if (result.output.trim()) {
    process.stdout.write(result.output);
  }
}

if (failed) process.exit(1);
