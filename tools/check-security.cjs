const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  { encoding: 'utf8' },
)
  .split('\0')
  .filter(Boolean);
const errors = [];
for (const file of files) {
  if (/(^|\/)\.env($|\.)/.test(file) && !/\.env\.example$/.test(file))
    errors.push(`${file}: populated environment file must not be tracked`);
  if (
    !/\.(?:js|cjs|mjs|jsx|json|pem|key)$/.test(file) ||
    /(?:package-lock\.json|lint-baseline\.json)$/.test(file)
  )
    continue;
  if (!fs.existsSync(file)) continue;
  const source = fs.readFileSync(file, 'utf8');
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(source))
    errors.push(`${file}: private key material`);
  // Deliberately narrow rule for executable provisioning defaults; tests and placeholders are separate.
  if (
    /^Software\/(?:scripts|config)\//.test(file) &&
    /(?:const|let|var)\s+(?:DEFAULT_)?PASSWORD\s*=\s*['"][^'"]+['"]/i.test(source)
  )
    errors.push(`${file}: hardcoded password assignment`);
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else
  console.log(
    `Source security rules passed (${files.length} files inspected; values never printed).`,
  );
