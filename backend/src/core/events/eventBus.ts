export interface DomainEvents {
  "artist:library-ready": {
    artistId: string;
    artistName: string;
  };
  "track:ingested": {
    jobId: string;
    jobType: "download" | "radio";
    trackId: string;
    albumId: string;
    artistId: string;
    isRadioJob: boolean;
    existingTrackOrigin?: string;
    releaseId?: string;
    weeklyDiscoveryId?: string;
  };
  "job:failed": {
    jobId: string;
    jobType: "download" | "radio";
    error: string;
  };
}

export type DomainEventListener<K extends keyof DomainEvents> = (
  payload: DomainEvents[K],
) => void | Promise<void>;

export class DomainEventBus {
  private listeners = new Map<
    keyof DomainEvents,
    Set<DomainEventListener<any>>
  >();

  on<K extends keyof DomainEvents>(
    event: K,
    listener: DomainEventListener<K>,
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return () => {
      this.off(event, listener);
    };
  }

  off<K extends keyof DomainEvents>(
    event: K,
    listener: DomainEventListener<K>,
  ): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) {
      this.listeners.delete(event);
    }
  }

  emit<K extends keyof DomainEvents>(
    event: K,
    payload: DomainEvents[K],
  ): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;

    for (const listener of Array.from(set)) {
      try {
        const result = listener(payload);
        if (
          result &&
          typeof (result as Promise<void>).catch === "function"
        ) {
          (result as Promise<void>).catch((err) => {
            console.warn(
              `[eventBus] Listener failed for ${String(event)}:`,
              err,
            );
          });
        }
      } catch (err) {
        console.warn(
          `[eventBus] Listener failed for ${String(event)}:`,
          err,
        );
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

export const domainEventBus = new DomainEventBus();
