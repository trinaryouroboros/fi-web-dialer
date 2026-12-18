import fs from "node:fs";
import path from "node:path";

export function discoverTargets(repoRoot) {
  const targetsDir = path.join(repoRoot, "src", "targets");
  if (!fs.existsSync(targetsDir)) {
    return [];
  }

  return fs
    .readdirSync(targetsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => fs.existsSync(path.join(targetsDir, entry.name, "manifest.json")))
    .map((entry) => entry.name)
    .sort();
}

export function collectRelativeFiles(rootDir, prefix = "") {
  const results = [];
  if (!fs.existsSync(rootDir)) {
    return results;
  }

  const entries = fs.readdirSync(rootDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectRelativeFiles(full, rel));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }
  return results;
}

function assertFileExists(distDir, fileSet, relPath, contextLabel) {
  const normalized = String(relPath || "").replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || normalized.includes("..")) {
    throw new Error(`Invalid relative path in ${contextLabel}: "${relPath}"`);
  }
  if (!fileSet.has(normalized)) {
    throw new Error(`Missing file referenced by ${contextLabel}: "${normalized}" in ${distDir}`);
  }
}

export function validateBuiltTarget(targetName, distDir) {
  const manifestPath = path.join(distDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Target "${targetName}" is missing manifest.json in ${distDir}`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const files = collectRelativeFiles(distDir);
  const fileSet = new Set(files);

  if (manifest.manifest_version !== 3) {
    throw new Error(`Target "${targetName}" must use manifest_version 3.`);
  }
  if (typeof manifest.name !== "string" || !manifest.name.trim()) {
    throw new Error(`Target "${targetName}" manifest.name must be a non-empty string.`);
  }
  if (typeof manifest.version !== "string" || !/^\d+(\.\d+){1,3}$/.test(manifest.version)) {
    throw new Error(`Target "${targetName}" manifest.version "${manifest.version}" is invalid.`);
  }
  if (typeof manifest.description !== "string" || !manifest.description.trim()) {
    throw new Error(`Target "${targetName}" manifest.description must be a non-empty string.`);
  }
  if (manifest.homepage_url !== undefined) {
    let parsedUrl;
    try {
      parsedUrl = new URL(manifest.homepage_url);
    } catch {
      throw new Error(`Target "${targetName}" manifest.homepage_url "${manifest.homepage_url}" is not a valid URL.`);
    }
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      throw new Error(`Target "${targetName}" manifest.homepage_url must use http/https.`);
    }
  }

  if (manifest.icons) {
    for (const [size, iconPath] of Object.entries(manifest.icons)) {
      assertFileExists(distDir, fileSet, iconPath, `icons["${size}"]`);
    }
  }

  if (manifest.action) {
    if (manifest.action.default_popup) {
      assertFileExists(distDir, fileSet, manifest.action.default_popup, "action.default_popup");
    }
    if (manifest.action.default_icon && typeof manifest.action.default_icon === "object") {
      for (const [size, iconPath] of Object.entries(manifest.action.default_icon)) {
        assertFileExists(distDir, fileSet, iconPath, `action.default_icon["${size}"]`);
      }
    }
  }

  if (Array.isArray(manifest.protocol_handlers)) {
    for (let i = 0; i < manifest.protocol_handlers.length; i += 1) {
      const handler = manifest.protocol_handlers[i];
      if (!handler?.protocol || !handler?.name || !handler?.uriTemplate) {
        throw new Error(`Target "${targetName}" protocol_handlers[${i}] requires protocol, name, and uriTemplate.`);
      }
      if (!String(handler.uriTemplate).includes("%s")) {
        throw new Error(`Target "${targetName}" protocol_handlers[${i}].uriTemplate must contain "%s".`);
      }
      if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(handler.uriTemplate)) {
        const localPath = String(handler.uriTemplate).split(/[?#]/)[0].replace(/^\/+/, "");
        assertFileExists(distDir, fileSet, localPath, `protocol_handlers[${i}].uriTemplate`);
      }
    }
  }

  if (Array.isArray(manifest.background?.scripts)) {
    for (const scriptPath of manifest.background.scripts) {
      assertFileExists(distDir, fileSet, scriptPath, "background.scripts");
    }
  } else if (typeof manifest.background?.service_worker === "string") {
    assertFileExists(distDir, fileSet, manifest.background.service_worker, "background.service_worker");
  } else {
    throw new Error(`Target "${targetName}" must define background.scripts or background.service_worker.`);
  }

  if (!Array.isArray(manifest.content_scripts) || manifest.content_scripts.length === 0) {
    throw new Error(`Target "${targetName}" must define at least one content_scripts entry.`);
  }

  for (let i = 0; i < manifest.content_scripts.length; i += 1) {
    const entry = manifest.content_scripts[i];
    if (!Array.isArray(entry.matches) || entry.matches.length === 0) {
      throw new Error(`Target "${targetName}" content_scripts[${i}] must specify matches.`);
    }
    if (!Array.isArray(entry.js) || entry.js.length === 0) {
      throw new Error(`Target "${targetName}" content_scripts[${i}] must specify js files.`);
    }
    for (const jsPath of entry.js) {
      assertFileExists(distDir, fileSet, jsPath, `content_scripts[${i}].js`);
    }
  }

  if (targetName === "firefox") {
    const gecko = manifest.browser_specific_settings?.gecko;
    if (!gecko?.id) {
      throw new Error('Firefox manifest must define browser_specific_settings.gecko.id.');
    }
    if (!gecko?.strict_min_version) {
      throw new Error('Firefox manifest must define browser_specific_settings.gecko.strict_min_version.');
    }
    if (!Array.isArray(gecko?.data_collection_permissions?.required)) {
      throw new Error(
        'Firefox manifest must define browser_specific_settings.gecko.data_collection_permissions.required.'
      );
    }
  }

  if (targetName === "chrome" || targetName === "chromium" || targetName === "edge" || targetName === "brave") {
    if (!manifest.background?.service_worker) {
      throw new Error(`Target "${targetName}" manifest must define background.service_worker.`);
    }
    if (manifest.browser_specific_settings?.gecko) {
      throw new Error(`Target "${targetName}" manifest must not include browser_specific_settings.gecko.`);
    }
    if (manifest.protocol_handlers) {
      throw new Error(`Target "${targetName}" manifest must not include protocol_handlers (unsupported in Chromium extensions).`);
    }
  }

  return { manifest, files };
}
