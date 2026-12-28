import {
  Peer,
  type PeerError,
  type PeerErrorType,
  type PeerOptions,
} from "peerjs";
import { logger } from "../lib/logger";
import { parseIceServers } from "./iceServers";

function baseOptions(): PeerOptions {
  const ice: string | undefined = import.meta.env.VITE_ICE_URLS;
  const envHost = import.meta.env.VITE_PEERJS_HOST;
  let host: string | undefined;
  if (envHost === "same-origin") {
    host = location.hostname;
  } else if (envHost && envHost.length > 0) {
    host = envHost;
  } else {
    // Default: use PeerJS public broker
    host = undefined;
  }
  const port: string | undefined = import.meta.env.VITE_PEERJS_PORT;
  const path: string | undefined = import.meta.env.VITE_PEERJS_PATH;
  const secure: string | undefined =
    envHost === "same-origin"
      ? location.protocol === "https:"
        ? "true"
        : "false"
      : import.meta.env.VITE_PEERJS_SECURE;

  const options: PeerOptions = { debug: 1 };
  if (host) {
    options.host = host;
    const defaultPort =
      envHost === "same-origin" && location.port
        ? Number(location.port)
        : location.protocol === "https:"
          ? 443
          : 80;
    options.port = port ? Number(port) : defaultPort;
    options.path = path || "/peerjs";
    options.secure = secure !== "false";
  }
  if (ice) {
    options.config = {
      iceServers: parseIceServers(ice),
    };
  }
  return options;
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
    const onError = (err: PeerError<`${PeerErrorType}`>) => {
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
