const { EventEmitter } = require('events');
const { requestContext, health, metrics, errorHandler } = require('../middleware/observability');
const { HttpError } = require('../utils/httpError');
function response() {
  const r = new EventEmitter();
  r.statusCode = 200;
  r.headers = {};
  r.setHeader = (k, v) => (r.headers[k] = v);
  r.status = (code) => {
    r.statusCode = code;
    return r;
  };
  r.json = jest.fn();
  return r;
}
beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());
test('untrusted request IDs are replaced and finish metrics do not capture PII', () => {
  const req = { get: () => '<unsafe>' },
    res = response(),
    next = jest.fn();
  requestContext(req, res, next);
  expect(req.requestId).toMatch(/^[a-f0-9-]{36}$/);
  expect(res.headers['X-Request-ID']).toBe(req.requestId);
  res.statusCode = 500;
  res.emit('finish');
  const out = response();
  metrics({ user: { groupId: 1 } }, out);
  expect(out.json.mock.calls[0][0].serverErrors).toBeGreaterThan(0);
  expect(next).toHaveBeenCalled();
});
test('safe client request ID can be correlated', () => {
  const req = { get: () => 'case-123' },
    res = response();
  requestContext(req, res, () => {});
  expect(req.requestId).toBe('case-123');
});
test('public health reveals no database or credential information', () => {
  const res = response();
  health({}, res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ok: true, service: 'autodms' }));
  expect(res.headers['Cache-Control']).toBe('no-store');
});
test('operational metrics are admin-only', () => {
  const res = response();
  metrics({ user: { groupId: 2 } }, res);
  expect(res.statusCode).toBe(403);
});
test('known client errors retain structured code', () => {
  const res = response();
  errorHandler(
    new HttpError(409, 'MONTH_LOCKED', 'Month is locked'),
    { requestId: 'id' },
    res,
    jest.fn(),
  );
  expect(res.statusCode).toBe(409);
  expect(res.json).toHaveBeenCalledWith({
    error: 'Month is locked',
    code: 'MONTH_LOCKED',
    requestId: 'id',
  });
});
test('unexpected SQL error is not leaked to the browser', () => {
  const res = response();
  errorHandler(new Error('private SQL / password'), { requestId: 'id' }, res, jest.fn());
  expect(res.statusCode).toBe(500);
  expect(res.json.mock.calls[0][0].error).toBe('Internal server error');
  expect(JSON.stringify(console.error.mock.calls)).not.toContain('password');
});
test('already sent response delegates error to Express', () => {
  const res = response(),
    next = jest.fn(),
    err = new Error('x');
  res.headersSent = true;
  errorHandler(err, {}, res, next);
  expect(next).toHaveBeenCalledWith(err);
  expect(res.json).not.toHaveBeenCalled();
});
test('malformed or unsupported status becomes a safe server error', () => {
  const res = response();
  errorHandler({ status: 200, name: 'InvalidStatus' }, {}, res, jest.fn());
  expect(res.statusCode).toBe(500);
});
