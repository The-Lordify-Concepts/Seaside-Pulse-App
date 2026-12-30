import type { Request, Response, NextFunction } from 'express';
import { STORE_MODE, refreshDb, settled, trackWrites } from '../db.js';

/** The browser repeats a request answered with this (see src/lib/api.ts): nothing of it was saved. */
export const NOT_SAVED = { error: 'That was not saved because the system was busy. Please try again.', retry: true };

/** Works on the newest data, and answers only once this request's changes are safely stored. */
export function savedAnswers(_req: Request, res: Response, next: NextFunction): void {
  if (STORE_MODE === 'file') { next(); return; } // file writes are immediate
  const json = res.json.bind(res);
  res.json = ((body: unknown) => {
    void settled().then((ok) => {
      if (ok) json(body);
      else { res.status(503); json(NOT_SAVED); }
    });
    return res;
  }) as Response['json'];
  refreshDb().then(
    () => trackWrites(() => next()),
    (e) => {
      console.error('The database could not be reached:', (e as Error).message);
      res.status(503);
      json(NOT_SAVED);
    }
  );
}
