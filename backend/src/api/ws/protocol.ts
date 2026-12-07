export type DeviceType = "tv" | "phone" | "web" | "desktop";
export type RepeatMode = "off" | "all" | "one";

export type ClientMessage =
  | { type: "GET_SESSIONS"; userId?: string }
  | {
      type: "START_SESSION";
      role: "player" | "controller";
      deviceName: string;
      userId: string;
      lastState?: PlaybackState;
      clientDeviceId?: string;
      deviceType?: DeviceType;
    }
  | {
      type: "JOIN_SESSION";
      sessionId: string;
      role: "player" | "controller";
      deviceName: string;
      userId: string;
      clientDeviceId?: string;
      deviceType?: DeviceType;
    }
  | { type: "LEAVE_SESSION" }
  | { type: "SET_ROLE"; role: "player" | "controller" }
  | { type: "UPDATE_DEVICE_NAME"; deviceName: string }
  | { type: "COMMAND"; action: CommandAction; payload?: any; timestamp?: number }
  | {
      type: "STATE_UPDATE";
      currentTrack?: TrackState;
      currentTime: number;
      isPlaying: boolean;
      queue: string[];
      repeatMode?: RepeatMode;
      shuffleEnabled?: boolean;
      timestamp?: number;
    };

export type ServerMessage =
  | {
      type: "INIT";
      deviceId: string;
      sessionId: string;
      role: "player" | "controller";
      deviceName: string;
      clientDeviceId?: string;
      serverTime: number;
    }
  | { type: "SESSION_LIST"; sessions: SessionListItem[] }
  | {
      type: "STATE_SYNC";
      currentTrack?: TrackState;
      currentTime: number;
      isPlaying: boolean;
      queue: string[];
      repeatMode?: RepeatMode;
      shuffleEnabled?: boolean;
      timestamp: number;
      seq: number;
      playInstanceId?: string;
    }
  | {
      type: "COMMAND";
      action: CommandAction;
      payload?: any;
      fromDeviceId: string;
      timestamp?: number;
      playInstanceId?: string;
    }
  | {
      type: "STATE_UPDATE";
      currentTrack?: TrackState;
      currentTime: number;
      isPlaying: boolean;
      queue: string[];
      repeatMode?: RepeatMode;
      shuffleEnabled?: boolean;
      fromDeviceId: string;
      timestamp: number;
      seq: number;
      playInstanceId?: string;
    }
  | {
      type: "QUEUE_UPDATE";
      queue: string[];
      fromDeviceId: string;
      timestamp: number;
      seq: number;
    }
  | { type: "DEVICE_LIST"; devices: DeviceInfo[] }
  | { type: "LEFT_SESSION" }
  | { type: "ROLE_UPDATED"; role: "player" | "controller" }
  | { type: "ERROR"; message: string };

export type CommandAction =
  | "PLAY"
  | "PAUSE"
  | "SEEK"
  | "NEXT"
  | "PREV"
  | "ADD_TO_QUEUE"
  | "REMOVE_FROM_QUEUE"
  | "REORDER_QUEUE"
  | "SET_REPEAT"
  | "SET_SHUFFLE";

export interface PlaybackState {
  currentTrack?: TrackState;
  currentTime: number;
  isPlaying: boolean;
  queue: string[];
  repeatMode?: RepeatMode;
  shuffleEnabled?: boolean;
  timestamp?: number;
  seq?: number;
  playInstanceId?: string;
}

export interface TrackState {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  coverUrl?: string;
  duration: number;
}

export interface DeviceInfo {
  deviceId: string;
  deviceName: string;
  role: "player" | "controller";
  userId: string;
  deviceType?: DeviceType;
}

export interface SessionListItem {
  sessionId: string;
  ownerName: string;
  currentTrack?: TrackState;
  deviceCount: number;
  isPlaying?: boolean;
}
