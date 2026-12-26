export function standardPipSupported(): boolean {
  if (typeof document === "undefined") return false;
  const doc = document as Document & {
    pictureInPictureEnabled?: boolean;
  };
  if (doc.pictureInPictureEnabled) return true;
  // Safari fallback (older WebKit).
  if (typeof document.createElement !== "function") return false;
  const video = document.createElement("video") as HTMLVideoElement & {
    webkitSupportsPresentationMode?: (mode: string) => boolean;
  };
  return typeof video.webkitSupportsPresentationMode === "function";
}

export function documentPipSupported(): boolean {
  const w = window as Window & {
    documentPictureInPicture?: { requestWindow?: unknown };
  };
  return typeof w.documentPictureInPicture?.requestWindow === "function";
}

export function pipSupported(): boolean {
  return documentPipSupported() || standardPipSupported();
}

export function isInPip(video?: HTMLVideoElement | null): boolean {
  const doc = document as Document & {
    pictureInPictureElement?: Element | null;
  };
  if (doc.pictureInPictureElement) {
    return !video || doc.pictureInPictureElement === video;
  }
  // Safari fallback.
  const v = video as
    | (HTMLVideoElement & { webkitPresentationMode?: string })
    | null
    | undefined;
  return v?.webkitPresentationMode === "picture-in-picture";
}

export async function enterStandardPip(video: HTMLVideoElement): Promise<void> {
  if (isInPip(video)) return;
  const anyVideo = video as HTMLVideoElement & {
    requestPictureInPicture?: () => Promise<unknown>;
    webkitSetPresentationMode?: (mode: string) => Promise<void> | void;
    webkitSupportsPresentationMode?: (mode: string) => boolean;
  };
  if (typeof anyVideo.requestPictureInPicture === "function") {
    await anyVideo.requestPictureInPicture();
    return;
  }
  if (
    typeof anyVideo.webkitSetPresentationMode === "function" &&
    anyVideo.webkitSupportsPresentationMode?.("picture-in-picture")
  ) {
    await anyVideo.webkitSetPresentationMode("picture-in-picture");
    return;
  }
  throw new Error("Picture-in-Picture is not supported.");
}

export async function exitStandardPip(
  video?: HTMLVideoElement | null,
): Promise<void> {
  const doc = document as Document & {
    pictureInPictureElement?: Element | null;
    exitPictureInPicture?: () => Promise<void>;
  };
  if (doc.pictureInPictureElement) {
    await doc.exitPictureInPicture?.();
    return;
  }
  const anyVideo = video as
    | (HTMLVideoElement & {
        webkitPresentationMode?: string;
        webkitSetPresentationMode?: (mode: string) => Promise<void> | void;
      })
    | null
    | undefined;
  if (anyVideo?.webkitPresentationMode === "picture-in-picture") {
    await anyVideo.webkitSetPresentationMode?.("inline");
  }
}
