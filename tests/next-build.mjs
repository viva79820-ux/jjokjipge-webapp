import { spawn } from "node:child_process";

// spawnSync blocks the fixture, so prerender looks like a use-cache timeout.
export function runNextBuild(env) {
  const child = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "build"],
    { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (status) => {
      resolve({ status, stdout, stderr });
    });
  });
}
