export function validate(schema, source = 'body') {
  return (req, res, next) => {
    try {
      const parsed = schema.parse(req[source]);
      req[source] = parsed;
      next();
    } catch (error) {
      const message = error.issues
        ? error.issues.map((issue) => `${issue.path.join('.') || source}: ${issue.message}`).join(', ')
        : error.message;
      const validationError = new Error(message || 'Invalid request data.');
      validationError.status = 400;
      next(validationError);
    }
  };
}
