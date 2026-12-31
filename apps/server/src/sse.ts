import type { WorkspaceEvent } from "@riverrun/shared";

type Listener = (event: WorkspaceEvent) => void;

export class EventBus {
  private readonly listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: Omit<WorkspaceEvent, "timestamp">): void {
    const full: WorkspaceEvent = {
      ...event,
      timestamp: new Date().toISOString(),
    };
    for (const listener of this.listeners) {
      listener(full);
    }
  }
}
