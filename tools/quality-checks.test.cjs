const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodms-quality-'));
  t.after(() => {
    const target = path.resolve(dir);
    assert.ok(target.startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(target).startsWith('autodms-quality-'));
    fs.rmSync(target, { recursive: true, force: true });
  });
  return dir;
}
function run(file, cwd, args = []) {
  return spawnSync(process.execPath, [file, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, CI: '' },
  });
}
function migrations(t) {
  const dir = fixture(t);
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.mkdirSync(path.join(dir, 'Software/migrations'), { recursive: true });
  const script = path.join(dir, 'tools/check-migrations.cjs');
  fs.copyFileSync(path.join(__dirname, 'check-migrations.cjs'), script);
  fs.writeFileSync(path.join(dir, 'Software/migrations/001_start.sql'), 'SELECT 1;\n');
  assert.equal(run(script, dir, ['--update-catalog']).status, 0);
  return { dir, script };
}
test('migration checks accept line ending changes but reject changed SQL', (t) => {
  const { dir, script } = migrations(t);
  const file = path.join(dir, 'Software/migrations/001_start.sql');
  fs.writeFileSync(file, 'SELECT 1;\r\n');
  assert.equal(run(script, dir).status, 0);
  fs.writeFileSync(file, 'SELECT 2;\n');
  assert.notEqual(run(script, dir).status, 0);
});
test('migration checks reject deletion and unregistered additions', (t) => {
  const { dir, script } = migrations(t);
  fs.writeFileSync(path.join(dir, 'Software/migrations/002_next.sql'), 'SELECT 2;');
  assert.notEqual(run(script, dir).status, 0);
  assert.equal(run(script, dir, ['--update-catalog']).status, 0);
  fs.unlinkSync(path.join(dir, 'Software/migrations/001_start.sql'));
  assert.notEqual(run(script, dir).status, 0);
});
test('migration catalog cannot accept duplicate new IDs', (t) => {
  const { dir, script } = migrations(t);
  for (const name of ['002_one.sql', '002_two.sql'])
    fs.writeFileSync(path.join(dir, 'Software/migrations', name), 'SELECT 2;');
  assert.notEqual(run(script, dir, ['--update-catalog']).status, 0);
});
test('source security blocks credential defaults and environment files without printing values', (t) => {
  const dir = fixture(t);
  execFileSync('git', ['init', '--quiet'], { cwd: dir });
  const script = path.join(__dirname, 'check-security.cjs');
  fs.mkdirSync(path.join(dir, 'Software/scripts'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'Software/scripts/provision.js'),
    "const PASSWORD = 'temporary-insecure-value';",
  );
  let result = run(script, dir);
  assert.notEqual(result.status, 0);
  assert.ok(!result.stderr.includes('temporary-insecure-value'));
  fs.unlinkSync(path.join(dir, 'Software/scripts/provision.js'));
  fs.writeFileSync(path.join(dir, '.env.example'), 'JWT_SECRET=placeholder');
  assert.equal(run(script, dir).status, 0);
  fs.writeFileSync(path.join(dir, '.env'), 'JWT_SECRET=private');
  assert.notEqual(run(script, dir).status, 0);
});
