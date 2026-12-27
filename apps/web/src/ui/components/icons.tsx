interface IconProps {
  size?: number;
  class?: string;
}

function svgProps(size: number) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  } as const;
}

export function MicIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </svg>
  );
}

export function MicOffIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <line x1="2" x2="22" y1="2" y2="22" />
      <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
      <path d="M5 10v2a7 7 0 0 0 12 5" />
      <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
      <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </svg>
  );
}

export function VolumeIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" />
      <path d="M16 9a5 5 0 0 1 0 6" />
      <path d="M19.364 18.364a9 9 0 0 0 0-12.728" />
    </svg>
  );
}

export function DevicesIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M3 14h3v7H5a2 2 0 0 1-2-2v-5Z" />
      <path d="M21 14h-3v7h1a2 2 0 0 0 2-2v-5Z" />
      <path d="M3 14a9 9 0 0 1 18 0" />
    </svg>
  );
}

export function SpeakerIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M4 9h4l5-4v14l-5-4H4z" />
      <path d="M16.5 8.5a5 5 0 0 1 0 7" />
      <path d="M19 6a8.5 8.5 0 0 1 0 12" />
    </svg>
  );
}

export function ScanIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <path d="M3 12h18" />
    </svg>
  );
}

export function ShareIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <polyline points="16 6 12 2 8 6" />
      <line x1="12" x2="12" y1="2" y2="15" />
    </svg>
  );
}

export function CopyIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

export function LeaveIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M2.14 18.68a2 2 0 0 1 .4-2.2l2.6-3.4a2 2 0 0 1 2.7-.32l1.9 1.52a1.6 1.6 0 0 0 2-.05l4.4-3.7a1.6 1.6 0 0 0 .36-1.94l-1.1-2.44A2 2 0 0 0 12.66 6L7.5 7.4a2 2 0 0 0-1.28 1.44L5.2 13.5" />
      <line x1="3" x2="21" y1="3" y2="21" />
    </svg>
  );
}

export function CloseIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <line x1="18" x2="6" y1="6" y2="18" />
      <line x1="6" x2="18" y1="6" y2="18" />
    </svg>
  );
}

export function CheckIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export function CameraIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
      <rect x="2" y="6" width="14" height="12" rx="2" />
    </svg>
  );
}

export function CameraOffIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M10.66 6H14a2 2 0 0 1 2 2v2.5l5.248-3.062A.5.5 0 0 1 22 7.87v8.196" />
      <path d="M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  );
}

export function FlipCameraIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />
      <path d="M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5" />
      <circle cx="12" cy="12" r="3" />
      <path d="m18 22-3-3 3-3" />
      <path d="m6 2 3 3-3 3" />
    </svg>
  );
}

export function QrIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <rect width="5" height="5" x="3" y="3" rx="1" />
      <rect width="5" height="5" x="16" y="3" rx="1" />
      <rect width="5" height="5" x="3" y="16" rx="1" />
      <path d="M21 16h-3a2 2 0 0 0-2 2v3" />
      <path d="M21 21v.01" />
      <path d="M12 7v3a2 2 0 0 1-2 2H7" />
      <path d="M3 12h.01" />
      <path d="M12 3h.01" />
      <path d="M12 16v.01" />
      <path d="M16 12h1" />
      <path d="M21 12v.01" />
      <path d="M12 21v-1" />
    </svg>
  );
}

export function PipIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <rect width="18" height="14" x="3" y="5" rx="2" />
      <path d="M12 13h6v4h-6z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** HotMic brand mark — matches public/icon.svg. */
export function HotMicLogo({ size = 40, class: cls }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      class={cls}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="hm-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#1b2f4f" />
          <stop offset="1" stop-color="#0a1020" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="96" fill="url(#hm-g)" />
      <rect x="202" y="101" width="108" height="191" rx="54" fill="#2dd4bf" />
      <path
        d="M355 257 A100 100 0 0 1 157 257"
        fill="none"
        stroke="#2dd4bf"
        stroke-width="31"
        stroke-linecap="round"
      />
      <path
        d="M256 350 L256 388"
        stroke="#2dd4bf"
        stroke-width="33"
        stroke-linecap="round"
      />
      <path
        d="M205 392 L307 392"
        stroke="#2dd4bf"
        stroke-width="33"
        stroke-linecap="round"
      />
    </svg>
  );
}

export function MoreIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function FileIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
    </svg>
  );
}

export function FolderIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    </svg>
  );
}

export function DownloadIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M12 3v12" />
      <path d="m7 11 5 5 5-5" />
      <path d="M5 19h14" />
    </svg>
  );
}

export function SendFileIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="m10 13 2-2 2 2" />
      <path d="M12 11v6" />
    </svg>
  );
}

export function XIcon({ size = 24, class: cls }: IconProps) {
  return (
    <svg {...svgProps(size)} aria-hidden="true" class={cls}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}
