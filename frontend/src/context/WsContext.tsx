import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";
import { API_BASE, USER_ID } from "../api/client";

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
}

export interface DeviceInfo {
  deviceId: string;
  deviceName: string;
  role: "player" | "controller";
  userId: string;
  isLeader?: boolean;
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
  isLeader: boolean;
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
  }) => void;
  refreshSessions: () => void;
}

export const WsContext = createContext<WsContextType>({} as WsContextType);

function getInitialDeviceName(): string {
  const saved = localStorage.getItem("nocturnus_device_name");
  if (saved) return saved;
  const isMac = navigator.platform?.toUpperCase().indexOf("MAC") >= 0;
  const isLinux = navigator.platform?.toUpperCase().indexOf("LINUX") >= 0;
  if (isMac) return "Nocturnus Mac";
  if (isLinux) return "Nocturnus Linux";
  return "Nocturnus Desktop";
}

export function WsProvider({ children }: { children: ReactNode }) {
  const [wsConnected, setWsConnected] = useState(false);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [deviceName, setDeviceNameState] =
    useState<string>(getInitialDeviceName);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [role, setRoleState] = useState<"player" | "controller">("player");
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [remoteState, setRemoteState] = useState<PlaybackState | null>(null);
  const [isLeader, setIsLeader] = useState(false);
  const [deviceModalOpen, setDeviceModalOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);

  const setDeviceName = (name: string) => {
    setDeviceNameState(name);
    localStorage.setItem("nocturnus_device_name", name);
  };

  const connectWs = () => {
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const wsUrl = API_BASE.replace(/^http/, "ws") + "/ws";
    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: "GET_SESSIONS" }));
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === "INIT") {
            setDeviceId(msg.deviceId);
            setSessionId(msg.sessionId);
            if (msg.role) setRoleState(msg.role);
          } else if (msg.type === "SESSION_LIST") {
            setSessions(msg.sessions || []);
          } else if (msg.type === "DEVICE_LIST") {
            setDevices(msg.devices || []);
          } else if (msg.type === "STATE_SYNC" || msg.type === "STATE_UPDATE") {
            setRemoteState({
              currentTrack: msg.currentTrack,
              currentTime: msg.currentTime ?? 0,
              isPlaying: !!msg.isPlaying,
              queue: msg.queue || [],
            });
            if (msg.leaderId && deviceId) {
              setIsLeader(msg.leaderId === deviceId);
            }
          } else if (msg.type === "LEFT_SESSION") {
            setSessionId(null);
            setDevices([]);
            setRemoteState(null);
            setIsLeader(false);
          } else if (msg.type === "ROLE_UPDATED") {
            setRoleState(msg.role);
          }
        } catch (err) {
          console.error("[WsContext] Erro ao processar mensagem:", err);
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        wsRef.current = null;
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
    connectWs();
    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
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
    const r = chosenRole || role;
    setRoleState(r);
    wsRef.current.send(
      JSON.stringify({
        type: "START_SESSION",
        role: r,
        deviceName,
        userId: USER_ID,
      }),
    );
  };

  const joinSession = (
    targetSessionId: string,
    chosenRole?: "player" | "controller",
  ) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    const r = chosenRole || role;
    setRoleState(r);
    wsRef.current.send(
      JSON.stringify({
        type: "JOIN_SESSION",
        sessionId: targetSessionId,
        role: r,
        deviceName,
        userId: USER_ID,
      }),
    );
  };

  const leaveSession = () => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: "LEAVE_SESSION" }));
    setSessionId(null);
    setDevices([]);
    setRemoteState(null);
    setIsLeader(false);
  };

  const setRole = (newRole: "player" | "controller") => {
    setRoleState(newRole);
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
    wsRef.current.send(JSON.stringify({ type: "COMMAND", action, payload }));
  };

  const sendStateUpdate = (state: {
    currentTrack?: TrackState;
    currentTime: number;
    isPlaying: boolean;
    queue: string[];
  }) => {
    if (
      !wsRef.current ||
      wsRef.current.readyState !== WebSocket.OPEN ||
      !sessionId
    )
      return;
    if (role !== "player") return;
    wsRef.current.send(JSON.stringify({ type: "STATE_UPDATE", ...state }));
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
        isLeader,
        deviceModalOpen,
        setDeviceModalOpen,
        startSession,
        joinSession,
        leaveSession,
        setRole,
        sendCommand,
        sendStateUpdate,
        refreshSessions,
      }}
    >
      {children}
    </WsContext.Provider>
  );
}

export function useWs() {
  return useContext(WsContext);
}
