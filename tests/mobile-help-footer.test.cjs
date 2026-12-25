const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync('src/index.template.html', 'utf8');

test('header leaves room for the full app name; the version and source belong in the desktop footer', () => {
  const header = html.match(/<header\b[\s\S]*?<\/header>/)[0];
  const footer = html.match(/<footer\b[\s\S]*?<\/footer>/)?.[0] || '';
  assert.doesNotMatch(header, /versionBadge|v\d+\.\d+\.\d+/);
  assert.match(footer, /id="footerVersion"/);
  assert.match(footer, /(?:MIT License|<!--BK:LICENSE-->)/);
  assert.match(footer, /href="https:\/\/github\.com\/ttomohisa\/htmlapps-pptx-version-control"/);
  assert.ok(html.includes('@media (max-width: 760px) { main > .footer { display: none; } }'));
});

test('Help ends with one app information section containing offline license notices and build fields', () => {
  const help = html.match(/<dialog id="helpDialog"[^>]*>([\s\S]*?)<\/dialog>/)[1];
  const about = help.match(/<details data-bk-about class="build-details"[\s\S]*<\/details>\s*<\/div>\s*$/)?.[0] || '';
  for (const id of ['buildVersion', 'builtAt']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, id);
    assert.ok(about.includes('id="' + id + '"'), id);
  }
  assert.ok(about.includes('id="mitLicense"') && about.includes('id="libraryNotices"'));
  const built = fs.readFileSync('pptx-version-control.html', 'utf8');
  const {notices} = JSON.parse(built.match(/^const assetBundle=(.+);$/m)[1]);
  assert.equal(notices.app.replace(/\r\n/g, '\n'), fs.readFileSync('LICENSE', 'utf8').replace(/\r\n/g, '\n'));
  assert.ok(notices.renderer.includes('@aiden0z/pptx-renderer') && notices.renderer.includes('Apache License'));
  assert.ok(notices.renderer.includes('mtx-decompressor') && notices.renderer.includes('Mozilla Public License'));
  assert.ok(notices.renderer.includes('Copyright © Ecma International'));
});

test('canonical local badge', () => assert.ok(html.includes("localBadge:'Fully local processing'")));

test('the footer identifies the main license', () => {
  const dir = require('node:path').join(__dirname, '..');
  const read = f => require('node:fs').readFileSync(require('node:path').join(dir,f), 'utf8');
  assert.equal(JSON.parse(read('src/app-info.json')).license, 'MIT License');
  const footer = read('src/index.template.html').match(/<footer\b[\s\S]*?<\/footer>/)[0];
  assert.ok(footer.includes('<!--BK:LICENSE-->') || footer.includes('MIT License'));
  assert.ok(read('LICENSE').includes('MIT License'));
});
