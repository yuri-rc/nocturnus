import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";
import { getApiBase, getStoredProfile, onApiBaseChanged } from "../api/client";
import { RepeatMode } from "../utils/queuePlayback";

export interface TrackState {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  coverUrl?: string;
  duration: number;
}

export interface PlaybackState {
  currentTrack?: TrackState;
  currentTime: number;
  isPlaying: boolean;
  queue: string[];
  repeatMode?: RepeatMode;
  shuffleEnabled?: boolean;
  fromDeviceId?: string;
  timestamp?: number;
  seq?: number;
  playInstanceId?: string;
}

export interface DeviceInfo {
  deviceId: string;
  deviceName: string;
  role: "player" | "controller";
  userId: string;
}

export interface SessionListItem {
  sessionId: string;
  ownerName: string;
  currentTrack?: TrackState;
  deviceCount: number;
  isPlaying?: boolean;
}

interface WsContextType {
  wsConnected: boolean;
  deviceId: string | null;
  deviceName: string;
  setDeviceName: (name: string) => void;
  sessionId: string | null;
  role: "player" | "controller";
  sessions: SessionListItem[];
  devices: DeviceInfo[];
  remoteState: PlaybackState | null;
  deviceModalOpen: boolean;
  setDeviceModalOpen: (open: boolean) => void;
  startSession: (role?: "player" | "controller") => void;
  joinSession: (sessionId: string, role?: "player" | "controller") => void;
  leaveSession: () => void;
  setRole: (role: "player" | "controller") => void;
  sendCommand: (action: string, payload?: any) => void;
  sendStateUpdate: (state: {
    currentTrack?: TrackState;
    currentTime: number;
    isPlaying: boolean;
    queue: string[];
    repeatMode?: RepeatMode;
    shuffleEnabled?: boolean;
  }) => void;
  refreshSessions: () => void;
  getServerNow: () => number;
  lastCommand: { action: string; payload?: any; timestamp: number } | null;
  playInstanceId: string | null;
}

export const WsContext = createContext<WsContextType>({} as WsContextType);

function getOrCreateBrowserClientDeviceId(): string {
  const saved = localStorage.getItem("nocturnus_client_device_id");
  if (saved) return saved;
  const generated =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `web-${crypto.randomUUID()}`
      : "web-" +
        Math.random().toString(36).slice(2, 10) +
        Date.now().toString(36);
  localStorage.setItem("nocturnus_client_device_id", generated);
  return generated;
}

