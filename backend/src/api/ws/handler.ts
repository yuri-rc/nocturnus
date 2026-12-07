import type { FastifyRequest } from "fastify";
import {
  generateId,
  nowSeconds,
  getDb,
} from "../../infrastructure/database/client.js";
import type {
  ClientMessage,
  ServerMessage,
  PlaybackState,
  DeviceType,
  TrackState,
  RepeatMode,
} from "./protocol.js";
import {
  createSession,
  getSession,
  addDeviceToSession,
  removeDeviceFromSession,
  broadcastToSession,
  getDeviceList,
  getSessionList,
  type Session,
} from "./session.js";
import { triggerWindowUpdate } from "../../core/services/streamingService.js";

interface WsConnection {
  on(event: "message", listener: (data: any) => void): void;
  on(event: "close", listener: (code?: number, reason?: Buffer) => void): void;
  on(event: "pong", listener: () => void): void;
  send(data: string): void;
  ping?: () => void;
  terminate?: () => void;
  close?: () => void;
}

const allSockets = new Set<WsConnection>();
const socketAlive = new Map<WsConnection, boolean>();
const connections = new Map<string, { sessionId: string; ws: WsConnection }>();
const QUEUE_ACTIONS = new Set([
  "ADD_TO_QUEUE",
  "REMOVE_FROM_QUEUE",
  "REORDER_QUEUE",
]);
const VALID_DEVICE_TYPES = new Set<DeviceType>([
  "tv",
  "phone",
  "web",
  "desktop",
]);

const heartbeatInterval = setInterval(() => {
  for (const sock of allSockets) {
    if (socketAlive.get(sock) === false) {
      if (sock.terminate) {
        sock.terminate();
      } else {
        sock.close?.();
      }
      continue;
    }
    socketAlive.set(sock, false);
    try {
      sock.ping?.();
    } catch {}
  }
}, 30_000);
heartbeatInterval.unref?.();

function normalizeDeviceType(t?: string): DeviceType {
  if (t && VALID_DEVICE_TYPES.has(t as DeviceType)) {
    return t as DeviceType;
  }
  return "desktop";
}

function normalizeRepeatMode(value: unknown): RepeatMode | undefined {
  if (value === "off" || value === "all" || value === "one") {
    return value;
  }
  return undefined;
}

function resolveSessionStepIndex(
  queueLength: number,
  currIdx: number,
  action: "NEXT" | "PREV",
  repeatMode?: RepeatMode,
): number {
  if (queueLength <= 0) return -1;
  if (action === "NEXT") {
    if (currIdx < queueLength - 1) return currIdx + 1;
    return repeatMode === "all" ? 0 : -1;
  }
  if (currIdx > 0) return currIdx - 1;
  return repeatMode === "all" ? queueLength - 1 : -1;
}

function sanitizeDeviceName(name?: string): string {
  return (name || "").trim().slice(0, 48) || "Dispositivo";
}

function resolveAndRegisterDeviceName(
  clientDeviceId: string | undefined,
  userId: string,
  fallbackName: string,
  deviceType: DeviceType,
): string {
  const fallback = sanitizeDeviceName(fallbackName);
  if (!clientDeviceId) return fallback;
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT name FROM devices WHERE id = ?")
      .get(clientDeviceId) as { name?: string } | undefined;
    if (row) {
      if (row.name?.trim()) {
        return row.name.trim();
      }
      return fallback;
    }
    db.prepare(
      "INSERT INTO devices (id, user_id, name, type, last_seen_at, is_active) VALUES (?, ?, ?, ?, ?, 1)",
    ).run(clientDeviceId, userId, fallback, deviceType, nowSeconds());
  } catch (e: any) {
    console.warn("[ws] Failed to resolve/register device:", e.message);
  }
  return fallback;
}

