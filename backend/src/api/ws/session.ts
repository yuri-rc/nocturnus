import type { PlaybackState, DeviceInfo, SessionListItem } from "./protocol.js";

export interface Session {
  sessionId: string;
  ownerId: string;
  ownerName: string;
  devices: Map<string, DeviceConnection>;
  state: PlaybackState;
  leaderId: string | null;
  createdAt: number;
}

export interface DeviceConnection {
  deviceId: string;
  deviceName: string;
  role: "player" | "controller";
  userId: string;
  ws: any;
}

const sessions = new Map<string, Session>();

export function createSession(
  sid: string,
  oid: string,
  oname: string,
  state?: PlaybackState,
): Session {
  const s: Session = {
    sessionId: sid,
    ownerId: oid,
    ownerName: oname,
    devices: new Map(),
    state: state || { currentTime: 0, isPlaying: false, queue: [] },
    leaderId: null,
    createdAt: Date.now(),
  };
  sessions.set(sid, s);
  return s;
}

export function getSession(sid: string): Session | undefined {
  return sessions.get(sid);
}

export function deleteSession(sid: string): void {
  sessions.delete(sid);
}

export function getAllSessions(): Session[] {
  return Array.from(sessions.values());
}

export function addDeviceToSession(sid: string, d: DeviceConnection): void {
  const s = sessions.get(sid);
  if (s) s.devices.set(d.deviceId, d);
}

export function removeDeviceFromSession(sid: string, did: string): void {
  const s = sessions.get(sid);
  if (!s) return;
  s.devices.delete(did);
  if (s.devices.size === 0) {
    sessions.delete(sid);
  }
}

export function broadcastToSession(
  sid: string,
  msg: object,
  ex?: string,
): void {
  const s = sessions.get(sid);
  if (!s) return;
  const j = JSON.stringify(msg);
  for (const [id, d] of s.devices) {
    if (ex && id === ex) continue;
    try {
      d.ws.send(j);
    } catch (e) {}
  }
}

export function broadcastToControllers(
  sid: string,
  msg: object,
  from: string,
): void {
  const s = sessions.get(sid);
  if (!s) return;
  const j = JSON.stringify(msg);
  for (const [id, d] of s.devices) {
    if (d.role !== "controller" || id === from) continue;
    try {
      d.ws.send(j);
    } catch (e) {}
  }
}

export function broadcastToPlayers(
  sid: string,
  msg: object,
  from: string,
): void {
  const s = sessions.get(sid);
  if (!s) return;
  const j = JSON.stringify(msg);
  for (const [id, d] of s.devices) {
    if (d.role !== "player" || id === from) continue;
    try {
      d.ws.send(j);
    } catch (e) {}
  }
}

export function getDeviceList(s: Session): DeviceInfo[] {
  return Array.from(s.devices.values()).map((d) => ({
    deviceId: d.deviceId,
    deviceName: d.deviceName,
    role: d.role,
    userId: d.userId,
    isLeader: s.leaderId === d.deviceId,
  }));
}

export function getSessionList(): SessionListItem[] {
  return Array.from(sessions.values()).map((s) => ({
    sessionId: s.sessionId,
    ownerName: s.ownerName,
    currentTrack: s.state.currentTrack,
    deviceCount: s.devices.size,
    isPlaying: s.state.isPlaying,
  }));
}
