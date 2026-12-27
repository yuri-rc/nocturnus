import Fastify from "fastify";
import cors from "@fastify/cors";
import compress from "@fastify/compress";
import { config } from "./config/index.js";
import { getDb } from "./infrastructure/database/client.js";
import { runMigrations } from "./infrastructure/database/migrations/runner.js";
import { loadStorageAdapter, getStorageAdapter } from "./infrastructure/storage/index.js";
import { loadDownloadAdapter } from "./infrastructure/download/index.js";
import { registerDomainListeners } from "./core/events/registerDomainListeners.js";
import {
  getWorkerStatus,
  startJobWorker,
  stopJobWorker,
} from "./core/services/jobQueueService.js";
import { scheduleDiscNumberBackfill } from "./core/services/discNumberBackfillService.js";
import { scheduleArtistMetadataBackfill } from "./core/services/radioService.js";
import {
  initCacheDir,
  initCoversCacheDir,
  startCleanupScheduler,
} from "./core/services/streamingService.js";
import { wsRoutes } from "./api/ws/index.js";
import { userRoutes } from "./api/routes/users.js";
import { artistRoutes } from "./api/routes/artists.js";
import { albumRoutes } from "./api/routes/albums.js";
import { trackRoutes } from "./api/routes/tracks.js";
import { playlistRoutes } from "./api/routes/playlists.js";
import { favoriteRoutes } from "./api/routes/favorites.js";
import { playRoutes } from "./api/routes/plays.js";
import { downloadRoutes } from "./api/routes/downloads.js";
import { searchRoutes } from "./api/routes/search.js";
import { radioRoutes } from "./api/routes/radio.js";
import { coverRoutes } from "./api/routes/covers.js";
import { deviceRoutes } from "./api/routes/devices.js";
import { playbackRoutes } from "./api/routes/playback.js";
import { homeRoutes } from "./api/routes/home.js";
import { retrospectiveRoutes } from "./api/routes/retrospective.js";
import { releaseRoutes } from "./api/routes/releases.js";
import { startRetrospectiveScheduler } from "./core/services/retrospectiveScheduler.js";
import {
  startReleaseScheduler,
  stopReleaseScheduler,
} from "./core/services/releaseScheduler.js";
import {
  startRadioGcScheduler,
  stopRadioGcScheduler,
} from "./core/services/radioGcService.js";
import {
  startWeeklyDiscoveryScheduler,
  stopWeeklyDiscoveryScheduler,
} from "./core/services/weeklyDiscoveryScheduler.js";

const app = Fastify({ logger: true });

await app.register(cors, {
  origin: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
});

await app.register(compress, {
  encodings: ["gzip", "deflate"],
  threshold: 1024,
  customTypes: /^application\/json|^text\//,
});

app.get("/health", async () => {
  const worker = getWorkerStatus();
  let dbOk = false;
  try {
    getDb().prepare("SELECT 1").get();
    dbOk = true;
  } catch (e) {}
  return {
    status: "ok",
    env: config.nodeEnv,
    db: dbOk ? "connected" : "error",
    worker: worker.running ? "running" : "stopped",
    currentJob: worker.currentJobId,
  };
});

app.addHook("onRequest", async (req, rep) => {
  if (req.url === "/health") return;
  if (req.url.startsWith("/ws")) return;
  if (req.method === "OPTIONS") return;
  if (!req.url.startsWith("/api")) return;
  const urlPath = req.url.split("?")[0];
  if ((req.method === "POST" || req.method === "GET") && urlPath === "/api/users") {
    return;
  }
  if (req.method === "DELETE" && urlPath.startsWith("/api/users/")) {
    return;
  }
  const userId =
    (req.headers["x-user-id"] as string | undefined) ||
    ((req.query as any).userId as string | undefined);
  if (!userId) {
    rep.code(401).send({
      error: "Unauthorized",
      message: "X-User-Id or ?userId is required",
    });
    return;
  }
  const db = getDb();
  const user = db.prepare("SELECT id FROM users WHERE id = ?").get(userId);
  if (!user) {
    rep.code(404).send({ error: "USER_NOT_FOUND", message: "User not found" });
    return;
  }
  (req as any).userId = userId;
});

app.register(userRoutes, { prefix: "/api/users" });
app.register(deviceRoutes, { prefix: "/api/devices" });
app.register(artistRoutes, { prefix: "/api/artists" });
app.register(albumRoutes, { prefix: "/api/albums" });
app.register(trackRoutes, { prefix: "/api/tracks" });
app.register(playlistRoutes, { prefix: "/api/playlists" });
app.register(favoriteRoutes, { prefix: "/api/favorites" });
app.register(playRoutes, { prefix: "/api/plays" });
app.register(downloadRoutes, { prefix: "/api/downloads" });
app.register(searchRoutes, { prefix: "/api/search" });
app.register(radioRoutes, { prefix: "/api/radio" });
app.register(coverRoutes, { prefix: "/covers" });
app.register(coverRoutes, { prefix: "/api/covers" });
app.register(playbackRoutes, { prefix: "/api/playback" });
app.register(homeRoutes, { prefix: "/api/home" });
app.register(retrospectiveRoutes, { prefix: "/api/retrospective" });
app.register(releaseRoutes, { prefix: "/api/releases" });
app.register(wsRoutes, { prefix: "/ws" });

process.on("SIGTERM", async () => {
  stopJobWorker();
  stopReleaseScheduler();
  stopRadioGcScheduler();
  stopWeeklyDiscoveryScheduler();
  await getStorageAdapter().shutdown?.();
  await app.close();
  process.exit(0);
});

process.on("SIGINT", async () => {
  stopJobWorker();
  stopReleaseScheduler();
  stopRadioGcScheduler();
  stopWeeklyDiscoveryScheduler();
  await getStorageAdapter().shutdown?.();
  await app.close();
  process.exit(0);
});

async function start() {
  try {
    const db = getDb();
    runMigrations();
    const storage = await loadStorageAdapter();
    await storage.init?.();
    initCacheDir();
    initCoversCacheDir();
    await loadDownloadAdapter();
    registerDomainListeners();
    startJobWorker();
    scheduleDiscNumberBackfill();
    scheduleArtistMetadataBackfill();
    startCleanupScheduler();
    startRetrospectiveScheduler(db);
    startReleaseScheduler(db);
    startRadioGcScheduler();
    startWeeklyDiscoveryScheduler();
    await app.listen({ port: config.port, host: "0.0.0.0" });
    console.log(`Music Backend: http://0.0.0.0:${config.port}`);
    console.log(`WebSocket: ws://0.0.0.0:${config.port}/ws`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}
start();