function saveDeviceName(
  clientDeviceId: string | undefined,
  userId: string,
  newName: string,
  deviceType: DeviceType,
): void {
  if (!clientDeviceId) return;
  try {
    const db = getDb();
    const now = nowSeconds();
    const result = db
      .prepare("UPDATE devices SET name = ?, last_seen_at = ? WHERE id = ?")
      .run(newName, now, clientDeviceId);
    if (result.changes === 0) {
      db.prepare(
        "INSERT INTO devices (id, user_id, name, type, last_seen_at, is_active) VALUES (?, ?, ?, ?, ?, 1)",
      ).run(clientDeviceId, userId, newName, deviceType, now);
    }
  } catch (e: any) {
    console.warn("[ws] Failed to save device name:", e.message);
  }
}

function projectCurrentTime(state: PlaybackState): number {
  if (!state.isPlaying || !state.timestamp) return state.currentTime;
  const elapsed = Math.max(0, (Date.now() - state.timestamp) / 1000);
  const projected = state.currentTime + elapsed;
  const duration = state.currentTrack?.duration;
  return duration && duration > 0 ? Math.min(projected, duration) : projected;
}

function resolveTrackStateFromDb(trackId: string): TrackState {
  try {
    const row = getDb()
      .prepare(
        `SELECT t.id, t.title, t.duration, al.title AS album_title, al.cover_path AS album_cover,
                COALESCE(t.artist_name, ar.name) AS artist_name
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE t.id = ?`,
      )
      .get(trackId) as any;
    if (row) {
      return {
        trackId: row.id,
        title: row.title || row.id,
        artist: row.artist_name || "",
        album: row.album_title || "",
        coverUrl: `/covers/track/${encodeURIComponent(row.id)}`,
        duration: row.duration || 0,
      };
    }
  } catch (e: any) {
    console.warn("[ws] Failed to resolve track metadata:", e.message);
  }
  return {
    trackId,
    title: trackId,
    artist: "",
    album: "",
    duration: 0,
  };
}

function bumpStateVersion(s: Session): { seq: number; timestamp: number } {
  const now = Date.now();
  s.state.seq = (s.state.seq ?? 0) + 1;
  s.state.timestamp = now;
  return { seq: s.state.seq, timestamp: now };
}

function broadcastSessionState(s: Session, fromDeviceId: string = ""): void {
  const msg: ServerMessage = {
    type: "STATE_UPDATE",
    currentTrack: s.state.currentTrack,
    currentTime: s.state.currentTime,
    isPlaying: s.state.isPlaying,
    queue: s.state.queue,
    repeatMode: s.state.repeatMode ?? "off",
    shuffleEnabled: !!s.state.shuffleEnabled,
    fromDeviceId: fromDeviceId || "",
    timestamp: s.state.timestamp ?? Date.now(),
    seq: s.state.seq ?? 0,
    playInstanceId: s.state.playInstanceId,
  };
  broadcastToSession(s.sessionId, msg, fromDeviceId || undefined);
}

function broadcastSessionStateToRoles(
  s: Session,
  roles: Array<"player" | "controller">,
  fromDeviceId = "",
  excludeDeviceId?: string,
): void {
  const msg: ServerMessage = {
    type: "STATE_UPDATE",
    currentTrack: s.state.currentTrack,
    currentTime: s.state.currentTime,
    isPlaying: s.state.isPlaying,
    queue: s.state.queue,
    repeatMode: s.state.repeatMode ?? "off",
    shuffleEnabled: !!s.state.shuffleEnabled,
    fromDeviceId: fromDeviceId || "",
    timestamp: s.state.timestamp ?? Date.now(),
    seq: s.state.seq ?? 0,
    playInstanceId: s.state.playInstanceId,
  };
  const j = JSON.stringify(msg);
  for (const [id, d] of s.devices) {
    if (excludeDeviceId && id === excludeDeviceId) continue;
    if (!roles.includes(d.role)) continue;
    try {
      d.ws.send(j);
    } catch {}
  }
}

