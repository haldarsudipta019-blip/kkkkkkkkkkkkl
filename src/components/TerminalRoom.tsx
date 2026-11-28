/**
 * NullState Safety Shield — Terminal Room View (`components/TerminalRoom.tsx`)
 *
 * Primary encrypted chatroom terminal with built-in client-side optimistic sanitization.
 * Enforces zero unredacted profanity in POOL: MINOR / under_18_protected.
 */

import React, { useCallback } from "react";
import { InnerRoomView } from "./InnerRoomView";
import { normalizeCanonicalText } from "../workers/relay";
import { Message, RoomConfig } from "../types";

export { normalizeCanonicalText };

export interface TerminalRoomProps {
  activeRoom: RoomConfig;
  roomMessages: Message[];
  myDna: string;
  nickname: string;
  gender: "boy" | "girl";
  isPro: boolean;
  isVip: boolean;
  roomConnectionStatus: string;
  onRetryConnection: () => void;
  onExitRoom: () => void;
  messageText: string;
  setMessageText: (val: string) => void;
  onSendMessage: (type: "text" | "image" | "audio", customText?: string, resolvedFileUrl?: string) => Promise<void>;
  onUserTyping: () => void;
  activeRoomTypers: string[];
  mediaCounter: number;
  isUploadCapReached: boolean;
  isUploadingPhoto: boolean;
  uploadingThumbnail: string | null;
  uploadPhotoError: string | null;
  failedPhotoData: { base64: string; extension: string } | null;
  onRetryPhotoUpload: () => void;
  onDismissPhotoError: () => void;
  onPhotoSelected: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isRecording: boolean;
  recordingSeconds: number;
  startAudioRecording: () => void;
  stopAudioRecording: () => void;
  replyTo: { id: string; sender: string; text: string } | null;
  setReplyTo: (val: { id: string; sender: string; text: string } | null) => void;
  revealedMediaIds: Set<string>;
  toggleRevealMedia: (id: string) => void;
  onCopyMessage: (id: string, text: string) => void;
  copiedMessageId: string | null;
  onDeleteMessage: (id: string) => void;
  pusherWarning?: string | null;
  onDismissPusherWarning?: () => void;
  onP2PFileSelected?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  p2pTransferState?: any;
  incomingP2POffer?: any;
  onAcceptP2POffer?: (transferId: string) => void;
  onDeclineP2POffer?: (transferId: string) => void;
  onCancelP2P?: () => void;
  onRetryP2P?: () => void;
  isStegoMode?: boolean;
  onToggleStegoMode?: () => void;
  onTriggerPanic?: () => void;
  clearance?: "18_unrestricted" | "under_18_protected" | null;
  onReportAndBlock?: () => Promise<void> | void;
}

export const TerminalRoom: React.FC<TerminalRoomProps> = (props) => {
  const isMinor =
    props.clearance === "under_18_protected" ||
    props.activeRoom?.pool === "under_18" ||
    (typeof window !== "undefined" && window.sessionStorage?.getItem("phantom_clearance") === "under_18_protected");

  /**
   * Intercept onSendMessage to ensure that for POOL: MINOR, text is sanitized
   * BEFORE passing it to the optimistic dispatch pipeline.
   */
  const handleSafeSendMessage = useCallback(
    async (type: "text" | "image" | "audio", customText?: string, resolvedFileUrl?: string) => {
      let textToSend = customText !== undefined ? customText : props.messageText;

      if (isMinor && type === "text") {
        textToSend = normalizeCanonicalText(textToSend);
        if (!textToSend.trim()) {
          props.setMessageText("");
          return;
        }
      }

      await props.onSendMessage(type, textToSend, resolvedFileUrl);
    },
    [isMinor, props]
  );

  return (
    <InnerRoomView
      {...props}
      onSendMessage={handleSafeSendMessage}
    />
  );
};

export default TerminalRoom;
