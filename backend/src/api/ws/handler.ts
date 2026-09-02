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
} from "./protocol.js";
import {
  createSession,
  getSession,
  addDeviceToSession,
  removeDeviceFromSession,
  broadcastToSession,
  getDeviceList,
  getSessionList,
  getAllSessions,
  type Session,
} from "./session.js";
import { triggerWindowUpdate } from "../../core/services/streamingService.js";

interface WsConnection {
  on(event: "message", listener: (data: any) => void): void;
  on(event: "close", listener: (code?: number, reason?: Buffer) => void): void;
  send(data: string): void;
}

const connections = new Map<string, { sessionId: string; ws: WsConnection }>();
const QUEUE_ACTIONS = new Set([
  "ADD_TO_QUEUE",
  "REMOVE_FROM_QUEUE",
  "REORDER_QUEUE",
]);

function broadcastSessionState(s: Session): void {
  const msg: ServerMessage = {
    type: "STATE_UPDATE",
    currentTrack: s.state.currentTrack,
    currentTime: s.state.currentTime,
    isPlaying: s.state.isPlaying,
    queue: s.state.queue,
    fromDeviceId: "",
    leaderId: s.leaderId,
  };
  broadcastToSession(s.sessionId, msg);
}

export function handleConnection(ws: WsConnection, _req: FastifyRequest): void {
  let deviceId: string | null = null;
  let sessionId: string | null = null;

  try {
    ws.send(
      JSON.stringify({
        type: "SESSION_LIST",
        sessions: getSessionList(),
      } as ServerMessage),
    );
  } catch (e) {}

  ws.on("message", (raw: any) => {
    try {
      handleMessage(ws, JSON.parse(raw.toString()));
    } catch (e: any) {
      sendError(ws, "Invalid message: " + e.message);
    }
  });

  ws.on("close", () => {
    if (deviceId && sessionId) {
      removeDeviceFromSession(sessionId, deviceId);
      connections.delete(deviceId);
      try {
        getDb()
          .prepare(
            "UPDATE devices SET last_seen_at = ?, is_active = 0 WHERE id = ?",
          )
          .run(nowSeconds(), deviceId);
      } catch (e) {}
      const s = getSession(sessionId);
      if (s) {
        if (s.leaderId === deviceId) {
          const it = s.devices.keys().next();
          s.leaderId = it.done ? null : it.value;
        }
        broadcastToSession(sessionId, {
          type: "DEVICE_LIST",
          devices: getDeviceList(s),
        });
      }
      broadcastSessionList();
    }
  });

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
        const existing = findSessionByOwner(msg.userId);
        if (existing) {
          deviceId = generateId();
          sessionId = existing.sessionId;
          persistDevice(deviceId, msg.userId, msg.deviceName, msg.role);
          addDeviceToSession(sessionId, {
            deviceId,
            deviceName: msg.deviceName,
            role: msg.role,
            userId: msg.userId,
            ws,
          });
          connections.set(deviceId, { sessionId, ws });
          ws.send(
            JSON.stringify({
              type: "INIT",
              deviceId,
              sessionId,
              role: msg.role,
            } as ServerMessage),
          );
          ws.send(
            JSON.stringify({
              type: "STATE_SYNC",
              currentTrack: existing.state.currentTrack,
              currentTime: existing.state.currentTime,
              isPlaying: existing.state.isPlaying,
              queue: existing.state.queue,
              leaderId: existing.leaderId,
            } as ServerMessage),
          );
          broadcastToSession(sessionId, {
            type: "DEVICE_LIST",
            devices: getDeviceList(existing),
          });
          broadcastSessionList();
          return;
        }
        deviceId = generateId();
        sessionId = generateId();
        persistDevice(deviceId, msg.userId, msg.deviceName, msg.role);
        const state: PlaybackState = msg.lastState || {
          currentTime: 0,
          isPlaying: false,
          queue: [],
        };
        const session = createSession(
          sessionId,
          msg.userId,
          msg.deviceName,
          state,
        );
        if (msg.role === "player") session.leaderId = deviceId;
        addDeviceToSession(sessionId, {
          deviceId,
          deviceName: msg.deviceName,
          role: msg.role,
          userId: msg.userId,
          ws,
        });
        connections.set(deviceId, { sessionId, ws });
        ws.send(
          JSON.stringify({
            type: "INIT",
            deviceId,
            sessionId,
            role: msg.role,
          } as ServerMessage),
        );
        broadcastSessionList();
        break;
      }
      case "JOIN_SESSION": {
        const ts = getSession(msg.sessionId);
        if (!ts) {
          sendError(ws, "Session not found");
          return;
        }
        deviceId = generateId();
        sessionId = msg.sessionId;
        persistDevice(deviceId, msg.userId, msg.deviceName, msg.role);
        if (msg.role === "player" && !ts.leaderId) ts.leaderId = deviceId;
        addDeviceToSession(sessionId, {
          deviceId,
          deviceName: msg.deviceName,
          role: msg.role,
          userId: msg.userId,
          ws,
        });
        connections.set(deviceId, { sessionId, ws });
        ws.send(
          JSON.stringify({
            type: "INIT",
            deviceId,
            sessionId,
            role: msg.role,
          } as ServerMessage),
        );
        ws.send(
          JSON.stringify({
            type: "STATE_SYNC",
            currentTrack: ts.state.currentTrack,
            currentTime: ts.state.currentTime,
            isPlaying: ts.state.isPlaying,
            queue: ts.state.queue,
            leaderId: ts.leaderId,
          } as ServerMessage),
        );
        broadcastToSession(sessionId, {
          type: "DEVICE_LIST",
          devices: getDeviceList(ts),
        });
        broadcastSessionList();
        break;
      }
      case "LEAVE_SESSION": {
        if (deviceId && sessionId) {
          removeDeviceFromSession(sessionId, deviceId);
          const s = getSession(sessionId);
          if (s) {
            if (s.leaderId === deviceId) {
              const it = s.devices.keys().next();
              s.leaderId = it.done ? null : it.value;
            }
            broadcastToSession(sessionId, {
              type: "DEVICE_LIST",
              devices: getDeviceList(s),
            });
          }
          connections.delete(deviceId);
          sessionId = null;
          deviceId = null;
          ws.send(JSON.stringify({ type: "LEFT_SESSION" } as ServerMessage));
          broadcastSessionList();
        }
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
          if (msg.role === "player" && !s.leaderId) s.leaderId = deviceId;
          else if (msg.role === "controller" && s.leaderId === deviceId) {
            const nextPlayer = Array.from(s.devices.values()).find(
              (x) => x.role === "player" && x.deviceId !== deviceId,
            );
            s.leaderId = nextPlayer ? nextPlayer.deviceId : null;
          }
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
      case "COMMAND": {
        if (!deviceId || !sessionId) {
          sendError(ws, "Not in a session");
          return;
        }
        const s = getSession(sessionId);
        if (!s) return;

        broadcastToSession(
          sessionId,
          {
            type: "COMMAND",
            action: msg.action,
            payload: msg.payload,
            fromDeviceId: deviceId,
          } as ServerMessage,
          deviceId,
        );

        if (msg.action === "PLAY") {
          const pd = s.devices.get(deviceId);
          if (pd && pd.role === "player") s.leaderId = deviceId;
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
          s.state.isPlaying = true;
          broadcastSessionState(s);
          const queueItems = (s.state.queue || []).map((tid: string) => ({
            trackId: tid,
          }));
          const idx = msg.payload?.trackId
            ? queueItems.findIndex(
                (q: any) => q.trackId === msg.payload.trackId,
              )
            : 0;
          triggerWindowUpdate(queueItems, idx >= 0 ? idx : 0);
          break;
        }
        if (msg.action === "PAUSE") {
          s.state.isPlaying = false;
          broadcastSessionState(s);
          break;
        }
        if (msg.action === "SEEK") {
          if (typeof msg.payload?.currentTime === "number") {
            s.state.currentTime = msg.payload.currentTime;
          }
          broadcastSessionState(s);
          break;
        }
        if (QUEUE_ACTIONS.has(msg.action) && msg.payload?.queue) {
          s.state.queue = msg.payload.queue;
          broadcastToSession(
            sessionId,
            {
              type: "QUEUE_UPDATE",
              queue: msg.payload.queue,
              fromDeviceId: deviceId,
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
          triggerWindowUpdate(qi, ci >= 0 ? ci : 0);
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
        if (!d || d.role !== "player") return;
        if (typeof msg.currentTime === "number")
          s.state.currentTime = msg.currentTime;
        if (typeof msg.isPlaying === "boolean")
          s.state.isPlaying = msg.isPlaying;
        if (msg.currentTrack) s.state.currentTrack = msg.currentTrack;
        broadcastSessionState(s);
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
    for (const { ws } of connections.values()) {
      try {
        ws.send(j);
      } catch (e) {}
    }
  }
}

function findSessionByOwner(userId: string): Session | undefined {
  for (const s of getAllSessions()) {
    if (s.ownerId === userId) return s;
  }
  return undefined;
}

function persistDevice(
  id: string,
  userId: string,
  name: string,
  role: string,
): void {
  try {
    const db = getDb();
    const existing = db.prepare("SELECT id FROM devices WHERE id = ?").get(id);
    if (existing) {
      db.prepare(
        "UPDATE devices SET last_seen_at = ?, is_active = ? WHERE id = ?",
      ).run(nowSeconds(), 1, id);
    } else {
      db.prepare(
        "INSERT INTO devices (id, user_id, name, type, last_seen_at, is_active) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(id, userId, name, role, nowSeconds(), 1);
    }
  } catch (e: any) {
    console.warn("[ws] Failed to persist device:", e.message);
  }
}
