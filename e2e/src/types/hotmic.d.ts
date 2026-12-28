interface HotmicStateSnapshot {
  phase?: string;
  code?: string;
  roster?: Record<string, { name?: string }>;
  transfers?: Record<string, { status?: string }>;
}

interface Window {
  __hotmic?: {
    state?: HotmicStateSnapshot;
    peer?: unknown;
  };
}
