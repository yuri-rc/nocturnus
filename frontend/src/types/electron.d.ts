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
    };
  }
}

export {};
