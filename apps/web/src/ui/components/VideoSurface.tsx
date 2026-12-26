import { useEffect, useRef } from "preact/hooks";

interface Props {
  stream: MediaStream;
  muted: boolean;
  mirror: boolean;
  label: string;
}

export function VideoSurface({ stream, muted, mirror, label }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    void el.play().catch(() => {
      // Autoplay may be blocked until a gesture; the global unlock handler
      // retries on next interaction, and the stream is already attached.
    });
  }, [stream]);
  return (
    <video
      ref={ref}
      class={["h-full w-full object-cover", mirror ? "-scale-x-100" : ""].join(
        " ",
      )}
      autoplay
      playsInline
      muted={muted}
      aria-label={label}
    />
  );
}
