"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { isValidRoomId } from "@/signaling";
import { useP2PManager, clearP2PStorage } from "@/p2p-manager-fixed";
import FileSelector from "@/components/FileSelector";
import PeerList from "@/components/PeerList";
import MetadataDialog from "@/components/MetadataDialog";
import FilePool from "@/components/FilePool";
import UserInfoCard from "@/components/UserInfoCard";

export default function RoomPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = params.roomId as string;

  const p2p = useP2PManager(roomId);
  const [selectedPeer, setSelectedPeer] = useState<string | null>(null);

  // Validate room ID
  useEffect(() => {
    if (!isValidRoomId(roomId)) {
      router.push("/");
      return;
    }
  }, [roomId, router]);

  const copyRoomLink = () => {
    const url = window.location.href;
    navigator.clipboard.writeText(url);
    // You could add a toast notification here
  };

  const handleLeaveRoom = () => {
    // Clear P2P storage
    clearP2PStorage();
    router.push("/");
  };

  if (!isValidRoomId(roomId)) {
    return null; // Will redirect in useEffect
  }

  // Create peer data with connection status for PeerList component
  const peerData = p2p.peers.map((peerId) => ({
    id: peerId,
    isHost: false,
    joinedAt: Date.now(),
    nickname: p2p.peerNicknames?.get(peerId) || `用户${peerId.slice(0, 8)}`,
  }));

  // Convert P2PConnection map to PeerConnection map for PeerList component
  const peerConnections = new Map();
  p2p.connections.forEach((conn, peerId) => {
    const rtcState = conn.connection.connectionState;
    const dataChannelState = conn.dataChannel?.readyState;

    let state: "connecting" | "connected" | "disconnected" | "failed";
    if (rtcState === "connected" && dataChannelState === "open") {
      state = "connected";
    } else if (rtcState === "connecting" || rtcState === "new") {
      state = "connecting";
    } else if (rtcState === "failed" || rtcState === "closed") {
      state = "failed";
    } else {
      state = "connecting";
    }

    peerConnections.set(peerId, {
      id: peerId,
      connection: conn.connection,
      dataChannel: conn.dataChannel,
      state,
    });
  });

  return (
    <div className="max-w-sm mx-auto sm:max-w-2xl lg:max-w-4xl xl:max-w-6xl 2xl:max-w-7xl px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
      {/* Room Header */}
      <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6 lg:p-8">
        <div className="flex flex-col space-y-4 sm:flex-row sm:items-center sm:justify-between sm:space-y-0 mb-4">
          <div className="flex-1">
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-900 break-all">
              房间：{roomId}
            </h1>
            <p className="text-sm sm:text-base text-gray-600 mt-1">
              所有用户都可以上传文件
            </p>
          </div>
          
          {/* Mobile Controls - Stacked */}
          <div className="flex flex-col space-y-2 sm:hidden w-full">
            <div className="flex items-center space-x-2">
              <button
                onClick={copyRoomLink}
                className="flex-1 px-3 py-2 bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200 transition-colors duration-200 flex items-center justify-center space-x-2 text-sm"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                  />
                </svg>
                <span>复制链接</span>
              </button>
              <button
                onClick={handleLeaveRoom}
                className="flex-1 px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors duration-200 flex items-center justify-center space-x-2 text-sm"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                  />
                  </svg>
                <span>离开</span>
              </button>
            </div>
            <div className="flex justify-center">
              <div
                className={`px-3 py-1 rounded-full text-sm font-medium ${
                  p2p.isConnected
                    ? "bg-green-100 text-green-800"
                    : "bg-red-100 text-red-800"
                }`}
              >
                {p2p.isConnected ? "已连接" : "未连接"}
              </div>
            </div>
          </div>
          
          {/* Desktop Controls - Inline */}
          <div className="hidden sm:flex items-center space-x-3 lg:space-x-4">
            <button
              onClick={copyRoomLink}
              className="px-3 sm:px-4 py-2 bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200 transition-colors duration-200 flex items-center space-x-2 text-sm lg:text-base"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                />
              </svg>
              <span className="hidden sm:inline">复制链接</span>
            </button>
            <button
              onClick={handleLeaveRoom}
              className="px-3 sm:px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors duration-200 flex items-center space-x-2 text-sm lg:text-base"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                />
              </svg>
              <span className="hidden sm:inline">离开</span>
            </button>
            <div
              className={`px-3 py-1 rounded-full text-sm font-medium ${
                p2p.isConnected
                  ? "bg-green-100 text-green-800"
                  : "bg-red-100 text-red-800"
              }`}
            >
              {p2p.isConnected ? "已连接" : "未连接"}
            </div>
          </div>
        </div>

        {/* Connection Status */}
        <div className="border-t pt-4">
          <div className="flex flex-col space-y-2 sm:flex-row sm:items-center sm:justify-between sm:space-y-0 text-sm text-gray-600">
            <div className="flex items-center justify-center sm:justify-start">
              <span className="font-medium text-base sm:text-sm">{p2p.peers.length}</span>
              <span className="ml-1">位同伴在房间中</span>
            </div>
            {p2p.error && (
              <div className="text-red-600 text-center sm:text-right">
                <span className="font-medium">错误：</span> {p2p.error}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 sm:gap-8 lg:grid-cols-3 xl:gap-10">
        {/* Main Content Area */}
        <div className="lg:col-span-2 space-y-4 sm:space-y-6">
          {/* Combined File Upload and File Pool */}
          <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
            {/* File Upload Section - Top */}
            <div className="p-4 sm:p-6 border-b border-gray-200">
              <FileSelector roomId={roomId} onFileSelected={p2p.addFileToPool} />
            </div>
            
            {/* File Pool Section - Main */}
            <div className="p-4 sm:p-6">
              <FilePool 
                filePool={p2p.filePool}
                currentUserId={p2p.socket?.id || ''}
                onDownloadFile={p2p.downloadFile}
                onRemoveFile={p2p.removeFileFromPool}
                selectedPeer={selectedPeer}
                peerNicknames={p2p.peerNicknames || new Map()}
              />
            </div>
          </div>

          {/* Transfer Progress */}
          {p2p.fileMetadata && (
            <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6">
              <h3 className="text-base sm:text-lg font-semibold text-gray-900 mb-3 sm:mb-4">
                传输状态
              </h3>
              <div className="space-y-3 sm:space-y-4">
                <div className="break-all">
                  <span className="font-medium text-gray-700 text-sm sm:text-base">文件：</span>
                  <span className="text-gray-900 text-sm sm:text-base">{p2p.fileMetadata.name}</span>
                </div>
                {p2p.transferProgress.size > 0 && (
                  <div>
                    <h4 className="font-medium text-gray-700 mb-2 text-sm sm:text-base">
                      传输进度：
                    </h4>
                    <div className="space-y-2 sm:space-y-3">
                      {Array.from(p2p.transferProgress.entries()).map(
                        ([peerId, progress]) => (
                          <div key={peerId} className="">
                            <div className="flex justify-between text-xs sm:text-sm mb-1">
                              <span className="text-gray-900 font-mono">
                                {peerId === 'download' ? '下载' : `同伴 ${peerId.slice(0, 8)}`}
                              </span>
                              <span className="text-gray-900 font-mono">
                                {progress.percentage.toFixed(1)}%
                              </span>
                            </div>
                            <div className="w-full bg-gray-200 rounded-full h-2">
                              <div
                                className="bg-green-600 h-2 rounded-full transition-all duration-300"
                                style={{ width: `${progress.percentage}%` }}
                              />
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-4 sm:space-y-6">
          {/* User Info Card */}
          <UserInfoCard 
            user={p2p.user} 
            onSetNickname={p2p.setNickname} 
          />
          
          <PeerList
            peers={peerData}
            connections={peerConnections}
            transferProgress={p2p.transferProgress}
            socket={p2p.socket}
            hostEta={p2p.hostEtaPredictors}
            selectedPeer={selectedPeer}
            onSelectPeer={setSelectedPeer}
            peerNicknames={p2p.peerNicknames || new Map()}
          />

          {/* Instructions */}
          <div className="bg-white rounded-xl shadow-sm p-4 sm:p-6">
            <h3 className="font-semibold text-gray-900 mb-3 text-sm sm:text-base">工作原理</h3>
            <div className="space-y-2 sm:space-y-3 text-xs sm:text-sm text-gray-600">
              <div className="flex items-start space-x-2">
                <div className="w-4 h-4 sm:w-5 sm:h-5 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <span className="text-xs font-semibold text-blue-600">1</span>
                </div>
                <p className="leading-relaxed">任何用户都可以上传文件到文件池</p>
              </div>
              <div className="flex items-start space-x-2">
                <div className="w-4 h-4 sm:w-5 sm:h-5 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <span className="text-xs font-semibold text-blue-600">2</span>
                </div>
                <p className="leading-relaxed">文件元数据同步到所有房间用户</p>
              </div>
              <div className="flex items-start space-x-2">
                <div className="w-4 h-4 sm:w-5 sm:h-5 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <span className="text-xs font-semibold text-blue-600">3</span>
                </div>
                <p className="leading-relaxed">其他用户可以下载文件池中可用的文件</p>
              </div>
              <div className="flex items-start space-x-2">
                <div className="w-4 h-4 sm:w-5 sm:h-5 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <span className="text-xs font-semibold text-blue-600">4</span>
                </div>
                <p className="leading-relaxed">文件拥有者离开后，文件会从文件池移除</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Metadata Dialog */}
      {p2p.pendingMetadata && (
        <MetadataDialog
          metadata={p2p.pendingMetadata}
          onAccept={() => p2p.acceptFile(p2p.pendingMetadata!)}
          onReject={p2p.rejectFile}
        />
      )}
    </div>
  );
}
