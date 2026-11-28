const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const baselinePath = path.join(__dirname, 'dependency-baseline.json');
const update = process.argv.includes('--update-baseline');
if (update && process.env.CI) throw new Error('Dependency baseline writes are forbidden in CI.');
const baseline = fs.existsSync(baselinePath)
  ? JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
  : null;
const advisories = [];
for (const directory of ['.', 'Software', 'Software/frontend']) {
  const windows = process.platform === 'win32';
  const command = windows ? process.env.ComSpec || 'cmd.exe' : 'npm';
  const args = windows ? ['/d', '/s', '/c', 'npm audit --json'] : ['audit', '--json'];
  const result = spawnSync(command, args, {
    cwd: path.resolve(__dirname, '..', directory),
    encoding: 'utf8',
    shell: false,
    timeout: 120000,
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.error || ![0, 1].includes(result.status))
    throw new Error(`Audit failed for ${directory}: check registry connectivity.`);
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    throw new Error(`Invalid audit output for ${directory}`);
  }
  if (report.error || !report.metadata?.vulnerabilities)
    throw new Error(`Audit unavailable for ${directory}`);
  for (const item of Object.values(report.vulnerabilities || {})) {
    for (const via of item.via || [])
      if (typeof via === 'object') {
        advisories.push({
          project: directory,
          package: via.name || item.name,
          id: String(via.source),
          severity: via.severity,
          url: via.url,
        });
      }
  }
  console.log(`${directory}: ${JSON.stringify(report.metadata.vulnerabilities)}`);
}
const unique = [
  ...new Map(advisories.map((a) => [`${a.project}:${a.package}:${a.id}`, a])).values(),
].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
if (unique.some((a) => ['high', 'critical'].includes(a.severity)))
  throw new Error('High/critical dependency advisories must be resolved, never baselined.');
if (update)
  fs.writeFileSync(
    baselinePath,
    JSON.stringify(
      {
        version: 1,
        reviewedOn: '2026-11-28',
        reviewBy: '2026-12-28',
        owner: 'Repository maintainers',
        reason:
          'Existing moderate dependency chains require separately tested compatible upgrades. New advisories fail CI.',
        advisories: unique,
      },
      null,
      2,
    ) + '\n',
  );
else {
  if (!baseline) throw new Error('Reviewed dependency inventory missing.');
  if (new Date().toISOString().slice(0, 10) > baseline.reviewBy)
    throw new Error('Dependency advisory review has expired.');
  const allowed = new Set(
    baseline.advisories.map((a) => `${a.project}:${a.package}:${a.id}:${a.severity}`),
  );
  const fresh = unique.filter(
    (a) => !allowed.has(`${a.project}:${a.package}:${a.id}:${a.severity}`),
  );
  if (fresh.length)
    throw new Error(
      `New dependency advisories: ${fresh.map((a) => `${a.project}/${a.package}: ${a.url}`).join(', ')}`,
    );
}
console.log(
  `Dependency gate passed; ${unique.length} reviewed low/moderate advisory entries remain.`,
);
