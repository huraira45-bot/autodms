function bootstrapLoginConfig(env, argv = []) {
  const groupId = Number(env.AUTODMS_BOOTSTRAP_GROUP_ID);
  if (!Number.isSafeInteger(groupId) || groupId <= 0)
    throw new Error('Set AUTODMS_BOOTSTRAP_GROUP_ID to an explicitly selected existing role.');
  const commit = argv.includes('--commit');
  if (groupId === 1 && !argv.includes('--allow-admin'))
    throw new Error('Bulk Administrator access requires explicit --allow-admin.');
  const password = env.AUTODMS_BOOTSTRAP_PASSWORD;
  if (
    commit &&
    (typeof password !== 'string' ||
      password.length < 16 ||
      Buffer.byteLength(password, 'utf8') > 72 ||
      /[\r\n\0]/.test(password))
  ) {
    throw new Error(
      'For --commit, set AUTODMS_BOOTSTRAP_PASSWORD to 16+ characters and at most 72 UTF-8 bytes.',
    );
  }
  return { groupId, commit, password: commit ? password : null };
}
module.exports = { bootstrapLoginConfig };
