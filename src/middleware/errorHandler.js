const errorHandler = (err, req, res, next) => {
  if (err.code === '23505') {
    const field = err.detail?.match(/Key \((.+?)\)/)?.[1] || 'field';
    return res.status(409).json({ error: `${field} already exists`, code: 'DUPLICATE_ENTRY' });
  }

  if (err.code === '23503') {
    return res.status(400).json({ error: 'Referenced resource does not exist', code: 'INVALID_REFERENCE' });
  }

  if (err.code === '23514') {
    return res.status(400).json({ error: 'Invalid field value', code: 'CONSTRAINT_VIOLATION' });
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error(`[ERROR] ${req.method} ${req.path}:`, err);
  }

  const message = process.env.NODE_ENV === 'production'
    ? 'An unexpected error occurred'
    : err.message;

  res.status(err.status || 500).json({ error: message, code: err.code || 'INTERNAL_ERROR' });
};

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { errorHandler, asyncHandler };
