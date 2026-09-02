declare global {
  interface Window {
    electronAPI: {
      minimize: () => void;
      toggleMaximize: () => void;
      close: () => void;
      isMaximized: () => Promise<boolean>;
      onMaximize: (cb: (...args: any[]) => void) => void;
      onUnmaximize: (cb: (...args: any[]) => void) => void;
      removeAllWindowListeners: () => void;
    };
  }
}

export {};
