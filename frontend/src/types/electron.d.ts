declare global {
  interface Window {
    electronAPI: {
      minimize: () => void;
      toggleMaximize: () => void;
      close: () => void;
      isMaximized: () => Promise<boolean>;
      getDeviceInfo?: () => Promise<{
        clientDeviceId: string;
        defaultName: string;
        deviceType: "desktop" | "phone" | "web" | "tv";
      }>;
      onMaximize: (cb: (...args: any[]) => void) => void;
      onUnmaximize: (cb: (...args: any[]) => void) => void;
      removeAllWindowListeners: () => void;
      updateMediaState?: (state: {
        trackId?: string;
        title?: string;
        artist?: string;
        album?: string;
        artworkUrl?: string;
        duration?: number;
        playbackStatus: "Playing" | "Paused" | "Stopped";
        canGoNext: boolean;
        canGoPrevious: boolean;
      }) => void;
      onMediaCommand?: (
        cb: (cmd: {
          type:
            | "play"
            | "pause"
            | "playpause"
            | "stop"
            | "next"
            | "previous"
            | "seekBy"
            | "seekTo";
          offsetSeconds?: number;
          positionSeconds?: number;
        }) => void,
      ) => () => void;
    };
  }
}

export {};
