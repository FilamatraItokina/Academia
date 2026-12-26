import { Router, type Request, type RequestHandler } from 'express';
import type { z } from 'zod';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ValidationError } from '../../shared/errors.ts';
import { contextSchema, decideSchema, generateSchema, reopenSchema, validateSchema } from './deliberation.schema.ts';
import * as service from './deliberation.service.ts';

export const deliberationsRouter = Router();

function handle<S extends z.ZodType>(
  schema: S,
  run: (input: z.infer<S>, actor: service.Actor) => Promise<unknown>
): RequestHandler {
  return async (req: Request, res, next) => {
    try {
      const parsed = schema.safeParse(req.method === 'GET' ? req.query : req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Paramètres invalides.', parsed.error.flatten());
      }
      res.json(await run(parsed.data, { user: req.currentUser!, ip: req.ip }));
    } catch (error) {
      next(error);
    }
  };
}

const can = (action: string) => [requireAuth, requirePermission(`deliberation:${action}`)];

deliberationsRouter.get('/', ...can('read'), handle(contextSchema, service.getDeliberation));
deliberationsRouter.post('/generate', ...can('generate'), handle(generateSchema, service.generateProposals));
deliberationsRouter.patch('/decisions', ...can('decide'), handle(decideSchema, service.decide));
deliberationsRouter.post('/validate', ...can('validate'), handle(validateSchema, service.validate));
deliberationsRouter.post('/reopen', ...can('reopen'), handle(reopenSchema, service.reopen));

deliberationsRouter.get('/export.csv', ...can('read'), async (req, res, next) => {
  try {
    const parsed = contextSchema.safeParse(req.query);
    if (!parsed.success) throw new ValidationError('Paramètres invalides.');
    const csv = await service.exportCsv(parsed.data, { user: req.currentUser!, ip: req.ip });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="deliberation-classe-${parsed.data.classId}-periode-${parsed.data.termId}.csv"`
    );
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.send(csv);
  } catch (error) {
    next(error);
  }
});
