import type {
  PlaybackState,
  DeviceInfo,
  SessionListItem,
  DeviceType,
} from "./protocol.js";

export interface Session {
  sessionId: string;
  ownerId: string;
  ownerDeviceId: string;
  ownerName: string;
  devices: Map<string, DeviceConnection>;
  state: PlaybackState;
  createdAt: number;
}

export interface DeviceConnection {
  deviceId: string;
  deviceName: string;
  role: "player" | "controller";
  userId: string;
  clientDeviceId?: string;
  deviceType?: DeviceType;
  ws: any;
}

const sessions = new Map<string, Session>();

export function createSession(
  sid: string,
  oid: string,
  ownerDeviceId: string,
  oname: string,
  state?: PlaybackState,
): Session {
  const s: Session = {
    sessionId: sid,
    ownerId: oid,
    ownerDeviceId,
    ownerName: oname,
    devices: new Map(),
    state: state
      ? {
          ...state,
          repeatMode: state.repeatMode ?? "off",
          shuffleEnabled: state.shuffleEnabled ?? false,
          seq: state.seq ?? 0,
          timestamp: state.timestamp ?? Date.now(),
        }
      : {
          currentTime: 0,
          isPlaying: false,
          queue: [],
          repeatMode: "off",
          shuffleEnabled: false,
          seq: 0,
          timestamp: Date.now(),
        },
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

export function removeDeviceFromSession(
  sid: string,
  did: string,
): Session | undefined {
  const s = sessions.get(sid);
  if (!s) return undefined;
  s.devices.delete(did);
  if (s.devices.size === 0) {
    sessions.delete(sid);
    return undefined;
  }
  if (s.ownerDeviceId === did) {
    const next = s.devices.values().next().value;
    if (next) {
      s.ownerDeviceId = next.deviceId;
      s.ownerName = next.deviceName;
      s.ownerId = next.userId;
    }
  }
  return s;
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

export function getDeviceList(s: Session): DeviceInfo[] {
  return Array.from(s.devices.values()).map((d) => ({
    deviceId: d.deviceId,
    deviceName: d.deviceName,
    role: d.role,
    userId: d.userId,
    deviceType: d.deviceType,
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
