let ctx: AudioContext | null = null;

/** Shared AudioContext — created lazily, resumed on user gestures. */
export function getAudioContext(): AudioContext {
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) throw new Error("Web Audio is not supported in this browser");
    ctx = new Ctor();
  }
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

export async function resumeAudioContext(): Promise<void> {
  const audio = getAudioContext();
  if (audio.state !== "running") {
    try {
      await audio.resume();
    } catch {
      /* needs another gesture */
    }
  }
}

const SPEAK_ON = 0.03;
const SPEAK_OFF = 0.018;
const ATTACK_MS = 60;
const RELEASE_MS = 300;

/**
 * RMS voice-activity detection over a MediaStream with hysteresis
 * (fast attack, slow release) so the speaking ring doesn't flicker.
 */
export class VoiceActivityMonitor {
  private analyser: AnalyserNode;
  private source: MediaStreamAudioSourceNode;
  private buf: Uint8Array<ArrayBuffer>;
  private raf = 0;
  private running = false;
  private speaking = false;
  private loudSince = 0;
  private quietSince = 0;
  private lastLevelAt = 0;

  constructor(
    stream: MediaStream,
    private onChange: (speaking: boolean) => void,
    private onLevel?: (level: number) => void,
  ) {
    const audio = getAudioContext();
    this.analyser = audio.createAnalyser();
    this.analyser.fftSize = 1024;
    this.source = audio.createMediaStreamSource(stream);
    this.source.connect(this.analyser);
    this.buf = new Uint8Array(this.analyser.fftSize);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.raf = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    try {
      this.source.disconnect();
      this.analyser.disconnect();
    } catch {
      /* already detached */
    }
    if (this.speaking) {
      this.speaking = false;
      this.onChange(false);
    }
  }

  private tick = (): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);

    this.analyser.getByteTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const v = ((this.buf[i] ?? 128) - 128) / 128;
      sum += v * v;
    }
    const level = Math.sqrt(sum / this.buf.length);
    const now = performance.now();

    // Throttled level meter updates (~15 fps) for the device sheet.
    if (this.onLevel && now - this.lastLevelAt > 66) {
      this.lastLevelAt = now;
      this.onLevel(level);
    }

    if (!this.speaking) {
      if (level >= SPEAK_ON) {
        if (!this.loudSince) this.loudSince = now;
        if (now - this.loudSince >= ATTACK_MS) {
          this.speaking = true;
          this.quietSince = 0;
          this.onChange(true);
        }
      } else {
        this.loudSince = 0;
      }
    } else if (level < SPEAK_OFF) {
      if (!this.quietSince) this.quietSince = now;
      if (now - this.quietSince >= RELEASE_MS) {
        this.speaking = false;
        this.loudSince = 0;
        this.onChange(false);
      }
    } else {
      this.quietSince = 0;
    }
  };
}
