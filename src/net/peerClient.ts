import { Peer } from "peerjs";
import { logger } from "../lib/logger";

type PeerCtorOptions = NonNullable<ConstructorParameters<typeof Peer>[1]>;

function baseOptions(): PeerCtorOptions {
  const ice = import.meta.env.VITE_ICE_URLS as string | undefined;
  const options: Record<string, unknown> = { debug: 1 };
  if (ice) {
    options.config = {
      iceServers: ice
        .split(",")
        .map((u) => u.trim())
        .filter(Boolean)
        .map((urls) => ({ urls })),
    };
  }
  return options as PeerCtorOptions;
}

/**
 * Create a Peer and resolve once it has an id from the broker.
 * Rejects with the PeerJS error (e.g. `unavailable-id` for a taken code).
 */
export function createPeer(id?: string): Promise<Peer> {
  return new Promise<Peer>((resolve, reject) => {
    const opts = baseOptions();
    const peer = id ? new Peer(id, opts) : new Peer(opts);

    const onOpen = () => {
      peer.off("error", onError);
      logger.info("peer open", peer.id);
      resolve(peer);
    };
    const onError = (err: { type?: string }) => {
      peer.off("open", onOpen);
      try {
        peer.destroy();
      } catch {
        /* ignore */
      }
      reject(err);
    };

    peer.on("open", onOpen);
    peer.on("error", onError);
  });
}
