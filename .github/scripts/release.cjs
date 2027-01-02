'use strict';
// Runs from the exact main checkout. Only the publish job receives contents:write.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync, readdirSync} = require('node:fs');
const {join} = require('node:path');
const {version} = require('../../app.config.json');
const tag = 'v' + version;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function parts(value) {
  assert.match(value, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, 'Expected MAJOR.MINOR.PATCH');
  return value.split('.').map(BigInt);
}

function isBump(previous, next) {
  const from = parts(previous), to = parts(next);
  const i = to.findIndex((v, index) => v !== from[index]);
  if (i < 0) return false;
  assert.ok(to[i] > from[i], 'Refusing to release a version downgrade');
  return true;
}

function checkTarget(context) {
  assert.equal(context.repo.owner, 'ttomohisa');
  assert.equal(context.repo.repo, 'htmlapps-pptx-version-control');
  assert.equal(context.eventName, 'push');
  assert.equal(context.ref, 'refs/heads/main');
  assert.ok(!context.payload.deleted, 'Refusing a deleted branch');
  assert.match(context.sha, /^[a-f0-9]{40}$/);
  parts(version);
}

async function prepare({github, context, wait = require('node:timers/promises').setTimeout}) {
  checkTarget(context);
  const ref = context.payload.before;
  assert.match(ref, /^(?!0{40})[a-f0-9]{40}$/, 'Missing previous main SHA');
  const {data} = await github.rest.repos.getContent({...context.repo, ref, path:'app.config.json'});
  const previous = JSON.parse(Buffer.from(data.content,'base64').toString('utf8')).version;
  if(!isBump(previous, version))return '';
  // GitHub commit/PR association can be delayed after the push.
  // A direct push never creates a release.
  for (let attempt = 1; attempt <= 4; attempt++) {
    const prs = await github.paginate(github.rest.repos.listPullRequestsAssociatedWithCommit,
      {...context.repo, commit_sha: context.sha, per_page:100});
    if (prs.some(pr => pr.merged_at && pr.base.ref === 'main' && pr.merge_commit_sha === context.sha)) return tag;
    if (attempt < 4) await wait(4000);
  }
  return '';
}

// Only data crosses the job boundary. Bind the exact three downloads to the
// checksum file and independently bind that file to the read-only job output.
function verifiedFiles(dir, digest) {
  const names = ['.html','.self-extract.html','.zip'].map(s => 'htmlapps-pptx-version-control-' + tag + s);
  const files = new Map();
  for (const entry of readdirSync(dir,{withFileTypes:true})) {
    assert.ok(entry.isFile() && (names.includes(entry.name) || entry.name === 'SHA256SUMS.txt' || entry.name === 'release-notes.md'),
      'Unexpected release entry: ' + entry.name);
    const bytes = readFileSync(join(dir,entry.name));
    assert.ok(bytes.length, 'Empty release file');
    files.set(entry.name,bytes);
  }
  assert.equal(files.size,names.length + 2,'Missing release files');
  files.delete('release-notes.md');
  const sums = files.get('SHA256SUMS.txt');
  assert.equal(hash(sums),digest,'Unexpected checksum file');
  assert.equal(sums.toString(),names.map(name => hash(files.get(name)) + '  ' + name + '\n').join(''));
  return files;
}

function releaseNotes(dir, sha) {
  const notes=readFileSync(join(dir,'release-notes.md'),'utf8').replaceAll('\r\n','\n').trim();
  assert.ok(notes.includes('Version **'+version+'**; merged commit `'+sha+'`.'),
      'Missing exact release version and revision');
  return notes;
}

