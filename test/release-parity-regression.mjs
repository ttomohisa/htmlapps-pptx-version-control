import {execFileSync} from 'node:child_process';
function expandAboutSource() {
  const script = "$t=[IO.File]::ReadAllText((Join-Path $PWD 'src/index.template.html'));" +
    "$s=& ./scripts/expand-app-info.ps1 -Template $t;" +
    "[Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s)))";
  const bytes = execFileSync('pwsh', ['-NoProfile','-Command',script],
    {cwd: new URL('../', import.meta.url), encoding:'utf8', maxBuffer: 12 * 1024 * 1024});
  return Buffer.from(bytes, 'base64').toString('utf8');
}

function normalizeAboutBuild(value) {
  return value.replace(/ data-built="\d{4}-\d\d-\d\d \d\d:\d\d UTC" data-revision="(?:[a-f0-9]{40})?"/g, ' data-built="BUILD_TIME" data-revision=""')
    .replace(/(https:\/\/github\.com\/ttomohisa\/htmlapps-pptx-version-control)\/tree\/[0-9a-f]{40}(?=["<])/g, '$1')
    .replace(/(<span data-bk-en>Built<\/span><\/dt><dd>)\d{4}-\d\d-\d\d \d\d:\d\d UTC<\/dd>/g, '$1BUILD_TIME</dd>');
}

import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const normalize = html => normalizeAboutBuild(html)
  .replace(/^const (APP_CONFIG|BUILD_MANIFEST|assetBundle)=.*;$/gm, 'const $1=__INJECTED__;')
  .replace(/data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+/g, '__APP_ICON_DATA_URI__')
  .replace(/\r\n/g, '\n').trim();
const hash = html => crypto.createHash('sha256').update(normalize(html)).digest('hex');
const sample = fs.readFileSync(new URL('../examples/sample-presentation.pptx', import.meta.url)).toString('base64');
const source = expandAboutSource().replace('__SAMPLE_PPTX_BASE64__', sample);
const rootOnly = process.argv.includes('--root-only');
for (const path of rootOnly ? ['../pptx-version-control.html'] : ['../dist/index.html', '../pptx-version-control.html']) {
  assert.equal(hash(read(path)), hash(source), `${path} does not match the current source`);
}
if (!rootOnly) assert.equal(read('../pptx-version-control.html'), read('../dist/index.html'), 'Root release must be copied from the default build');
console.log(rootOnly ? 'ok: committed root release matches source before building' : 'ok: source, readable build, and root release parity');
