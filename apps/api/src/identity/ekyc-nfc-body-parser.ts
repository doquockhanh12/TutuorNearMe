import { json } from 'express';
import type { RequestHandler } from 'express';

/** Named Express jsonParser cannot be mounted before Nest's global JSON parsing. */
export function ekycNfcBodyParser(): RequestHandler {
  const parser = json({ limit: '12mb', strict: true });
  return (request, response, next) => parser(request, response, next);
}
