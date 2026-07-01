"use client";

import FileSelector from "@/components/FileSelector";
import PeerList from "@/components/PeerList";
import FilePool from "@/components/FilePool";
import UserInfoCard from "@/components/UserInfoCard";
import type { RoomViewProps } from "./room-types";
import TransferProgressPanel from "./TransferProgressPanel";

export default function RoomDesktopView({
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
  return (
    <div className="w-full max-w-7xl mx-auto px-6 lg:px-8 space-y-8">
      <header className="bg-white rounded-2xl shadow-lg p-6 lg:p-8">
        <div className="flex items-center justify-between gap-6 mb-4">
          <div className="min-w-0">
            <h1 className="text-2xl lg:text-3xl font-bold text-gray-900 break-all">
              房间：{roomId}
            </h1>
            <p className="text-base text-gray-600 mt-1">
              所有用户都可以上传文件，文件会在房间内同步展示。
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={copyRoomLink}
              className="px-4 py-2 bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200 transition-colors duration-200 flex items-center gap-2 text-sm"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
              <span>复制链接</span>
            </button>
            <button
              onClick={handleLeaveRoom}
              className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors duration-200 flex items-center gap-2 text-sm"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              <span>离开</span>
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

        <div className="border-t pt-4 flex items-center justify-between text-sm text-gray-600">
          <div>
            <span className="font-medium text-gray-900">{p2p.peers.length}</span>
            <span className="ml-1">位同伴在房间中</span>
          </div>
          {p2p.error && (
            <div className="text-red-600 text-right break-all">
              <span className="font-medium">错误：</span> {p2p.error}
            </div>
          )}
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <main className="space-y-6 min-w-0">
          <FileSelector
            roomId={roomId}
            onFileSelected={p2p.addFileToPool}
            showMediaPicker={false}
          />
          <FilePool
            filePool={p2p.filePool}
            currentUserId={p2p.socket?.id || ""}
            onDownloadFile={p2p.downloadFile}
            onRemoveFile={p2p.removeFileFromPool}
            selectedPeer={selectedPeer}
            peerNicknames={p2p.peerNicknames || new Map()}
            connectionStates={p2p.connectionStates}
          />
          <TransferProgressPanel
            transferProgress={p2p.transferProgress}
            formatSpeed={formatSpeed}
            onClear={p2p.clearTransferProgress}
          />
        </main>

        <aside className="space-y-6">
          <UserInfoCard user={p2p.user} onSetNickname={p2p.setNickname} />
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
          <section className="bg-white rounded-xl shadow-sm p-5">
            <h3 className="font-semibold text-gray-900 mb-3 text-sm">工作原理</h3>
            <div className="space-y-3 text-sm text-gray-600">
              <p>1. 用户上传文件后，只同步文件元数据到房间。</p>
              <p>2. 其他用户点击下载时，才通过 WebRTC 直接请求文件。</p>
              <p>3. 文件拥有者离开后，对应文件会从文件池移除。</p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
