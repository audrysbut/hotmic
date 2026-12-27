import { useRef } from "preact/hooks";
import { canPickFolderNative, pickFolderNative } from "../../lib/bridge";
import { kickParticipant } from "../../session";
import {
  isHost,
  roster,
  selfId,
  sheet,
  sheetPeerId,
  toast,
} from "../../state/store";
import { offerFiles, offerNativeFolder } from "../../transfer/transferManager";
import { FileIcon, FolderIcon } from "./icons";
import { Sheet } from "./Sheet";

export function ParticipantActionsSheet() {
  const peerId = sheetPeerId.value;
  const peer = peerId ? roster.value[peerId] : null;
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const close = () => {
    sheet.value = "none";
    sheetPeerId.value = null;
  };

  if (!peerId || !peer) {
    return (
      <Sheet title="Participant" onClose={close}>
        <p class="text-sm text-slate-400">
          This participant is no longer here.
        </p>
      </Sheet>
    );
  }

  const isSelf = peerId === selfId.value;
  const canKick = isHost.value && !isSelf;
  const canSend = !isSelf && peer.online !== false;

  const pickFiles = () => {
    if (!canSend) {
      toast("That person is not connected.");
      return;
    }
    filesInput.current?.click();
  };

  const pickFolder = async () => {
    if (!canSend) {
      toast("That person is not connected.");
      return;
    }
    if (canPickFolderNative()) {
      try {
        const pick = await pickFolderNative();
        if (pick.files.length === 0) {
          toast("No files found in the selected folder.");
          return;
        }
        offerNativeFolder(peerId, pick.requestId, pick.rootName, pick.files);
        close();
        sheet.value = "transfers";
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not pick folder.";
        if (!/cancel/i.test(msg)) toast(msg);
      }
      return;
    }
    folderInput.current?.click();
  };

  const onFiles = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length === 0) return;
    offerFiles(peerId, files);
    close();
    sheet.value = "transfers";
  };

  const onKick = () => {
    kickParticipant(peerId);
    close();
  };

  return (
    <Sheet title={isSelf ? `${peer.name} (you)` : peer.name} onClose={close}>
      <div class="space-y-2">
        {!isSelf && (
          <>
            <button
              type="button"
              onClick={pickFiles}
              disabled={!canSend}
              class="flex w-full items-center gap-3 rounded-2xl border border-line bg-panel-2/60 px-4 py-3 text-left active:scale-[0.99] disabled:opacity-40"
            >
              <span class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
                <FileIcon size={20} />
              </span>
              <div>
                <div class="text-sm font-semibold text-slate-100">
                  Send files
                </div>
                <div class="mt-0.5 text-[11px] text-slate-500">
                  Pick one or more files to send directly
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => void pickFolder()}
              disabled={!canSend}
              class="flex w-full items-center gap-3 rounded-2xl border border-line bg-panel-2/60 px-4 py-3 text-left active:scale-[0.99] disabled:opacity-40"
            >
              <span class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
                <FolderIcon size={20} />
              </span>
              <div>
                <div class="text-sm font-semibold text-slate-100">
                  Send folder
                </div>
                <div class="mt-0.5 text-[11px] text-slate-500">
                  Pick a folder (sent with its structure)
                </div>
              </div>
            </button>

            {!canSend && (
              <p class="px-1 pt-1 text-xs text-slate-500">
                This person is offline. Reconnect first to send files.
              </p>
            )}
          </>
        )}

        {canKick && (
          <>
            <div class="h-px bg-line" />
            <button
              type="button"
              onClick={onKick}
              class="flex w-full items-center gap-3 rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-left text-danger active:scale-[0.99]"
            >
              <span class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-danger/15 text-danger">
                <span class="text-lg leading-none">×</span>
              </span>
              <div>
                <div class="text-sm font-semibold">Remove from channel</div>
                <div class="mt-0.5 text-[11px] text-danger/80">
                  Disconnect this person from the channel
                </div>
              </div>
            </button>
          </>
        )}

        {isSelf && (
          <p class="text-sm text-slate-400">
            This is you. Use the controls below to mute, share camera, or leave.
          </p>
        )}

        <input
          ref={filesInput}
          type="file"
          multiple
          class="hidden"
          onChange={onFiles}
        />
        <input
          ref={folderInput}
          type="file"
          multiple
          class="hidden"
          // @ts-expect-error - non-standard but widely supported
          webkitdirectory=""
          directory=""
          onChange={onFiles}
        />
      </div>
    </Sheet>
  );
}
