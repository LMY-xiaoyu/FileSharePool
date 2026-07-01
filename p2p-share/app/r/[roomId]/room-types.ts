import type { PeerConnection, PeerInfo } from "@/types";
import type { useP2PManager } from "@/p2p-manager-fixed";

export interface RoomViewProps {
  roomId: string;
  p2p: ReturnType<typeof useP2PManager>;
  selectedPeer: string | null;
  setSelectedPeer: (peerId: string | null) => void;
  peerData: PeerInfo[];
  peerConnections: Map<string, PeerConnection>;
  copyRoomLink: () => void | Promise<void>;
  handleLeaveRoom: () => void;
  formatSpeed: (bytesPerSecond: number) => string;
}
