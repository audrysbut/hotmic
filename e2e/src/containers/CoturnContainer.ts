import { Wait } from "testcontainers";
import { BaseContainer } from "./BaseContainer.js";

export class CoturnContainer extends BaseContainer {
  constructor() {
    super("coturn/coturn");
  }

  configure() {
    return this.container
      .withNetworkMode("host")
      .withCommand([
        "--listening-port=3478",
        "--fingerprint",
        "--lt-cred-mech",
        "--user=hotmic:testpass",
        "--realm=hotmic.test",
        "--no-multicast-peers",
        "--no-tlsv1",
        "--min-port=49160",
        "--max-port=49200",
      ])
      .withWaitStrategy(Wait.forListeningPorts());
  }
}
