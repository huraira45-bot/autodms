import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ESLint } from 'eslint';
const root = process.cwd();
const runs = [
  {
    config: 'eslint.config.cjs',
    patterns: [
      'Software/controllers/**/*.js',
      'Software/services/**/*.js',
      'Software/utils/**/*.js',
      'Software/middleware/**/*.js',
      'Software/routes/**/*.js',
      'Software/config/**/*.js',
      'Software/server.js',
      'tools/*.{cjs,mjs}',
    ],
  },
  {
    config: 'Software/frontend/eslint.config.js',
    patterns: ['Software/frontend/src/**/*.{js,jsx}'],
  },
];
const results = [];
for (const run of runs) {
  const eslint = new ESLint({ cwd: root, overrideConfigFile: path.join(root, run.config) });
  results.push(...(await eslint.lintFiles(run.patterns)));
}
const issues = {};
let fatal = 0;
for (const file of results) {
  const source = fs.readFileSync(file.filePath, 'utf8').split(/\r?\n/);
  for (const msg of file.messages.filter((m) => m.severity === 2)) {
    if (msg.fatal) fatal++;
    const relative = path.relative(root, file.filePath).split(path.sep).join('/');
    const key = crypto
      .createHash('sha256')
      .update(JSON.stringify([relative, msg.ruleId, msg.message, source[msg.line - 1]?.trim()]))
      .digest('hex');
    issues[key] = (issues[key] || 0) + 1;
    msg.fingerprint = key;
  }
}
const baselinePath = path.join(root, 'tools/lint-baseline.json');
if (process.argv.includes('--update-baseline')) {
  if (fatal) throw new Error('Cannot baseline parser errors.');
  if (process.env.CI) throw new Error('Baseline updates are forbidden in CI.');
  fs.writeFileSync(
    baselinePath,
    JSON.stringify(
      {
        version: 1,
        description:
          'Existing lint debt. New error fingerprints fail CI; reductions are encouraged. Baseline refresh requires review.',
        issues,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    `Recorded ${Object.values(issues).reduce((a, b) => a + b, 0)} existing lint errors for explicit follow-up.`,
  );
} else {
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')).issues;
  const fresh = [];
  for (const file of results)
    for (const msg of file.messages.filter((m) => m.severity === 2)) {
      if ((issues[msg.fingerprint] || 0) > (baseline[msg.fingerprint] || 0))
        fresh.push(
          `${path.relative(root, file.filePath)}:${msg.line} ${msg.ruleId || 'parse'} ${msg.message}`,
        );
    }
  if (fatal || fresh.length) {
    console.error(fresh.join('\n'));
    process.exitCode = 1;
  }
  console.log(
    `Lint: ${fresh.length} new errors; ${Object.values(issues).reduce((a, b) => a + b, 0)} existing debt errors. Warnings: ${results.reduce((n, r) => n + r.warningCount, 0)}.`,
  );
}
