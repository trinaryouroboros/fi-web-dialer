import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { buildAll, buildTarget, DEFAULT_REPO_ROOT } from "../scripts/build.mjs";
import { discoverTargets, validateBuiltTarget } from "../scripts/lib/targets.mjs";
import { packageTargets } from "../scripts/package.mjs";

function parseZipEntries(zipBuffer) {
  // Locate End of Central Directory signature (0x06054b50)
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= 0; i -= 1) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.notEqual(eocdOffset, -1, "ZIP archive must contain End of Central Directory record");

  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map();

  let cursor = centralDirOffset;
  for (let i = 0; i < entryCount; i += 1) {
    assert.equal(zipBuffer.readUInt32LE(cursor), 0x02014b50);
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localOffset = zipBuffer.readUInt32LE(cursor + 42);
    const name = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;

    assert.equal(zipBuffer.readUInt32LE(localOffset), 0x04034b50);
    const localNameLen = zipBuffer.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const rawPayload = zipBuffer.subarray(dataStart, dataStart + compressedSize);
    const content = method === 8 ? zlib.inflateRawSync(rawPayload) : rawPayload;
    entries.set(name, content);
  }

  return entries;
}

test("discoverTargets detects firefox and buildTarget produces valid dist/firefox bundle", () => {
  const targets = discoverTargets(DEFAULT_REPO_ROOT);
  assert.ok(targets.includes("firefox"));

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fi-dialer-ff-build-"));
  try {
    fs.cpSync(path.join(DEFAULT_REPO_ROOT, "src"), path.join(tmpRoot, "src"), { recursive: true });
    const built = buildTarget("firefox", tmpRoot);
    assert.equal(built.manifest.manifest_version, 3);
    assert.equal(built.manifest.name, "Fi Web Dialer");
    assert.ok(built.files.includes("manifest.json"));
    assert.ok(built.files.includes("dial.html"));
    assert.ok(built.files.includes("popup.html"));
    assert.ok(built.files.includes("content-main.js"));
    assert.ok(built.files.includes("shared/webext.js"));
    assert.ok(built.files.includes("shared/phone.js"));
    assert.ok(built.files.includes("shared/interceptor.js"));
    assert.ok(built.files.includes("shared/main-hook.js"));
    assert.ok(built.files.includes("shared/dial-page.js"));
    assert.ok(built.files.includes("shared/tab-routing.js"));
    assert.ok(built.files.includes("shared/dialer-dom.js"));
    assert.ok(built.files.includes("icons/icon-48.png"));
    assert.ok(built.files.includes("icons/icon-96.png"));

    for (const htmlFile of ["popup.html", "dial.html"]) {
      const html = fs.readFileSync(path.join(built.distDir, htmlFile), "utf8");
      assert.doesNotMatch(
        html,
        /<script(?![^>]*\bsrc=)[^>]*>/i,
        `${htmlFile} must not use inline scripts`
      );
      for (const match of html.matchAll(/<(?:script[^>]*src|link[^>]*href)="([^"]+)"/gi)) {
        const refPath = match[1].replace(/^\//, "");
        assert.ok(built.files.includes(refPath), `${htmlFile} references missing asset "${refPath}"`);
      }
    }

    const popupHtml = fs.readFileSync(path.join(built.distDir, "popup.html"), "utf8");
    assert.match(popupHtml, /Quick Setup/);
    assert.match(popupHtml, /Troubleshooting/);
    assert.match(popupHtml, /Use Fi Web Dialer/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("multi-browser repo layout supports adding a second browser target (chrome) without duplicating shared code", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fi-dialer-multibrowser-"));
  try {
    fs.cpSync(path.join(DEFAULT_REPO_ROOT, "src"), path.join(tmpRoot, "src"), { recursive: true });

    const chromeDir = path.join(tmpRoot, "src", "targets", "chrome");
    fs.mkdirSync(chromeDir, { recursive: true });
    fs.writeFileSync(
      path.join(chromeDir, "manifest.json"),
      JSON.stringify(
        {
          manifest_version: 3,
          name: "Fi Web Dialer",
          version: "0.1.0",
          description: "Chrome target test",
          icons: { "48": "icons/icon-48.png", "128": "icons/icon-128.png" },
          permissions: ["tabs", "scripting"],
          host_permissions: ["<all_urls>"],
          background: { service_worker: "background.js" },
          content_scripts: [
            {
              matches: ["<all_urls>"],
              js: ["shared/webext.js", "shared/phone.js", "shared/interceptor.js", "content-interceptor.js"],
              run_at: "document_start"
            },
            {
              matches: ["*://messages.google.com/*"],
              js: ["shared/webext.js", "shared/dialer-dom.js", "content-dialer.js"],
              run_at: "document_idle"
            }
          ]
        },
        null,
        2
      )
    );
    fs.writeFileSync(
      path.join(chromeDir, "background.js"),
      'importScripts("shared/webext.js", "shared/tab-routing.js");\n'
    );
    fs.writeFileSync(path.join(chromeDir, "content-interceptor.js"), "// wrapper\n");
    fs.writeFileSync(path.join(chromeDir, "content-dialer.js"), "// wrapper\n");

    const targets = discoverTargets(tmpRoot);
    assert.deepEqual(targets, ["chrome", "firefox"]);

    const results = buildAll([], tmpRoot);
    assert.equal(results.length, 2);
    for (const res of results) {
      assert.ok(res.files.includes("shared/tab-routing.js"));
      assert.ok(res.files.includes("shared/dialer-dom.js"));
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("validateBuiltTarget rejects broken manifest references", () => {
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), "fi-dialer-bad-"));
  try {
    fs.writeFileSync(
      path.join(tmpDist, "manifest.json"),
      JSON.stringify({
        manifest_version: 3,
        name: "Broken",
        version: "0.1.0",
        description: "Missing files",
        background: { scripts: ["does-not-exist.js"] },
        content_scripts: [{ matches: ["<all_urls>"], js: ["missing.js"] }]
      })
    );
    assert.throws(() => validateBuiltTarget("firefox", tmpDist), /Missing file/);
  } finally {
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});

test("packageTargets creates a valid zip archive for firefox", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fi-dialer-pkg-"));
  try {
    fs.cpSync(path.join(DEFAULT_REPO_ROOT, "src"), path.join(tmpRoot, "src"), { recursive: true });
    const [pkg] = packageTargets(["firefox"], tmpRoot);
    assert.ok(fs.existsSync(pkg.outPath));

    const zipBuf = fs.readFileSync(pkg.outPath);
    const entries = parseZipEntries(zipBuf);
    assert.ok(entries.has("manifest.json"));
    assert.ok(entries.has("background.js"));
    assert.ok(entries.has("shared/phone.js"));
    assert.ok(entries.has("icons/icon-48.png"));

    const parsedManifest = JSON.parse(entries.get("manifest.json").toString("utf8"));
    assert.equal(parsedManifest.name, "Fi Web Dialer");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
