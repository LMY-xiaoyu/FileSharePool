"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { isValidRoomId } from "@/signaling";
import { clearP2PStorage, useP2PManager } from "@/p2p-manager-fixed";
import { hashForAnalytics, trackEvent } from "@/analytics";
import type { PeerConnection, PeerInfo } from "@/types";
import RoomDesktopView from "./RoomDesktopView";
import RoomMobileView from "./RoomMobileView";
import { useDeviceView } from "./useDeviceView";

export default function RoomController() {
  const params = useParams();
  const router = useRouter();
  const roomId = params.roomId as string;
  const view = useDeviceView();
  const p2p = useP2PManager(roomId);
  const [selectedPeer, setSelectedPeer] = useState<string | null>(null);
  const trackedRoomJoin = useRef(false);

  useEffect(() => {
    if (!isValidRoomId(roomId)) {
      router.push("/");
      return;
    }

    if (!trackedRoomJoin.current) {
      trackedRoomJoin.current = true;
      trackEvent("room_join", {
        roomIdHash: hashForAnalytics(roomId),
        source: "room_page",
      });
    }
  }, [roomId, router]);

  const formatSpeed = (bytesPerSecond: number): string => {
    if (bytesPerSecond < 1024) {
      return `${bytesPerSecond.toFixed(1)} B/s`;
    } else if (bytesPerSecond < 1024 * 1024) {
      return `${(bytesPerSecond / 1024).toFixed(1)} KB/s`;
    } else if (bytesPerSecond < 1024 * 1024 * 1024) {
      return `${(bytesPerSecond / (1024 * 1024)).toFixed(1)} MB/s`;
    }
    return `${(bytesPerSecond / (1024 * 1024 * 1024)).toFixed(1)} GB/s`;
  };

  const copyRoomLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("view");

    const isLocalhost =
      url.hostname === "localhost" || url.hostname === "127.0.0.1";

    if (isLocalhost) {
      try {
        const response = await fetch("/api/network", { cache: "no-store" });
        const data = await response.json();
        if (data?.host) {
          url.hostname = data.host;
        }
      } catch (error) {
        console.warn("Failed to resolve LAN address for room link:", error);
      }
    }

    const link = url.toString();
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(link).catch(() => {});
    }
  };

  const handleLeaveRoom = () => {
    clearP2PStorage();
    router.push("/");
  };

  const peerData = useMemo<PeerInfo[]>(() => {
    return p2p.peers.map((peerId) => ({
      id: peerId,
      isHost: false,
      joinedAt: Date.now(),
      nickname: p2p.peerNicknames?.get(peerId) || `用户${peerId.slice(0, 8)}`,
    }));
  }, [p2p.peers, p2p.peerNicknames]);

  const peerConnections = useMemo(() => {
    const next = new Map<string, PeerConnection>();
    p2p.connections.forEach((conn, peerId) => {
      const rtcState = conn.connection.connectionState;
      const dataChannelState = conn.dataChannel?.readyState;

      let state: PeerConnection["state"];
      if (rtcState === "connected" && dataChannelState === "open") {
        state = "connected";
      } else if (rtcState === "connecting" || rtcState === "new") {
        state = "connecting";
      } else if (rtcState === "failed" || rtcState === "closed") {
        state = "failed";
      } else {
        state = "connecting";
      }

      next.set(peerId, {
        id: peerId,
        connection: conn.connection,
        dataChannel: conn.dataChannel,
        state,
      });
    });
    return next;
  }, [p2p.connections]);

  if (!isValidRoomId(roomId)) {
    return null;
  }

  if (!view) {
    return (
      <div className="w-full max-w-md mx-auto bg-white rounded-xl shadow-sm p-4 text-sm text-gray-600">
        正在适配设备...
      </div>
    );
  }

  const props = {
    roomId,
    p2p,
    selectedPeer,
    setSelectedPeer,
    peerData,
    peerConnections,
    copyRoomLink,
    handleLeaveRoom,
    formatSpeed,
  };

  return view === "mobile" ? (
    <RoomMobileView {...props} />
  ) : (
    <RoomDesktopView {...props} />
  );
}
