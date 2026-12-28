import {
  cameraFacing,
  cameraOn,
  localVideoStream,
  micLevel,
  muted,
  remoteVideoStreams,
  volumes,
} from "./media";
import { resetPip } from "./pip";
import {
  channelCode,
  errorMsg,
  isHost,
  pendingRestore,
  roster,
  selfId,
  signalingDown,
  speaking,
} from "./session";
import { transfers } from "./transfers";
import { inviteOpen, sheet, sheetPeerId } from "./ui";

export function resetSession(): void {
  roster.value = {};
  speaking.value = {};
  volumes.value = {};
  selfId.value = "";
  channelCode.value = "";
  isHost.value = false;
  muted.value = false;
  micLevel.value = 0;
  cameraOn.value = false;
  cameraFacing.value = "user";
  localVideoStream.value = null;
  remoteVideoStreams.value = {};
  transfers.value = {};
  sheetPeerId.value = null;
  inviteOpen.value = false;
  sheet.value = "none";
  errorMsg.value = null;
  signalingDown.value = false;
  pendingRestore.value = null;
  resetPip();
}
