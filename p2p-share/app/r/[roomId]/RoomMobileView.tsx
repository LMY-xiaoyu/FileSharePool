"use client";

import { useState } from "react";
import FileSelector from "@/components/FileSelector";
import FilePool from "@/components/FilePool";
import PeerList from "@/components/PeerList";
import UserInfoCard from "@/components/UserInfoCard";
import type { RoomViewProps } from "./room-types";
import TransferProgressPanel from "./TransferProgressPanel";

type MobileTab = "files" | "peers";

export default function RoomMobileView({
  roomId,
  p2p,
  selectedPeer,
  setSelectedPeer,
  peerData,
  peerConnections,
  copyRoomLink,
  handleLeaveRoom,
  formatSpeed,
}: RoomViewProps) {
  const [activeTab, setActiveTab] = useState<MobileTab>("files");

  return (
    <div className="w-full max-w-none mx-auto px-0 space-y-3 pb-24">
      <header className="bg-white rounded-xl shadow-sm p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-gray-500">房间</p>
            <h1 className="text-lg font-bold text-gray-900 break-all">
              {roomId}
            </h1>
          </div>
          <div
            className={`px-2.5 py-1 rounded-full text-xs font-medium flex-shrink-0 ${
              p2p.isConnected
                ? "bg-green-100 text-green-800"
                : "bg-red-100 text-red-800"
            }`}
          >
            {p2p.isConnected ? "已连接" : "未连接"}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={copyRoomLink}
            className="min-h-10 px-3 py-2 bg-blue-100 text-blue-700 rounded-lg flex items-center justify-center gap-2 text-sm"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
            <span>复制链接</span>
          </button>
          <button
            onClick={handleLeaveRoom}
            className="min-h-10 px-3 py-2 bg-gray-100 text-gray-700 rounded-lg flex items-center justify-center gap-2 text-sm"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span>离开</span>
          </button>
        </div>

        <div className="mt-3 border-t pt-3 text-xs text-gray-600 flex items-center justify-between">
          <span>{p2p.peers.length} 位同伴</span>
          {selectedPeer && (
            <button
              onClick={() => setSelectedPeer(null)}
              className="text-blue-600"
            >
              显示全部文件
            </button>
          )}
        </div>

        {p2p.error && (
          <div className="mt-3 text-xs text-red-700 bg-red-50 rounded-lg p-2 break-all">
            {p2p.error}
          </div>
        )}
      </header>

      {activeTab === "files" ? (
        <main className="space-y-3">
          <FileSelector roomId={roomId} onFileSelected={p2p.addFileToPool} />
          <FilePool
            filePool={p2p.filePool}
            currentUserId={p2p.socket?.id || ""}
            onDownloadFile={p2p.downloadFile}
            onRemoveFile={p2p.removeFileFromPool}
            selectedPeer={selectedPeer}
            peerNicknames={p2p.peerNicknames || new Map()}
            connectionStates={p2p.connectionStates}
            compact
          />
          <TransferProgressPanel
            transferProgress={p2p.transferProgress}
            formatSpeed={formatSpeed}
            compact
            onClear={p2p.clearTransferProgress}
          />
        </main>
      ) : (
        <main className="space-y-3">
          <UserInfoCard user={p2p.user} onSetNickname={p2p.setNickname} />
          <PeerList
            peers={peerData}
            connections={peerConnections}
            transferProgress={p2p.transferProgress}
            socket={p2p.socket}
            hostEta={p2p.hostEtaPredictors}
            selectedPeer={selectedPeer}
            onSelectPeer={(peerId) => {
              setSelectedPeer(peerId);
              if (peerId) setActiveTab("files");
            }}
            peerNicknames={p2p.peerNicknames || new Map()}
          />
        </main>
      )}

      <nav className="fixed left-0 right-0 bottom-0 z-40 bg-white border-t border-gray-200 px-3 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
        <div className="grid grid-cols-2 gap-2 max-w-md mx-auto">
          <button
            onClick={() => setActiveTab("files")}
            className={`min-h-11 rounded-lg text-sm font-medium flex items-center justify-center gap-2 ${
              activeTab === "files"
                ? "bg-blue-600 text-white"
                : "bg-gray-100 text-gray-700"
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <span>文件</span>
          </button>
          <button
            onClick={() => setActiveTab("peers")}
            className={`min-h-11 rounded-lg text-sm font-medium flex items-center justify-center gap-2 ${
              activeTab === "peers"
                ? "bg-blue-600 text-white"
                : "bg-gray-100 text-gray-700"
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span>同伴</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
