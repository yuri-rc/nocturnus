import { FastifyInstance } from "fastify";
import { config } from "../../config/index.js";
import {
  getArtistRadio,
  generateArtistRadio,
  saveArtistRadioAsPlaylist,
  getBlockedArtists,
  blockArtistForUser,
  unblockArtistForUser,
  getAutoplayTracks,
} from "../../core/services/radioService.js";
import {
  getDiscoverWeekly,
  generateWeeklyDiscoveryForUser,
  saveDiscoverWeeklyAsPlaylist,
} from "../../core/services/weeklyDiscoveryService.js";

export async function radioRoutes(app: FastifyInstance) {
  const uid = (req: any): string => req.userId;

  // GET /api/radio/autoplay
  app.get("/autoplay", async (req, rep) => {
    const {
      seedTrackId,
      exclude,
      limit = "10",
    } = (req.query as {
      seedTrackId?: string;
      exclude?: string;
      limit?: string;
    }) || {};

    if (!seedTrackId?.trim()) {
      return rep.code(400).send({ error: "seedTrackId is required" });
    }

    const excludeIds = exclude
      ? exclude
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean)
          .slice(0, 50)
      : [];
    const parsedLimit = Math.max(
      1,
      Math.min(20, parseInt(String(limit || "10"), 10) || 10),
    );

    const tracks = await getAutoplayTracks(
      uid(req),
      [seedTrackId.trim()],
      excludeIds,
      parsedLimit,
    );
    return rep.send({ tracks });
  });

  // POST /api/radio/autoplay
  app.post("/autoplay", async (req, rep) => {
    const body =
      (req.body as {
        seedTrackIds?: unknown;
        seedTrackId?: unknown;
        excludeIds?: unknown;
        limit?: unknown;
      }) || {};

    const rawSeeds: string[] = [];
    if (Array.isArray(body.seedTrackIds)) {
      for (const item of body.seedTrackIds) {
        const s = String(item || "").trim();
        if (s) rawSeeds.push(s);
      }
    }
    if (typeof body.seedTrackId === "string" && body.seedTrackId.trim()) {
      rawSeeds.push(body.seedTrackId.trim());
    }

    const seedTrackIds = Array.from(new Set(rawSeeds)).slice(0, 100);
    if (seedTrackIds.length === 0) {
      return rep.code(400).send({ error: "seedTrackIds is required" });
    }

    const rawExclude = Array.isArray(body.excludeIds) ? body.excludeIds : [];
    const excludeIds = Array.from(
      new Set(
        rawExclude
          .map((item) => String(item || "").trim())
          .filter(Boolean),
      ),
    ).slice(0, 5000);

    const parsedLimit = Math.max(
      1,
      Math.min(20, Math.floor(Number(body.limit) || 10)),
    );

    const tracks = await getAutoplayTracks(
      uid(req),
      seedTrackIds,
      excludeIds,
      parsedLimit,
    );
    return rep.send({ tracks });
  });

  // GET /api/radio/artist/:artistId
  app.get("/artist/:artistId", async (req, rep) => {
    const { artistId } = req.params as { artistId: string };
    return rep.send(getArtistRadio(uid(req), artistId));
  });

  // POST /api/radio/artist/:artistId/generate
  app.post("/artist/:artistId/generate", async (req, rep) => {
    const { artistId } = req.params as { artistId: string };
    try {
      const result = await generateArtistRadio(uid(req), artistId);
      return rep.code(202).send(result);
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return rep.code(status).send({ error: err?.message || "Failed to generate radio" });
    }
  });

  // POST /api/radio/artist/:artistId/save-playlist
  app.post("/artist/:artistId/save-playlist", async (req, rep) => {
    const { artistId } = req.params as { artistId: string };
    const body = (req.body as { name?: string } | undefined) || {};
    try {
      const playlist = saveArtistRadioAsPlaylist(uid(req), artistId, body.name);
      return rep.code(201).send({ playlist });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return rep.code(status).send({ error: err?.message || "Failed to save playlist" });
    }
  });

  // GET /api/radio/blocked-artists
  app.get("/blocked-artists", async (req, rep) => {
    const blockedArtists = getBlockedArtists(uid(req)).map((r) => ({
      artistNameNorm: r.artist_name_norm,
      artistName: r.artist_name,
      mbid: r.mbid,
      deezerId: r.deezer_id,
      createdAt: r.created_at,
    }));
    return rep.send({ blockedArtists });
  });

  // POST /api/radio/blocked-artists
  app.post("/blocked-artists", async (req, rep) => {
    const body = (req.body as {
      artistName?: string;
      mbid?: string;
      deezerId?: number;
    } | undefined) || {};

    if (!body.artistName?.trim()) {
      return rep.code(400).send({ error: "artistName is required" });
    }

    try {
      const { blocked, removedRadioTracks } = blockArtistForUser(uid(req), {
        artistName: body.artistName,
        mbid: body.mbid,
        deezerId: body.deezerId,
      });
      return rep.code(201).send({
        blockedArtist: {
          artistNameNorm: blocked.artist_name_norm,
          artistName: blocked.artist_name,
          mbid: blocked.mbid,
          deezerId: blocked.deezer_id,
          createdAt: blocked.created_at,
        },
        removedRadioTracks,
      });
    } catch (err: any) {
      return rep.code(400).send({ error: err?.message || "Invalid request" });
    }
  });

  // DELETE /api/radio/blocked-artists/:artistNameNorm
  app.delete("/blocked-artists/:artistNameNorm", async (req, rep) => {
    const { artistNameNorm } = req.params as { artistNameNorm: string };
    const removed = unblockArtistForUser(uid(req), decodeURIComponent(artistNameNorm));
    if (!removed) {
      return rep.code(404).send({ error: "Blocked artist not found" });
    }
    return rep.code(204).send();
  });

  // GET /api/radio/discover-weekly
  app.get("/discover-weekly", async (req, rep) => {
    return rep.send(getDiscoverWeekly(uid(req)));
  });

  // POST /api/radio/discover-weekly/save-playlist
  app.post("/discover-weekly/save-playlist", async (req, rep) => {
    const body = (req.body as { name?: string } | undefined) || {};
    try {
      const playlist = saveDiscoverWeeklyAsPlaylist(uid(req), body.name);
      return rep.code(201).send({ playlist });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return rep
        .code(status)
        .send({ error: err?.message || "Failed to save playlist" });
    }
  });

  // POST /api/radio/discover-weekly/debug-generate (bloqueado em produção)
  app.post("/discover-weekly/debug-generate", async (req, rep) => {
    if (config.nodeEnv === "production") {
      return rep.code(404).send({ error: "Not found" });
    }
    const body = (req.body as { weekKey?: string } | undefined) || {};
    try {
      const result = await generateWeeklyDiscoveryForUser(uid(req), {
        weekKey: body.weekKey?.trim() || undefined,
        force: true,
        ignoreActivityThreshold: true,
      });
      return rep.code(202).send(result);
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return rep
        .code(status)
        .send({ error: err?.message || "Failed to generate Discover Weekly" });
    }
  });
}
