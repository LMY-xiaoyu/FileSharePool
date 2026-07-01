"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { isValidRoomId } from "@/signaling";
import { signalClient, UserInfo } from "@/lib/signal-client";
import { hashForAnalytics, trackEvent } from "@/analytics";

import { LoadingOverlay } from "./components/LoadingSkeleton";

export default function HomePage() {
  const router = useRouter();
  const [roomId, setRoomId] = useState("");
  const [error, setError] = useState("");
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [isJoiningRoom, setIsJoiningRoom] = useState(false);
  const [isConnecting, setIsConnecting] = useState(true);
  const [userInfo, setUserInfo] = useState<UserInfo | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  // 页面加载时连接到服务器并获取用户信息
  useEffect(() => {
    const connectToServer = async () => {
      try {
        setIsConnecting(true);
        setConnectionError(null);

        // 连接到服务器并获取用户信息
        const { userInfo } = await signalClient.connect();
        setUserInfo(userInfo);
        console.log('✅ Connected to server, user info:', userInfo);
      } catch (err: any) {
        console.error('❌ Failed to connect to server:', err);
        setConnectionError(err.message || '连接服务器失败');
      } finally {
        setIsConnecting(false);
      }
    };

    connectToServer();

    // 组件卸载时断开连接
    return () => {
      signalClient.disconnect();
    };
  }, []);

  const handleCreateRoom = async () => {
    setIsCreatingRoom(true);
    setError("");

    try {
      // 向消息服务器发送创建房间请求
      const roomInfo = await signalClient.createRoom();
      console.log('✅ Room created:', roomInfo);

      // 跳转到房间页面
      trackEvent("room_create", {
        roomIdHash: hashForAnalytics(roomInfo.roomId),
        source: "home",
      });
      router.push(`/r/${roomInfo.roomId}`);
    } catch (err: any) {
      console.error('❌ Failed to create room:', err);
      setError(err.message || "创建房间失败");
      setIsCreatingRoom(false);
    } finally {
      signalClient.disconnect();
    }
  };

  const handleJoinRoom = async () => {
    if (!roomId.trim()) {
      setError("请输入房间 ID");
      return;
    }

    if (!isValidRoomId(roomId)) {
      setError("无效的房间 ID 格式");
      return;
    }

    setIsJoiningRoom(true);
    setError("");

    try {
      // 向消息服务器发送加入房间请求
      const roomInfo = await signalClient.joinRoom(roomId);
      console.log('✅ Room joined:', roomInfo);

      // 跳转到房间页面
      trackEvent("room_join", {
        roomIdHash: hashForAnalytics(roomInfo.roomId),
        source: "home",
      });
      router.push(`/r/${roomInfo.roomId}`);
    } catch (err: any) {
      console.error('❌ Failed to join room:', err);
      setError(err.message || "加入房间失败，房间可能不存在");
      setIsJoiningRoom(false);
    } finally {
      signalClient.disconnect();
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 8);
    setRoomId(value);
    if (error) setError("");
  };

  return (
    <div className="max-w-sm mx-auto sm:max-w-lg md:max-w-xl lg:max-w-2xl xl:max-w-4xl px-4 sm:px-6 lg:px-8">

      <div className="text-center mb-8 sm:mb-12">
        <h1 className="text-2xl sm:text-3xl lg:text-4xl xl:text-5xl font-bold text-gray-900 mb-3 sm:mb-4">
          直接分享文件
        </h1>
        <p className="text-base sm:text-lg lg:text-xl text-gray-600 mb-2">
          使用 WebRTC 的点对点文件分享
        </p>
        <p className="text-xs sm:text-sm text-gray-500 leading-relaxed max-w-md sm:max-w-lg mx-auto">
          无服务器，无存储，无追踪。仅需浏览器之间的直接传输。
        </p>

        {/* 用户信息显示 */}
        {isConnecting ? (
          <div className="mt-6 text-sm text-gray-500">
            <div className="animate-pulse">正在连接到服务器...</div>
          </div>
        ) : connectionError ? (
          <div className="mt-6 p-3 bg-red-50 text-red-600 rounded-lg text-sm">
            连接服务器失败: {connectionError}
          </div>
        ) : userInfo ? (
          <div className="mt-6 p-3 bg-blue-50 text-blue-600 rounded-lg text-sm">
            <div className="font-medium">已连接到服务器</div>
            <div className="mt-1 text-xs text-blue-500">
              用户: {userInfo.nickname} | ID: {userInfo.id.slice(0, 8)} | IP: {userInfo.ip}
            </div>
          </div>
        ) : null}
      </div>

      <div className="bg-white rounded-2xl shadow-xl p-4 sm:p-6 lg:p-8 mb-6 sm:mb-8">
        <div className="space-y-6">
          <div>
            <h2 className="text-lg sm:text-xl lg:text-2xl font-semibold text-gray-900 mb-4 sm:mb-6 text-center">
              开始使用
            </h2>

            <div className="space-y-4">
              <LoadingOverlay show={isCreatingRoom} message="创建房间中...">
                <button
                  onClick={handleCreateRoom}
                  disabled={isCreatingRoom || isJoiningRoom}
                  className="w-full bg-blue-600 text-white py-3 sm:py-4 px-4 sm:px-6 rounded-xl font-semibold text-base sm:text-lg hover:bg-blue-700 transition-colors duration-200 flex items-center justify-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isCreatingRoom ? (
                    <div className="animate-spin w-6 h-6 border-2 border-white border-t-transparent rounded-full" />
                  ) : (
                    <svg
                      className="w-6 h-6"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 6v6m0 0v6m0-6h6m-6 0H6"
                      />
                    </svg>
                  )}
                  <span>{isCreatingRoom ? '创建中...' : '创建新房间'}</span>
                </button>
              </LoadingOverlay>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-300" />
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="px-2 bg-white text-gray-500">
                    或加入现有房间
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="roomId"
                    className="block text-sm font-medium text-gray-700 mb-1"
                  >
                    房间 ID
                  </label>
                  <input
                    type="text"
                    id="roomId"
                    value={roomId}
                    onChange={handleInputChange}
                    placeholder="输入 8 位房间 ID"
                    className="w-full px-3 sm:px-4 py-2.5 sm:py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-center text-base sm:text-lg font-mono tracking-wider text-gray-900"
                    maxLength={8}
                  />
                  {error && (
                    <p className="mt-1 text-sm text-red-600">{error}</p>
                  )}
                </div>

                <LoadingOverlay show={isJoiningRoom} message="加入房间中...">
                <button
                  onClick={handleJoinRoom}
                  disabled={!roomId.trim() || isCreatingRoom || isJoiningRoom}
                  className="w-full bg-gray-600 text-white py-2.5 sm:py-3 px-4 sm:px-6 rounded-lg font-semibold hover:bg-gray-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors duration-200 flex items-center justify-center space-x-2 text-sm sm:text-base"
                >
                  {isJoiningRoom ? (
                    <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
                  ) : null}
                  <span>{isJoiningRoom ? '加入中...' : '加入房间'}</span>
                </button>
              </LoadingOverlay>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:gap-6 md:grid-cols-3 lg:gap-8">
        <div className="bg-white rounded-xl p-4 sm:p-6 shadow-sm">
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-blue-100 rounded-lg flex items-center justify-center mb-3 sm:mb-4">
            <svg
              className="w-5 h-5 sm:w-6 sm:h-6 text-blue-600"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
              />
            </svg>
          </div>
          <h3 className="font-semibold text-gray-900 mb-2 text-sm sm:text-base">安全传输</h3>
          <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
            文件通过加密的 WebRTC 连接在浏览器之间直接传输。
          </p>
        </div>

        <div className="bg-white rounded-xl p-4 sm:p-6 shadow-sm">
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-green-100 rounded-lg flex items-center justify-center mb-3 sm:mb-4">
            <svg
              className="w-5 h-5 sm:w-6 sm:h-6 text-green-600"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M13 10V3L4 14h7v7l9-11h-7z"
              />
            </svg>
          </div>
          <h3 className="font-semibold text-gray-900 mb-2 text-sm sm:text-base">快速直接</h3>
          <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
            无需上传到服务器。文件以全速直接从发送者流向接收者。
          </p>
        </div>

        <div className="bg-white rounded-xl p-4 sm:p-6 shadow-sm">
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-purple-100 rounded-lg flex items-center justify-center mb-3 sm:mb-4">
            <svg
              className="w-5 h-5 sm:w-6 sm:h-6 text-purple-600"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
              />
            </svg>
          </div>
          <h3 className="font-semibold text-gray-900 mb-2 text-sm sm:text-base">隐私优先</h3>
          <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
            无文件存储，无追踪，无账户。您的数据仅在您和您的同伴之间传递。
          </p>
        </div>
      </div>

      <div className="mt-6 sm:mt-8 text-center">
        <p className="text-xs sm:text-sm text-gray-500 leading-relaxed max-w-2xl mx-auto px-4">
          <strong>工作原理：</strong> 创建或加入房间，直接与同伴分享文件。文件会被分块并实时流式传输，支持暂停/恢复。
        </p>
      </div>
    </div>
  );
}

