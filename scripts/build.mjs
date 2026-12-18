import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverTargets, validateBuiltTarget } from "./lib/targets.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..");

function copyDirectory(srcDir, destDir, filterFn = null) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });

  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (filterFn && !filterFn(entry, srcPath)) {
      continue;
    }
    if (entry.isDirectory()) {
      copyDirectory(srcPath, destPath, filterFn);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function buildTarget(targetName, repoRoot = DEFAULT_REPO_ROOT) {
  const targetSrcDir = path.join(repoRoot, "src", "targets", targetName);
  if (!fs.existsSync(path.join(targetSrcDir, "manifest.json"))) {
    throw new Error(`Unknown browser target "${targetName}" (expected ${targetSrcDir}\\manifest.json).`);
  }

  const distDir = path.join(repoRoot, "dist", targetName);
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  copyDirectory(
    path.join(repoRoot, "src", "shared"),
    path.join(distDir, "shared"),
    (entry) => entry.isDirectory() || entry.name.endsWith(".js") || entry.name.endsWith(".css")
  );
  copyDirectory(
    path.join(repoRoot, "src", "assets", "icons"),
    path.join(distDir, "icons"),
    (entry) => entry.isDirectory() || entry.name.endsWith(".png")
  );
  copyDirectory(targetSrcDir, distDir);

  const validation = validateBuiltTarget(targetName, distDir);
  return { targetName, distDir, ...validation };
}

export function buildAll(requestedTargets = [], repoRoot = DEFAULT_REPO_ROOT) {
  const available = discoverTargets(repoRoot);
  if (available.length === 0) {
    throw new Error(`No browser targets found under ${path.join(repoRoot, "src", "targets")}.`);
  }

  const targets = requestedTargets.length > 0 ? requestedTargets : available;
  return targets.map((target) => buildTarget(target, repoRoot));
}

function main() {
  const args = process.argv.slice(2);
  const validateOnly = args.includes("--validate-only");
  const targetArgs = args.filter((arg) => !arg.startsWith("--"));

  if (validateOnly) {
    const targets = targetArgs.length > 0 ? targetArgs : discoverTargets(DEFAULT_REPO_ROOT);
    for (const target of targets) {
      const distDir = path.join(DEFAULT_REPO_ROOT, "dist", target);
      const result = validateBuiltTarget(target, distDir);
      console.log(`Validated ${target} (${result.files.length} files): ${distDir}`);
    }
    return;
  }

  const results = buildAll(targetArgs, DEFAULT_REPO_ROOT);
  for (const res of results) {
    console.log(`Built ${res.targetName} v${res.manifest.version} (${res.files.length} files) -> ${res.distDir}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
