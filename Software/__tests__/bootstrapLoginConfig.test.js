const { bootstrapLoginConfig } = require('../utils/bootstrapLoginConfig');
test('preview never requires or returns a password', () =>
  expect(bootstrapLoginConfig({ AUTODMS_BOOTSTRAP_GROUP_ID: '2' })).toEqual({
    groupId: 2,
    commit: false,
    password: null,
  }));
test.each([undefined, '', 0, 'invalid'])('role selection is explicit: %p', (id) =>
  expect(() => bootstrapLoginConfig({ AUTODMS_BOOTSTRAP_GROUP_ID: id })).toThrow('GROUP_ID'),
);
test('bulk Administrator provisioning requires deliberate opt-in', () =>
  expect(() => bootstrapLoginConfig({ AUTODMS_BOOTSTRAP_GROUP_ID: '1' })).toThrow('--allow-admin'));
test('commit without a private password fails', () =>
  expect(() => bootstrapLoginConfig({ AUTODMS_BOOTSTRAP_GROUP_ID: '2' }, ['--commit'])).toThrow(
    'PASSWORD',
  ));
test.each(['short', 'x'.repeat(73), 'x'.repeat(16) + '\n'])(
  'invalid passwords fail before DB access',
  (password) =>
    expect(() =>
      bootstrapLoginConfig(
        { AUTODMS_BOOTSTRAP_GROUP_ID: '2', AUTODMS_BOOTSTRAP_PASSWORD: password },
        ['--commit'],
      ),
    ).toThrow('PASSWORD'),
);
test('explicit valid provisioning is allowed', () => {
  const password = 'test-only-long-credential';
  expect(
    bootstrapLoginConfig(
      { AUTODMS_BOOTSTRAP_GROUP_ID: '2', AUTODMS_BOOTSTRAP_PASSWORD: password },
      ['--commit'],
    ),
  ).toMatchObject({ commit: true, groupId: 2, password });
});
