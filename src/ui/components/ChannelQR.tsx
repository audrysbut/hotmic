import { useEffect, useState } from "preact/hooks";
import { logger } from "../../lib/logger";

interface Props {
  url: string;
}

/**
 * QR code for the join link. `qrcode` is lazy-loaded — it only ships in the
 * bundle chunk fetched after a channel actually exists.
 */
export function ChannelQR({ url }: Props) {
  const [svg, setSvg] = useState("");

  useEffect(() => {
    let alive = true;
    import("qrcode")
      .then((q) =>
        q.toString(url, {
          type: "svg",
          margin: 3,
          width: 240,
          color: { dark: "#0f172aff", light: "#ffffffff" },
        }),
      )
      .then((s) => {
        if (alive) setSvg(s);
      })
      .catch((err) => logger.warn("qr generation failed", err));
    return () => {
      alive = false;
    };
  }, [url]);

  return (
    <div class="mx-auto w-fit rounded-2xl bg-white p-4 shadow-lg">
      {svg ? (
        <div
          class="h-60 w-60 [&>svg]:h-full [&>svg]:w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div class="grid h-60 w-60 place-items-center text-xs text-slate-400">
          Generating…
        </div>
      )}
    </div>
  );
}
