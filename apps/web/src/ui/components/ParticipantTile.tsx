import { useEffect, useRef, useState } from "preact/hooks";
import { flipLocalCamera } from "../../session";
import {
  cameraFacing,
  cameraOn,
  localVideoStream,
  remoteVideoStreams,
  selfId,
  speaking,
} from "../../state/store";
import type { Participant } from "../../state/types";
import { FlipCameraIcon, MicOffIcon } from "./icons";
import { SpeakingRing } from "./SpeakingRing";

interface Props {
  p: Participant;
  /** Host-only: render the kick control (never offered for yourself). */
  canKick?: boolean;
  onKick?: () => void;
}

function VideoSurface({
  stream,
  muted,
  mirror,
  label,
}: {
  stream: MediaStream;
  muted: boolean;
  mirror: boolean;
  label: string;
}) {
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
      class={[
        "h-full w-full object-cover",
        mirror ? "-scale-x-100" : "",
      ].join(" ")}
      autoplay
      playsInline
      muted={muted}
      aria-label={label}
    />
  );
}

/**
 * Participant tile. Renders live camera video when the participant is sharing,
 * otherwise the avatar. Hosts get a small ✕ (top-right) with two-tap confirm.
 */
export function ParticipantTile({ p, canKick, onKick }: Props) {
  const [confirmKick, setConfirmKick] = useState(false);
  const [flipping, setFlipping] = useState(false);
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onKickTap = () => {
    if (!onKick) return;
    if (!confirmKick) {
      setConfirmKick(true);
      timer.current = window.setTimeout(() => setConfirmKick(false), 2500);
      return;
    }
    window.clearTimeout(timer.current);
    setConfirmKick(false);
    onKick();
  };

  const isSelf = p.id === selfId.value;
  const online = p.online !== false;
  const talking = speaking.value[p.id] ?? false;
  const selfVideo = isSelf && cameraOn.value ? localVideoStream.value : null;
  const remoteVideo = !isSelf ? remoteVideoStreams.value[p.id] ?? null : null;
  const videoStream = isSelf ? selfVideo : remoteVideo;
  const hasVideo = !!videoStream;
  const mirror = isSelf && cameraFacing.value === "user";
  const initials =
    p.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?";

  const status = !online
    ? "offline"
    : p.muted
      ? "muted"
      : talking
        ? "speaking"
        : "listening";

  const onFlip = async () => {
    if (flipping) return;
    setFlipping(true);
    try {
      await flipLocalCamera();
    } finally {
      setFlipping(false);
    }
  };

  return (
    <div
      class={[
        "relative flex flex-col items-center gap-2 rounded-2xl border border-line bg-panel transition-opacity",
        hasVideo ? "h-full min-h-0 overflow-hidden p-0" : "p-4",
        online ? "" : "opacity-50",
      ].join(" ")}
    >
      {canKick && (
        <button
          type="button"
          aria-label={confirmKick ? `Confirm kick ${p.name}` : `Kick ${p.name}`}
          onClick={onKickTap}
          class={[
            "absolute right-2 top-2 z-20 grid h-7 place-items-center rounded-full border px-2 text-[11px] font-semibold leading-none active:scale-95",
            confirmKick
              ? "border-danger bg-danger text-white"
              : "border-line bg-panel-2/90 text-slate-300 backdrop-blur",
          ].join(" ")}
        >
          {confirmKick ? "Kick?" : "✕"}
        </button>
      )}

      {hasVideo ? (
        <div class="relative flex h-full min-h-0 w-full flex-col">
          <div class="relative min-h-0 flex-1 bg-slate-950">
            <VideoSurface
              stream={videoStream}
              muted={isSelf}
              mirror={mirror}
              label={`${isSelf ? "Your" : p.name + "'s"} camera`}
            />
          </div>

          {/* Top-left status badges */}
          <div class="pointer-events-none absolute left-2 top-2 z-10 flex items-center gap-1.5">
            {talking && !p.muted && online && (
              <span class="rounded-full bg-accent/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-950">
                Speaking
              </span>
            )}
          </div>

          {/* Flip camera (self only, while sharing). */}
          {isSelf && (
            <button
              type="button"
              aria-label="Switch camera"
              disabled={flipping}
              onClick={() => void onFlip()}
              class="absolute bottom-12 right-2 z-20 grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-black/45 text-white backdrop-blur active:scale-95 disabled:opacity-50"
            >
              <FlipCameraIcon size={18} />
            </button>
          )}

          {/* Bottom name bar */}
          <div class="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3 pb-2.5 pt-8">
            {p.muted && online && (
              <span class="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-danger text-white">
                <MicOffIcon size={12} />
              </span>
            )}
            <span class="min-w-0 flex-1 truncate text-sm font-medium text-white">
              {isSelf ? `${p.name} (you)` : p.name}
            </span>
            <span
              class={[
                "shrink-0 text-[10px] font-medium uppercase tracking-wide",
                !online
                  ? "text-slate-400"
                  : p.muted
                    ? "text-red-300"
                    : talking
                      ? "text-emerald-300"
                      : "text-slate-300",
              ].join(" ")}
            >
              {status}
            </span>
          </div>
        </div>
      ) : (
        <>
          <div class="relative">
            <SpeakingRing active={talking && !p.muted && online}>
              {initials}
            </SpeakingRing>
            {p.muted && online && (
              <span class="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border-2 border-panel bg-danger text-white">
                <MicOffIcon size={14} />
              </span>
            )}
          </div>
          <span class="max-w-full truncate text-sm font-medium">
            {isSelf ? `${p.name} (you)` : p.name}
          </span>
          <span
            class={[
              "text-[11px] font-medium uppercase tracking-wide",
              !online
                ? "text-slate-600"
                : p.muted
                  ? "text-danger"
                  : talking
                    ? "text-accent"
                    : "text-slate-500",
            ].join(" ")}
          >
            {status}
          </span>
        </>
      )}
    </div>
  );
}
