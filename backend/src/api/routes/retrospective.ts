import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import Database from 'better-sqlite3';
import { getDb } from '../../infrastructure/database/client.js';
import { RetrospectiveService } from '../../core/services/retrospectiveService.js';
import { PeriodType } from '../../core/types/retrospective.js';
import { config } from '../../config/index.js';

export async function retrospectiveRoutes(
  fastify: FastifyInstance,
  opts: { db?: Database.Database },
) {
  const db = opts.db ?? getDb();
  const service = new RetrospectiveService(db);

  // GET /api/retrospective/available
  fastify.get('/available', async (req: FastifyRequest, reply: FastifyReply) => {
    const userId = (req as any).userId;
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    const rows = db
      .prepare(
        `
      SELECT period_type, period_key, payload_json, generated_at, seen_at
      FROM retrospective_snapshots
      WHERE user_id = ?
      ORDER BY generated_at DESC
    `,
      )
      .all(userId) as any[];

    const now = Date.now();
    const items = rows.map((r) => {
      const payload = JSON.parse(r.payload_json);
      return {
        periodType: r.period_type,
        periodKey: r.period_key,
        periodLabel: payload.periodLabel,
        generatedAt: r.generated_at,
        seenAt: r.seen_at,
      };
    });

    // Seleção do Highlight para o banner da Home
    let highlight = null;
    const candidates = rows.map((r) => ({
      ...r,
      payload: JSON.parse(r.payload_json),
    }));

    // Prioridade em Dezembro (BRT): Anual não vista
    const brtMonth = parseInt(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        month: '2-digit',
      }).format(new Date()),
      10,
    );

    if (brtMonth === 12) {
      const unseenAnnual = candidates.find((c) => c.period_type === 'annual' && !c.seen_at);
      if (unseenAnnual) {
        highlight = {
          periodType: unseenAnnual.period_type,
          periodKey: unseenAnnual.period_key,
          periodLabel: unseenAnnual.payload.periodLabel,
          reason: 'unseen',
        };
      }
    }

    if (!highlight) {
      // Procura qualquer snapshot não visto
      const unseen = candidates.find((c) => !c.seen_at);
      if (unseen) {
        highlight = {
          periodType: unseen.period_type,
          periodKey: unseen.period_key,
          periodLabel: unseen.payload.periodLabel,
          reason: 'unseen',
        };
      } else {
        // Verifica janela recente de destaque (7 dias para mensal, 30 para anual)
        const recent = candidates.find((c) => {
          const diffDays = (now - c.generated_at) / (1000 * 3600 * 24);
          return c.period_type === 'monthly' ? diffDays <= 7 : diffDays <= 30;
        });

        if (recent) {
          highlight = {
            periodType: recent.period_type,
            periodKey: recent.period_key,
            periodLabel: recent.payload.periodLabel,
            reason: 'recent',
          };
        }
      }
    }

    return reply.send({ available: items, highlight });
  });

  // GET /api/retrospective/debug-mock
  fastify.get(
    '/debug-mock',
    async (req: FastifyRequest<{ Querystring: { type?: string } }>, reply: FastifyReply) => {
      // Trava estrita de ambiente de produção
      if (config.nodeEnv === 'production') {
        return reply.status(404).send({ error: 'Not Found' });
      }

      const periodType: PeriodType = req.query.type === 'monthly' ? 'monthly' : 'annual';

      try {
        const mockPayload = await service.buildDebugMockRetrospective(periodType);
        return reply.send(mockPayload);
      } catch (err: any) {
        return reply.status(500).send({ error: err.message });
      }
    },
  );

  // GET /api/retrospective/:periodType/:periodKey
  fastify.get(
    '/:periodType/:periodKey',
    async (
      req: FastifyRequest<{ Params: { periodType: string; periodKey: string } }>,
      reply: FastifyReply,
    ) => {
      const userId = (req as any).userId;
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

      const { periodType, periodKey } = req.params;

      const row = db
        .prepare(
          `
      SELECT payload_json, seen_at FROM retrospective_snapshots
      WHERE user_id = ? AND period_type = ? AND period_key = ?
    `,
        )
        .get(userId, periodType, periodKey) as
        | { payload_json: string; seen_at: number | null }
        | undefined;

      if (!row) {
        return reply.status(404).send({ error: 'Retrospective not found' });
      }

      return reply.send({
        payload: JSON.parse(row.payload_json),
        seenAt: row.seen_at,
      });
    },
  );

  // POST /api/retrospective/:periodType/:periodKey/seen
  fastify.post(
    '/:periodType/:periodKey/seen',
    async (
      req: FastifyRequest<{ Params: { periodType: string; periodKey: string } }>,
      reply: FastifyReply,
    ) => {
      const userId = (req as any).userId;
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

      const { periodType, periodKey } = req.params;
      const now = Date.now();

      const result = db
        .prepare(
          `
      UPDATE retrospective_snapshots
      SET seen_at = COALESCE(seen_at, ?)
      WHERE user_id = ? AND period_type = ? AND period_key = ?
    `,
        )
        .run(now, userId, periodType, periodKey);

      if (result.changes === 0) {
        return reply.status(404).send({ error: 'Retrospective not found' });
      }

      return reply.send({ ok: true, seenAt: now });
    },
  );
}