async function publication({github, context, dir = 'release-files', digest, readOnly = false, allowExistingTag = false, requiredReleaseId = null}) {
  checkTarget(context);
  const files = verifiedFiles(dir,digest);
  const {repo, sha} = context;
  const {git, repos} = github.rest;
  const name = 'PPTX Version Control ' + tag;
  const body = releaseNotes(dir, sha);

  async function checkMain() {
    const {data} = await git.getRef({...repo,ref:'heads/main'});
    assert.equal(data.object.sha,sha,'main advanced during the build');
  }
  async function checkTag(optional = false) {
    let result;
    try { result = await git.getRef({...repo,ref:'tags/' + tag}); }
    catch (error) {
      if (optional && error.status === 404) return false;
      throw error;
    }
    assert.equal(result.data.ref,'refs/tags/' + tag);
    let object = result.data.object;
    const seen = new Set();
    while (object.type === 'tag') {
      assert.match(object.sha, /^[0-9a-f]{40}$/);
      assert.ok(seen.size < 8 && !seen.has(object.sha), 'Unresolvable annotated tag chain');
      seen.add(object.sha);
      object = (await git.getTag({...repo,tag_sha:object.sha})).data.object;
    }
    assert.equal(object.type,'commit');
    assert.equal(object.sha,sha,'Refusing to move an existing tag');
    return true;
  }

  let item;
  if (requiredReleaseId !== null) {
    // The Pages job has only read access. A successful publish job supplies
    // the actual public Release ID; require that exact stable release.
    assert.ok(readOnly, 'Release-ID verification must not write');
    assert.match(String(requiredReleaseId), /^[1-9][0-9]*$/, 'Missing published Release ID');
    const id = Number(requiredReleaseId);
    assert.ok(Number.isSafeInteger(id), 'Invalid published Release ID');
    item = (await repos.getRelease({...repo,release_id:id})).data;
    assert.equal(item.id,id,'Unexpected published Release ID');
    assert.equal(item.draft,false,'Expected the verified published Release');
  } else {
    // The by-tag endpoint omits drafts. The write-capable publication job
    // must see and verify any original draft before making changes.
    const releases = await github.paginate(repos.listReleases,{...repo,per_page:100});
    const matches = releases.filter(r => r.tag_name === tag);
    assert.ok(matches.length <= 1,'Ambiguous release identity');
    item = matches[0];
  }
  function remaining(current, expectedId) {
    assert.equal(current.id,expectedId);
    assert.equal(current.tag_name,tag);
    assert.equal(current.name,name);
    assert.equal(current.body.replaceAll('\r\n','\n').trim(),body,'Unexpected release notes or commit');
    assert.equal(current.target_commitish,sha,'Unexpected release target commit');
    assert.equal(current.prerelease,false);
    assert.equal(typeof current.draft,'boolean');
    const missing = new Map(files);
    for (const asset of current.assets) {
      const bytes = missing.get(asset.name);
      assert.ok(bytes,'Unexpected or duplicate asset: ' + asset.name);
      assert.equal(asset.state,'uploaded');
      assert.equal(asset.size,bytes.length);
      assert.equal(asset.digest,'sha256:' + hash(bytes),'Digest mismatch: ' + asset.name);
      missing.delete(asset.name);
    }
    if (!current.draft) assert.equal(missing.size,0,'Published release is incomplete; refusing changes');
    return missing;
  }
  // Prepare checks visible releases before artifact retention; publish has
  // draft visibility and verifies conflicts before publishing. Pages later
  // checks the exact published Release by ID with read-only credentials.
  const tagExists = await checkTag(true);
  if (!tagExists && item) assert.equal(item.draft,true,'Published release lost its original tag');
  if (item) remaining(item,item.id);
  if (readOnly && ((tagExists && !item) || item?.draft)) assert.ok(allowExistingTag,
    "Tag exists but the original publication artifact was not retained; refusing to deploy new bytes");
  await checkMain();
  if (readOnly) return item?.id;

  // Creating a ref explicitly previously failed on this repository. Let the
  // Releases API create it at the exact target when the verified draft goes live.
  // An interrupted draft may not have a ref yet; never accept one pointing elsewhere.
  if (!item) {
    await checkMain();
    item = (await repos.createRelease({...repo,tag_name:tag,target_commitish:sha,
      name,body,draft:true,prerelease:false,make_latest:'false'})).data;
  }
  const params = {...repo,release_id:item.id};
  const missing = remaining(item,params.release_id);
  if (item.draft) {
    await checkMain();
    for (const [name,data] of missing) {
      await checkMain();
      await repos.uploadReleaseAsset({...params,name,data,headers:{'content-type':'application/octet-stream'}});
    }
    item = (await repos.getRelease(params)).data;
    assert.equal(remaining(item,params.release_id).size,0,'Missing upload');
    assert.equal(item.draft,true,'Draft changed during upload');
    await checkTag(!tagExists);
    await checkMain();
    await repos.updateRelease({...params,tag_name:tag,target_commitish:sha,draft:false,make_latest:'true'});
  }
  await checkTag();
  const published = (await repos.getRelease(params)).data;
  assert.equal(published.draft,false);
  remaining(published,params.release_id);
  return published.id;
}

async function preflight(options) { return publication({...options, readOnly:true}); }
async function verifyPublished({releaseId,...options}) {
  assert.match(String(releaseId), /^[1-9][0-9]*$/, 'Missing published Release ID');
  return publication({...options, readOnly:true, requiredReleaseId:releaseId});
}
async function publish(options) { return publication(options); }

async function retainedArtifact({github, context, name, runAttempt = 1}) {
  checkTarget(context);
  const items = await github.paginate(github.rest.actions.listWorkflowRunArtifacts,
    {...context.repo, run_id: context.runId, per_page:100});
  const matches = items.filter(item => item.name.startsWith(name + '-') && /^\d+$/.test(item.name.slice(name.length + 1)));
  assert.ok(matches.length <= 1, 'Ambiguous publication artifact');
  if (!matches.length) {
    // Expired artifacts may disappear completely from the listing. A previous
    // successful upload proves this run had immutable bytes; do not regenerate.
    assert.ok(Number.isSafeInteger(runAttempt) && runAttempt >= 1, 'Invalid workflow attempt');
    for (let attempt = 1; attempt < runAttempt; attempt++) {
      const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRunAttempt,
        {...context.repo,run_id:context.runId,attempt_number:attempt,per_page:100});
      const uploaded = jobs.some(job => job.name === 'prepare' &&
        job.steps?.some(step => step.name === 'Retain a single immutable publication artifact' && step.conclusion === 'success'));
      assert.ok(!uploaded, 'Original publication artifact no longer available; increment the version rather than rebuilding the same release.');
    }
    return '';
  }
  assert.equal(matches[0].expired,false,'Original publication artifact expired; increment the version rather than rebuilding the same release.');
  assert.ok(Number.isSafeInteger(matches[0].id) && matches[0].id > 0, 'Invalid publication artifact ID');
  return String(matches[0].id);
}

module.exports = {prepare, publish, preflight, verifyPublished, retainedArtifact, isBump};
