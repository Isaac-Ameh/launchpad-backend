/**
 * Validate req.body against a Zod schema.
 * Strips unknown fields by default.
 */
const validate = (schema, source = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    const errors = result.error.errors.map(e => ({
      field:   e.path.join('.'),
      message: e.message,
    }));
    return res.status(422).json({ error: 'Validation failed', errors });
  }
  req[source] = result.data; // replace with parsed/coerced data
  next();
};

module.exports = { validate };
