import { Wait } from "testcontainers";
import { BaseContainer } from "./BaseContainer.js";

export class PeerJsContainer extends BaseContainer {
  constructor() {
    super("node:20-alpine");
  }

  configure() {
    return this.container
      .withNetworkMode("host")
      .withCommand([
        "sh",
        "-c",
        "npx --yes peer@1.0.2 --port 9000 --path /peerjs --allow_discovery",
      ])
      .withWaitStrategy(Wait.forListeningPorts());
  }
}