export function WsProvider({ children }: { children: ReactNode }) {
  const [wsConnected, setWsConnected] = useState(false);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [deviceName, setDeviceNameState] = useState<string>(
    () => localStorage.getItem("nocturnus_device_name") || "Nocturnus Desktop",
  );
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [role, setRoleState] = useState<"player" | "controller">("player");
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [remoteState, setRemoteState] = useState<PlaybackState | null>(null);
  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [lastCommand, setLastCommand] = useState<{
    action: string;
    payload?: any;
    timestamp: number;
  } | null>(null);
  const [playInstanceId, setPlayInstanceId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const deviceNameRef = useRef<string>(deviceName);
  const roleRef = useRef<"player" | "controller">(role);
  const clientDeviceIdRef = useRef<string | undefined>(undefined);
  const deviceTypeRef = useRef<"desktop" | "phone" | "web" | "tv">("desktop");
  const serverTimeOffsetRef = useRef(0);
  const lastSeqRef = useRef(0);

  const getServerNow = () => Date.now() + serverTimeOffsetRef.current;

  const setDeviceName = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setDeviceNameState(trimmed);
    deviceNameRef.current = trimmed;
    localStorage.setItem("nocturnus_device_name", trimmed);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: "UPDATE_DEVICE_NAME", deviceName: trimmed }),
      );
    }
  };

  const connectWs = () => {
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const wsUrl = getApiBase().replace(/^http/, "ws") + "/ws";
    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: "GET_SESSIONS" }));
        ws.send(
          JSON.stringify({
            type: "START_SESSION",
            role: roleRef.current,
            deviceName: deviceNameRef.current,
            userId: getStoredProfile()?.id || "",
            clientDeviceId: clientDeviceIdRef.current,
            deviceType: deviceTypeRef.current,
          }),
        );
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === "INIT") {
            if (typeof msg.serverTime === "number") {
              serverTimeOffsetRef.current = msg.serverTime - Date.now();
            }
            lastSeqRef.current = 0;
            setPlayInstanceId(null);
            setDeviceId(msg.deviceId);
            setSessionId(msg.sessionId);
            if (msg.role) {
              setRoleState(msg.role);
              roleRef.current = msg.role;
            }
            if (msg.deviceName) {
              setDeviceNameState(msg.deviceName);
              deviceNameRef.current = msg.deviceName;
              localStorage.setItem("nocturnus_device_name", msg.deviceName);
            }
          } else if (msg.type === "SESSION_LIST") {
            setSessions(msg.sessions || []);
          } else if (msg.type === "DEVICE_LIST") {
            setDevices(msg.devices || []);
          } else if (msg.type === "STATE_SYNC") {
            lastSeqRef.current = typeof msg.seq === "number" ? msg.seq : 0;
            setPlayInstanceId(msg.playInstanceId || null);
            setRemoteState({
              currentTrack: msg.currentTrack,
              currentTime: msg.currentTime ?? 0,
              isPlaying: !!msg.isPlaying,
              queue: msg.queue || [],
              repeatMode: msg.repeatMode,
              shuffleEnabled: msg.shuffleEnabled,
              fromDeviceId: msg.fromDeviceId,
              timestamp: msg.timestamp,
              seq: msg.seq,
              playInstanceId: msg.playInstanceId,
            });
          } else if (msg.type === "STATE_UPDATE") {
            if (typeof msg.seq === "number" && msg.seq < lastSeqRef.current) {
              return;
            }
            if (typeof msg.seq === "number") {
              lastSeqRef.current = msg.seq;
            }
            setPlayInstanceId(msg.playInstanceId || null);
            setRemoteState((prev) => ({
              currentTrack: msg.currentTrack,
              currentTime: msg.currentTime ?? 0,
              isPlaying: !!msg.isPlaying,
              queue: msg.queue || [],
              repeatMode: msg.repeatMode ?? prev?.repeatMode,
              shuffleEnabled:
                typeof msg.shuffleEnabled === "boolean"
                  ? msg.shuffleEnabled
                  : prev?.shuffleEnabled,
              fromDeviceId: msg.fromDeviceId,
              timestamp: msg.timestamp,
              seq: msg.seq,
              playInstanceId: msg.playInstanceId,
            }));
          } else if (msg.type === "QUEUE_UPDATE") {
            setRemoteState((prev) => ({
              currentTrack: prev?.currentTrack,
              currentTime: prev?.currentTime ?? 0,
              isPlaying: prev?.isPlaying ?? false,
              queue: msg.queue || [],
              repeatMode: prev?.repeatMode,
              shuffleEnabled: prev?.shuffleEnabled,
              fromDeviceId: msg.fromDeviceId,
              timestamp: msg.timestamp,
              seq: msg.seq,
              playInstanceId: prev?.playInstanceId,
            }));
          } else if (msg.type === "COMMAND") {
            if (typeof msg.playInstanceId === "string" && msg.playInstanceId) {
              setPlayInstanceId(msg.playInstanceId);
            }
            setLastCommand({
              action: msg.action,
              payload: msg.payload,
              timestamp:
                typeof msg.timestamp === "number" ? msg.timestamp : Date.now(),
            });
          } else if (msg.type === "LEFT_SESSION") {
            lastSeqRef.current = 0;
            setSessionId(null);
            setDevices([]);
            setRemoteState(null);
            setPlayInstanceId(null);
          } else if (msg.type === "ROLE_UPDATED") {
            setRoleState(msg.role);
            roleRef.current = msg.role;
          } else if (msg.type === "ERROR") {
            console.warn("[WsContext] Erro do servidor:", msg.message);
          }
        } catch (err) {
          console.error("[WsContext] Erro ao processar mensagem:", err);
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        wsRef.current = null;
        lastSeqRef.current = 0;
        if (!reconnectTimer.current) {
          reconnectTimer.current = window.setTimeout(() => {
            reconnectTimer.current = null;
            connectWs();
          }, 3000);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch (err) {
      console.warn("[WsContext] Falha ao conectar no WebSocket:", err);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      let info:
        | {
            clientDeviceId: string;
            defaultName: string;
            deviceType: "desktop" | "phone" | "web" | "tv";
          }
        | undefined;

      try {
        info = await window.electronAPI?.getDeviceInfo?.();
      } catch {
        // Fallback to browser identity
      }

      if (info?.clientDeviceId) {
        clientDeviceIdRef.current = info.clientDeviceId;
        deviceTypeRef.current = info.deviceType || "desktop";
      } else {
        clientDeviceIdRef.current = getOrCreateBrowserClientDeviceId();
        deviceTypeRef.current = "web";
      }

      const resolved =
        localStorage.getItem("nocturnus_device_name") ||
        info?.defaultName ||
        "Nocturnus Desktop";

      if (!cancelled) {
        deviceNameRef.current = resolved;
        setDeviceNameState(resolved);
        connectWs();
      }
    };

    init();

    const unsubscribeUrl = onApiBaseChanged(() => {
      if (reconnectTimer.current) {
        clearTimeout(reconnectTimer.current);
        reconnectTimer.current = null;
      }
      lastSeqRef.current = 0;
      setSessions([]);
      setDevices([]);
      setRemoteState(null);
      setPlayInstanceId(null);
      setWsConnected(false);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      connectWs();
    });

    return () => {
      cancelled = true;
      unsubscribeUrl();
      if (reconnectTimer.current) {
        clearTimeout(reconnectTimer.current);
        reconnectTimer.current = null;
      }
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  const refreshSessions = () => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "GET_SESSIONS" }));
    }
  };

  const startSession = (chosenRole?: "player" | "controller") => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    const r = chosenRole || roleRef.current;
    setRoleState(r);
    roleRef.current = r;
    wsRef.current.send(
      JSON.stringify({
        type: "START_SESSION",
        role: r,
        deviceName: deviceNameRef.current,
        userId: getStoredProfile()?.id || "",
        clientDeviceId: clientDeviceIdRef.current,
        deviceType: deviceTypeRef.current,
      }),
    );
  };

  const joinSession = (
    targetSessionId: string,
    chosenRole?: "player" | "controller",
  ) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    const r = chosenRole || roleRef.current;
    setRoleState(r);
    roleRef.current = r;
    wsRef.current.send(
      JSON.stringify({
        type: "JOIN_SESSION",
        sessionId: targetSessionId,
        role: r,
        deviceName: deviceNameRef.current,
        userId: getStoredProfile()?.id || "",
        clientDeviceId: clientDeviceIdRef.current,
        deviceType: deviceTypeRef.current,
      }),
    );
  };

  const leaveSession = () => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: "LEAVE_SESSION" }));
    lastSeqRef.current = 0;
    setSessionId(null);
    setDevices([]);
    setRemoteState(null);
  };

  const setRole = (newRole: "player" | "controller") => {
    setRoleState(newRole);
    roleRef.current = newRole;
    if (sessionId && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "SET_ROLE", role: newRole }));
    }
  };

  const sendCommand = (action: string, payload?: any) => {
    if (
      !wsRef.current ||
      wsRef.current.readyState !== WebSocket.OPEN ||
      !sessionId
    )
      return;
    wsRef.current.send(
      JSON.stringify({
        type: "COMMAND",
        action,
        payload,
        timestamp: Date.now(),
      }),
    );
  };

  const sendStateUpdate = (state: {
    currentTrack?: TrackState;
    currentTime: number;
    isPlaying: boolean;
    queue: string[];
    repeatMode?: RepeatMode;
    shuffleEnabled?: boolean;
  }) => {
    if (
      !wsRef.current ||
      wsRef.current.readyState !== WebSocket.OPEN ||
      !sessionId
    )
      return;
    if (roleRef.current !== "player") return;
    wsRef.current.send(
      JSON.stringify({
        type: "STATE_UPDATE",
        ...state,
        timestamp: Date.now(),
      }),
    );
  };

  return (
    <WsContext.Provider
      value={{
        wsConnected,
        deviceId,
        deviceName,
        setDeviceName,
        sessionId,
        role,
        sessions,
        devices,
        remoteState,
        deviceModalOpen,
        setDeviceModalOpen,
        startSession,
        joinSession,
        leaveSession,
        setRole,
        sendCommand,
        sendStateUpdate,
        refreshSessions,
        getServerNow,
        lastCommand,
        playInstanceId,
      }}
    >
      {children}
    </WsContext.Provider>
  );
}

export function useWs() {
  return useContext(WsContext);
}
