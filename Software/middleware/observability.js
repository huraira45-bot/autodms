const { randomUUID } = require('crypto');
const { HttpError } = require('../utils/httpError');
const counts = { completedRequests: 0, serverErrors: 0, totalDurationMs: 0, statusClasses: {} };
function requestContext(req, res, next) {
  const proposed = req.get?.('X-Request-ID');
  req.requestId =
    typeof proposed === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(proposed) ? proposed : randomUUID();
  res.setHeader('X-Request-ID', req.requestId);
  const start = process.hrtime.bigint();
  res.once('finish', () => {
    counts.completedRequests++;
    counts.totalDurationMs += Number(process.hrtime.bigint() - start) / 1e6;
    const group = `${Math.floor(res.statusCode / 100)}xx`;
    counts.statusClasses[group] = (counts.statusClasses[group] || 0) + 1;
    if (res.statusCode >= 500) counts.serverErrors++;
  });
  next();
}
function health(_req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, service: 'autodms', uptimeSeconds: Math.floor(process.uptime()) });
}
function metrics(req, res) {
  if (Number(req.user?.groupId) !== 1)
    return res.status(403).json({ error: 'Administrator access required.' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ...counts,
    statusClasses: { ...counts.statusClasses },
    averageDurationMs: counts.completedRequests
      ? counts.totalDurationMs / counts.completedRequests
      : 0,
  });
}
function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const candidate = Number(error.status || error.statusCode);
  const status =
    Number.isInteger(candidate) && candidate >= 400 && candidate < 600 ? candidate : 500;
  const known = error instanceof HttpError && status < 500;
  const code = known ? error.code : status >= 500 ? 'INTERNAL_ERROR' : 'INVALID_REQUEST';
  console.error(
    JSON.stringify({
      event: 'request_error',
      requestId: req.requestId,
      method: req.method,
      status,
      code,
      errorType: error.name || 'Error',
    }),
  );
  res.status(status).json({
    error: known ? error.message : status >= 500 ? 'Internal server error' : 'Invalid request',
    code,
    requestId: req.requestId,
  });
}
module.exports = { requestContext, health, metrics, errorHandler };
