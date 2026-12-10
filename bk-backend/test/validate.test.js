import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';

test('returns a 400 validation error for invalid request bodies', () => {
  let receivedError;
  const middleware = validate(z.object({ id: z.string().regex(/^BK-/) }));

  middleware({ body: { id: 'invalid' } }, {}, (error) => {
    receivedError = error;
  });

  assert.equal(receivedError.status, 400);
  assert.match(receivedError.message, /id: Invalid/);
});
