import { Wait } from "testcontainers";
import { BaseContainer } from "./BaseContainer.js";

export class WebContainer extends BaseContainer {
  private distPath: string;
  private nginxConfPath: string;

  constructor(distPath: string, nginxConfPath: string) {
    super("nginx:alpine");
    this.distPath = distPath;
    this.nginxConfPath = nginxConfPath;
  }

  configure() {
    return this.container
      .withNetworkMode("host")
      .withCopyDirectoriesToContainer([
        { source: this.distPath, target: "/usr/share/nginx/html" },
      ])
      .withCopyFilesToContainer([
        {
          source: this.nginxConfPath,
          target: "/etc/nginx/conf.d/default.conf",
        },
      ])
      .withCommand([
        "sh",
        "-c",
        "apk add --no-cache openssl >/dev/null 2>&1 && " +
          "mkdir -p /etc/nginx/ssl && " +
          "openssl req -x509 -nodes -days 365 -newkey rsa:2048 " +
          "-keyout /etc/nginx/ssl/key.pem -out /etc/nginx/ssl/cert.pem " +
          "-subj '/CN=localhost' 2>/dev/null && " +
          "nginx -g 'daemon off;'",
      ])
      .withWaitStrategy(Wait.forListeningPorts());
  }
}
