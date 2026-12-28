import { GenericContainer, type StartedTestContainer } from "testcontainers";

export abstract class BaseContainer {
  protected container: GenericContainer;
  protected started: StartedTestContainer | null = null;

  constructor(imageName: string) {
    this.container = new GenericContainer(imageName);
  }

  abstract configure(): GenericContainer;

  async start(): Promise<void> {
    this.container = this.configure().withLabels({ "hotmic.e2e": "true" });
    this.started = await this.container.start();
  }

  async stop(): Promise<void> {
    if (this.started) {
      await this.started.stop();
      this.started = null;
    }
  }

  async exec(command: string[]): Promise<{ exitCode: number; output: string }> {
    if (!this.started) throw new Error("Container not started");
    const result = await this.started.exec(command);
    return { exitCode: result.exitCode, output: result.output };
  }
}