export function handleConnection(ws: WsConnection, _req: FastifyRequest): void {
  allSockets.add(ws);
  socketAlive.set(ws, true);
  let deviceId: string | null = null;
  let sessionId: string | null = null;
  let clientDeviceId: string | undefined = undefined;
  let deviceType: DeviceType = "desktop";
  let currentUserId: string = "";

  try {
    ws.send(
      JSON.stringify({
        type: "SESSION_LIST",
        sessions: getSessionList(),
      } as ServerMessage),
    );
  } catch (e) {}

  ws.on("pong", () => {
    socketAlive.set(ws, true);
  });

  ws.on("message", (raw: any) => {
    socketAlive.set(ws, true);
    try {
      handleMessage(ws, JSON.parse(raw.toString()));
    } catch (e: any) {
      sendError(ws, "Invalid message: " + e.message);
    }
  });

  ws.on("close", () => {
    allSockets.delete(ws);
    socketAlive.delete(ws);
    leaveCurrentSession(false);
  });

  function leaveCurrentSession(notifySelf: boolean): void {
    if (!deviceId || !sessionId) return;
    const prevSessionId = sessionId;
    const prevDeviceId = deviceId;
    sessionId = null;
    deviceId = null;
    connections.delete(prevDeviceId);
    const remaining = removeDeviceFromSession(prevSessionId, prevDeviceId);
    if (remaining) {
      broadcastToSession(prevSessionId, {
        type: "DEVICE_LIST",
        devices: getDeviceList(remaining),
      });
    }
    if (notifySelf) {
      try {
        ws.send(JSON.stringify({ type: "LEFT_SESSION" } as ServerMessage));
      } catch {}
    }
    broadcastSessionList();
  }

  function handleMessage(ws: WsConnection, msg: ClientMessage): void {
    switch (msg.type) {
      case "GET_SESSIONS": {
        ws.send(
          JSON.stringify({
            type: "SESSION_LIST",
            sessions: getSessionList(),
          } as ServerMessage),
        );
        break;
      }
      case "START_SESSION": {
        leaveCurrentSession(false);
        clientDeviceId = msg.clientDeviceId?.trim() || undefined;
        deviceType = normalizeDeviceType(msg.deviceType);
        currentUserId = msg.userId;
        const resolvedName = resolveAndRegisterDeviceName(
          clientDeviceId,
          msg.userId,
          msg.deviceName,
          deviceType,
        );
        deviceId = generateId();
        sessionId = generateId();
        const state: PlaybackState = msg.lastState
          ? {
              ...msg.lastState,
              repeatMode: normalizeRepeatMode(msg.lastState.repeatMode) ?? "off",
              shuffleEnabled: !!msg.lastState.shuffleEnabled,
            }
          : {
              currentTime: 0,
              isPlaying: false,
              queue: [],
              repeatMode: "off",
              shuffleEnabled: false,
            };
        if (state.currentTrack && !state.playInstanceId) {
          state.playInstanceId = generateId();
        }
        const session = createSession(
          sessionId,
          msg.userId,
          deviceId,
          resolvedName,
          state,
        );
        addDeviceToSession(sessionId, {
          deviceId,
          deviceName: resolvedName,
          role: msg.role,
          userId: msg.userId,
          clientDeviceId,
          deviceType,
          ws,
        });
        connections.set(deviceId, { sessionId, ws });
        ws.send(
          JSON.stringify({
            type: "INIT",
            deviceId,
            sessionId,
            role: msg.role,
            deviceName: resolvedName,
            clientDeviceId,
            serverTime: Date.now(),
          } as ServerMessage),
        );
        broadcastToSession(sessionId, {
          type: "DEVICE_LIST",
          devices: getDeviceList(session),
        });
        broadcastSessionList();
        break;
      }
      case "JOIN_SESSION": {
        const ts = getSession(msg.sessionId);
        if (!ts) {
          sendError(ws, "Session not found");
          return;
        }
        if (sessionId === msg.sessionId && deviceId) {
          const existingDevice = ts.devices.get(deviceId);
          if (existingDevice) {
            ws.send(
              JSON.stringify({
                type: "INIT",
                deviceId,
                sessionId,
                role: existingDevice.role,
                deviceName: existingDevice.deviceName,
                clientDeviceId: existingDevice.clientDeviceId,
                serverTime: Date.now(),
              } as ServerMessage),
            );
            ws.send(
              JSON.stringify({
                type: "STATE_SYNC",
                currentTrack: ts.state.currentTrack,
                currentTime: projectCurrentTime(ts.state),
                isPlaying: ts.state.isPlaying,
                queue: ts.state.queue,
                repeatMode: ts.state.repeatMode ?? "off",
                shuffleEnabled: !!ts.state.shuffleEnabled,
                timestamp: Date.now(),
                seq: ts.state.seq ?? 0,
                playInstanceId: ts.state.playInstanceId,
              } as ServerMessage),
            );
            ws.send(
              JSON.stringify({
                type: "DEVICE_LIST",
                devices: getDeviceList(ts),
              } as ServerMessage),
            );
            return;
          }
        }
        leaveCurrentSession(false);
        const targetSession = getSession(msg.sessionId);
        if (!targetSession) {
          sendError(ws, "Session not found");
          return;
        }
        clientDeviceId = msg.clientDeviceId?.trim() || undefined;
        deviceType = normalizeDeviceType(msg.deviceType);
        currentUserId = msg.userId;
        const resolvedName = resolveAndRegisterDeviceName(
          clientDeviceId,
          msg.userId,
          msg.deviceName,
          deviceType,
        );
        deviceId = generateId();
        sessionId = msg.sessionId;
        addDeviceToSession(sessionId, {
          deviceId,
          deviceName: resolvedName,
          role: msg.role,
          userId: msg.userId,
          clientDeviceId,
          deviceType,
          ws,
        });
        connections.set(deviceId, { sessionId, ws });
        ws.send(
          JSON.stringify({
            type: "INIT",
            deviceId,
            sessionId,
            role: msg.role,
            deviceName: resolvedName,
            clientDeviceId,
            serverTime: Date.now(),
          } as ServerMessage),
        );
        ws.send(
          JSON.stringify({
            type: "STATE_SYNC",
            currentTrack: targetSession.state.currentTrack,
            currentTime: projectCurrentTime(targetSession.state),
            isPlaying: targetSession.state.isPlaying,
            queue: targetSession.state.queue,
            repeatMode: targetSession.state.repeatMode ?? "off",
            shuffleEnabled: !!targetSession.state.shuffleEnabled,
            timestamp: Date.now(),
            seq: targetSession.state.seq ?? 0,
            playInstanceId: targetSession.state.playInstanceId,
          } as ServerMessage),
        );
        broadcastToSession(sessionId, {
          type: "DEVICE_LIST",
          devices: getDeviceList(targetSession),
        });
        broadcastSessionList();
        break;
      }
      case "LEAVE_SESSION": {
        leaveCurrentSession(true);
        break;
      }
      case "SET_ROLE": {
        if (!deviceId || !sessionId) {
          sendError(ws, "Not in a session");
          return;
        }
        const s = getSession(sessionId);
        if (!s) return;
        const d = s.devices.get(deviceId);
        if (d) {
          d.role = msg.role;
          ws.send(
            JSON.stringify({
              type: "ROLE_UPDATED",
              role: msg.role,
            } as ServerMessage),
          );
          broadcastToSession(sessionId, {
            type: "DEVICE_LIST",
            devices: getDeviceList(s),
          });
        }
        break;
      }
      case "UPDATE_DEVICE_NAME": {
        const newName = (msg.deviceName || "").trim().slice(0, 48);
        if (!newName) {
          sendError(ws, "Invalid device name");
          return;
        }
        saveDeviceName(clientDeviceId, currentUserId, newName, deviceType);
        if (deviceId && sessionId) {
          const s = getSession(sessionId);
          const d = s?.devices.get(deviceId);
          if (s && d) {
            d.deviceName = newName;
            if (s.ownerDeviceId === deviceId) {
              s.ownerName = newName;
            }
            broadcastToSession(sessionId, {
              type: "DEVICE_LIST",
              devices: getDeviceList(s),
            });
            broadcastSessionList();
          }
        }
        break;
      }
      case "COMMAND": {
        if (!deviceId || !sessionId) {
          sendError(ws, "Not in a session");
          return;
        }
        const s = getSession(sessionId);
        if (!s) return;
        const now = Date.now();
        const cacheKey = `${sessionId}:${deviceId}`;

        if (msg.action === "PLAY" && msg.payload?.trackId) {
          const isNewTrack =
            msg.payload.trackId !== s.state.currentTrack?.trackId;
          const isRestart =
            typeof msg.payload?.currentTime === "number" &&
            msg.payload.currentTime <= 3;
          if (isNewTrack || isRestart || !s.state.playInstanceId) {
            s.state.playInstanceId = generateId();
          }
        } else if (msg.action === "NEXT" || msg.action === "PREV") {
          const queue = s.state.queue || [];
          if (queue.length > 0) {
            const currId = s.state.currentTrack?.trackId;
            const currIdx = currId ? queue.indexOf(currId) : -1;
            const nextIdx = resolveSessionStepIndex(
              queue.length,
              currIdx,
              msg.action,
              s.state.repeatMode,
            );
            if (nextIdx >= 0 && nextIdx < queue.length) {
              s.state.playInstanceId = generateId();
            }
          }
        }

        broadcastToSession(
          sessionId,
          {
            type: "COMMAND",
            action: msg.action,
            payload: msg.payload,
            fromDeviceId: deviceId,
            timestamp: now,
            playInstanceId: s.state.playInstanceId,
          } as ServerMessage,
          deviceId,
        );

        if (msg.action === "PLAY") {
          if (msg.payload?.trackId) {
            s.state.currentTrack = {
              trackId: msg.payload.trackId,
              title: msg.payload.title || msg.payload.trackId,
              artist: msg.payload.artist || "",
              album: msg.payload.album || "",
              coverUrl: msg.payload.coverUrl,
              duration: msg.payload.duration || 0,
            };
          }
          if (typeof msg.payload?.currentTime === "number") {
            s.state.currentTime = msg.payload.currentTime;
          }
          if (msg.payload?.queue && Array.isArray(msg.payload.queue)) {
            s.state.queue = msg.payload.queue;
          }
          s.state.isPlaying = true;
          bumpStateVersion(s);
          broadcastSessionStateToRoles(s, ["controller"], deviceId);
          broadcastSessionList();
          const queueItems = (s.state.queue || []).map((tid: string) => ({
            trackId: tid,
          }));
          const idx = msg.payload?.trackId
            ? queueItems.findIndex(
                (q: any) => q.trackId === msg.payload.trackId,
              )
            : 0;
          triggerWindowUpdate(queueItems, idx >= 0 ? idx : 0, cacheKey);
          break;
        }
        if (msg.action === "PAUSE") {
          if (typeof msg.payload?.currentTime === "number") {
            s.state.currentTime = msg.payload.currentTime;
          } else {
            s.state.currentTime = projectCurrentTime(s.state);
          }
          s.state.isPlaying = false;
          bumpStateVersion(s);
          broadcastSessionStateToRoles(s, ["controller"], deviceId);
          broadcastSessionList();
          break;
        }
        if (msg.action === "SEEK") {
          if (typeof msg.payload?.currentTime === "number") {
            s.state.currentTime = msg.payload.currentTime;
          }
          bumpStateVersion(s);
          broadcastSessionStateToRoles(s, ["controller"], deviceId);
          break;
        }
        if (msg.action === "SET_REPEAT") {
          const nextRepeat = normalizeRepeatMode(msg.payload?.repeatMode);
          if (nextRepeat) {
            s.state.repeatMode = nextRepeat;
            bumpStateVersion(s);
            broadcastSessionStateToRoles(s, ["controller"], deviceId);
          }
          break;
        }
        if (msg.action === "SET_SHUFFLE") {
          if (typeof msg.payload?.enabled === "boolean") {
            s.state.shuffleEnabled = msg.payload.enabled;
            if (Array.isArray(msg.payload?.queue)) {
              s.state.queue = msg.payload.queue;
            }
            bumpStateVersion(s);
            broadcastSessionStateToRoles(s, ["controller"], deviceId);
            if (Array.isArray(msg.payload?.queue)) {
              const qi = (s.state.queue || []).map((tid: string) => ({
                trackId: tid,
              }));
              const ci = s.state.currentTrack?.trackId
                ? qi.findIndex(
                    (q: any) => q.trackId === s.state.currentTrack!.trackId,
                  )
                : 0;
              triggerWindowUpdate(qi, ci >= 0 ? ci : 0, cacheKey);
            }
          }
          break;
        }
        if (msg.action === "NEXT" || msg.action === "PREV") {
          const queue = s.state.queue || [];
          if (queue.length > 0) {
            const currId = s.state.currentTrack?.trackId;
            const currIdx = currId ? queue.indexOf(currId) : -1;
            const nextIdx = resolveSessionStepIndex(
              queue.length,
              currIdx,
              msg.action,
              s.state.repeatMode,
            );
            if (nextIdx >= 0 && nextIdx < queue.length) {
              const targetTrackId = queue[nextIdx];
              s.state.currentTrack = resolveTrackStateFromDb(targetTrackId);
              s.state.currentTime = 0;
              s.state.isPlaying = true;
              bumpStateVersion(s);
              triggerWindowUpdate(
                queue.map((tid) => ({ trackId: tid })),
                nextIdx,
                cacheKey,
              );
              broadcastSessionStateToRoles(s, ["controller"], deviceId);
              broadcastSessionList();
            }
          }
          break;
        }
        if (QUEUE_ACTIONS.has(msg.action) && msg.payload?.queue) {
          s.state.currentTime = projectCurrentTime(s.state);
          s.state.queue = msg.payload.queue;
          const { seq, timestamp } = bumpStateVersion(s);
          broadcastToSession(
            sessionId,
            {
              type: "QUEUE_UPDATE",
              queue: msg.payload.queue,
              fromDeviceId: deviceId,
              seq,
              timestamp,
            } as ServerMessage,
            deviceId,
          );
          const qi = (msg.payload.queue || []).map((tid: string) => ({
            trackId: tid,
          }));
          const ci = s.state.currentTrack?.trackId
            ? qi.findIndex(
                (q: any) => q.trackId === s.state.currentTrack!.trackId,
              )
            : 0;
          triggerWindowUpdate(qi, ci >= 0 ? ci : 0, cacheKey);
          broadcastSessionList();
        }
        break;
      }
      case "STATE_UPDATE": {
        if (!deviceId || !sessionId) {
          sendError(ws, "Not in a session");
          return;
        }
        const s = getSession(sessionId);
        if (!s) return;
        const d = s.devices.get(deviceId);
        if (!d) return;
        const prevTrackId = s.state.currentTrack?.trackId;
        const prevPlaying = s.state.isPlaying;
        if (typeof msg.currentTime === "number")
          s.state.currentTime = msg.currentTime;
        if (typeof msg.isPlaying === "boolean")
          s.state.isPlaying = msg.isPlaying;
        if (msg.currentTrack) s.state.currentTrack = msg.currentTrack;
        if (msg.queue && Array.isArray(msg.queue)) s.state.queue = msg.queue;
        const normalizedRepeat = normalizeRepeatMode(msg.repeatMode);
        if (normalizedRepeat) s.state.repeatMode = normalizedRepeat;
        if (typeof msg.shuffleEnabled === "boolean")
          s.state.shuffleEnabled = msg.shuffleEnabled;
        if (
          prevTrackId !== s.state.currentTrack?.trackId ||
          (s.state.currentTrack && !s.state.playInstanceId)
        ) {
          s.state.playInstanceId = generateId();
        }
        bumpStateVersion(s);
        broadcastSessionState(s, deviceId);
        if (
          prevTrackId !== s.state.currentTrack?.trackId ||
          prevPlaying !== s.state.isPlaying
        ) {
          broadcastSessionList();
        }
        break;
      }
      default:
        sendError(ws, "Unknown message type");
    }
  }

  function sendError(ws: WsConnection, m: string): void {
    ws.send(JSON.stringify({ type: "ERROR", message: m } as ServerMessage));
  }

  function broadcastSessionList(): void {
    const list = getSessionList();
    const msg: ServerMessage = { type: "SESSION_LIST", sessions: list };
    const j = JSON.stringify(msg);
    for (const ws of allSockets) {
      try {
        ws.send(j);
      } catch (e) {}
    }
  }
}
