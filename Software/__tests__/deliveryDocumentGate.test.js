jest.mock('../config/db', () => ({ sql: { Int: 'int' } }));
const { deliveryDocumentGate } = require('../services/deliveryDocumentGateService');
function executor(type, documents) {
  const query = jest.fn(async () => ({
    recordsets: [type ? [{ AllocationType: type }] : [], documents.map((DocType) => ({ DocType }))],
  }));
  const input = jest.fn().mockReturnThis();
  return { request: () => ({ input, query }), query, input };
}
test('Booked requires both CNIC and PBO and ignores deleted documents at the SQL boundary', async () => {
  const db = executor('Booked', ['CNIC']);
  const gate = await deliveryDocumentGate(db, 10, 20);
  expect(gate.missing).toEqual(['PBO', 'VehicleDeliveryAcceptance']);
  expect(gate.message).toContain('Required documents missing: PBO');
  expect(db.query.mock.calls[0][0]).toContain('DeletedAt IS NULL');
  expect(db.query.mock.calls[0][0]).toContain('WITH(HOLDLOCK)');
  expect(db.input).toHaveBeenCalledWith('booking', 'int', 10);
});
test('Open allocation requires CNIC without requiring a PBO', async () => {
  const db = executor('OpenAllocation', ['CNIC']);
  expect(await deliveryDocumentGate(db, 10, 20)).toMatchObject({
    required: ['CNIC', 'VehicleDeliveryAcceptance'],
    missing: ['VehicleDeliveryAcceptance'],
    message: expect.stringContaining('Vehicle Delivery Acceptance Certificate'),
  });
});
test('missing CNIC and PBO produce a specific upload instruction', async () => {
  expect(await deliveryDocumentGate(executor('Booked', []), 10, 20)).toMatchObject({
    missing: ['CNIC', 'PBO', 'VehicleDeliveryAcceptance'],
    message: expect.stringContaining('Upload them before issuing the gate pass'),
  });
});
test('an unverified vehicle or stock type cannot waive document requirements', async () => {
  await expect(deliveryDocumentGate(executor(null, []), 10, 20)).rejects.toMatchObject({
    statusCode: 409,
  });
});

test('both stock types require an uploaded acceptance certificate before a gate pass', async () => {
  for (const type of ['Booked', 'OpenAllocation']) {
    const gate = await deliveryDocumentGate(
      executor(type, ['CNIC', 'PBO', 'VehicleDeliveryAcceptance']),
      10,
      20,
    );
    expect(gate.missing).toEqual([]);
  }
});
test('acceptance certificate must have a real upload record, not just a document type', async () => {
  const db = executor('Booked', []);
  await deliveryDocumentGate(db, 10, 20);
  expect(db.query.mock.calls[0][0]).toContain('SizeBytes>0');
  expect(db.query.mock.calls[0][0]).toContain('NULLIF(LTRIM(RTRIM(FilePath))');
});
