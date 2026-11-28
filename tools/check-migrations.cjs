const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const directory = path.join(__dirname, '../Software/migrations');
const catalogPath = path.join(__dirname, 'migration-catalog.json');
const update = process.argv.includes('--update-catalog');
if (update && process.env.CI) throw new Error('Catalog writes are forbidden in CI.');
const files = fs
  .readdirSync(directory)
  .filter((f) => /^\d+_.+\.sql$/i.test(f))
  .sort();
const current = Object.fromEntries(
  files.map((f) => [
    f,
    crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(directory, f), 'utf8').replace(/\r\n/g, '\n'))
      .digest('hex'),
  ]),
);
const previous = fs.existsSync(catalogPath)
  ? JSON.parse(fs.readFileSync(catalogPath, 'utf8'))
  : null;
if (!previous && !update) throw new Error('Migration catalog missing.');
for (const [file, hash] of Object.entries(previous?.files || {})) {
  if (current[file] !== hash) throw new Error(`Applied migration changed or disappeared: ${file}`);
}
const seen = new Map();
for (const file of files) {
  const id = Number(file.split('_')[0]);
  if (seen.has(id) && !(previous?.files[file] && previous.files[seen.get(id)])) {
    // The initial catalog records the existing 012 collision; all later collisions fail.
    if (previous || id !== 12) throw new Error(`Duplicate migration number: ${id}`);
  }
  seen.set(id, file);
}
const added = files.filter((f) => !previous?.files[f]);
if (previous)
  for (const file of added) {
    if (
      Number(file.split('_')[0]) <=
      Math.max(...Object.keys(previous.files).map((f) => Number(f.split('_')[0])))
    )
      throw new Error(`New migration must advance the catalog: ${file}`);
  }
if (added.length && !update)
  throw new Error(`Register reviewed new migrations: ${added.join(', ')}`);
if (update)
  fs.writeFileSync(catalogPath, JSON.stringify({ version: 1, files: current }, null, 2) + '\n');
console.log(`Migration integrity: ${files.length} files verified; no SQL executed.`);
