import { io, Socket } from 'socket.io-client';

const CONFIGURED_SIGNALING_SERVER = process.env.NEXT_PUBLIC_SIGNALING_SERVER || 'http://localhost:3001';

function getSignalingServer() {
  if (typeof window === 'undefined') {
    return CONFIGURED_SIGNALING_SERVER;
  }

  const pageHost = window.location.hostname;
  const isLocalPage = pageHost === 'localhost' || pageHost === '127.0.0.1';
  const configured = new URL(CONFIGURED_SIGNALING_SERVER);
  const configuredIsLocal = configured.hostname === 'localhost' || configured.hostname === '127.0.0.1';

  if (!isLocalPage && configuredIsLocal) {
    configured.hostname = pageHost;
  }

  return configured.toString().replace(/\/$/, '');
}

export interface UserInfo {
  id: string;
  nickname: string;
  isHost: boolean;
  ip: string;
}

export interface RoomInfo {
  roomId: string;
  hostId: string;
  peers: Array<{
    id: string;
    nickname: string;
    isHost: boolean;
  }>;
}

class SignalClient {
  private socket: Socket | null = null;
  private userInfo: UserInfo | null = null;
  private connecting: Promise<{ socket: Socket; userInfo: UserInfo }> | null = null;

  connect(): Promise<{ socket: Socket; userInfo: UserInfo }> {
    console.log('SignalClient.connect() called');
    // 如果已经有连接，直接返回
    if (this.socket && this.socket.connected && this.userInfo) {
      console.log('Already connected, returning existing connection');
      return Promise.resolve({ socket: this.socket, userInfo: this.userInfo });
    }

    // 如果正在连接，返回现有的连接 Promise
    if (this.connecting) {
      console.log('Already connecting, returning existing promise');
      return this.connecting;
    }

    const signalingServer = getSignalingServer();
    console.log('Creating new connection to signaling server:', signalingServer);
    this.connecting = new Promise((resolve, reject) => {
      // 如果有旧连接，先断开
      if (this.socket) {
        console.log('Disconnecting old socket');
        this.socket.disconnect();
      }

      const socket = io(signalingServer, {
        transports: ['websocket'], // 只使用 WebSocket 传输
        reconnection: false, // 禁用自动重连，避免多次连接
        path: '/socket.io', // 明确指定 Socket.IO 路径
        timeout: 20000, // 连接超时时间
        forceNew: false, // 不强制创建新连接
        autoConnect: true, // 自动连接
        upgrade: false, // 禁用协议升级
        query: {}, // 查询参数
        multiplex: true, // 复用连接
        auth: {} // 认证信息
      });

      console.log('Socket created with configuration:', {
        transports: ['websocket'],
        reconnection: false,
        path: '/socket.io',
        timeout: 20000,
        forceNew: false,
        autoConnect: true,
        upgrade: false,
        query: {},
        multiplex: true,
        auth: {}
      });
      
      // 连接事件
      socket.on('connect', () => {
        console.log('✅ Connected to signaling server:', socket.id);
        this.socket = socket;
        
        // 立即发送获取用户信息请求
        console.log('📤 Sending get-user-info event');
        try {
          socket.emit('get-user-info');
          console.log('✅ get-user-info event sent successfully');
        } catch (error) {
          console.error('❌ Failed to send get-user-info event:', error);
          this.connecting = null;
          reject(error);
        }
      });

      // 用户信息事件
      socket.on('user-info', (data: any) => {
        console.log('📥 Received user-info event:', data);
        if (data.success) {
          const userInfo: UserInfo = {
            id: data.user.id,
            nickname: data.user.nickname,
            isHost: data.user.isHost,
            ip: data.user.ip
          };
          console.log('✅ User info received:', userInfo);
          this.userInfo = userInfo;
          this.connecting = null;
          resolve({ socket, userInfo });
        } else {
          console.error('❌ Failed to get user info:', data.message);
          this.connecting = null;
          reject(new Error(data.message || 'Failed to get user info'));
        }
      });

      // 连接错误事件
      socket.on('connect_error', (error) => {
        console.error('❌ Connection error:', error);
        console.error('Error details:', error.message, error.stack);
        this.connecting = null;
        reject(error);
      });

      // 断开连接事件
      socket.on('disconnect', (reason) => {
        console.log('🔌 Socket disconnected:', reason);
        this.socket = null;
        this.userInfo = null;
        this.connecting = null;
      });

      // 重连尝试事件
      socket.on('reconnect_attempt', (attemptNumber) => {
        console.log('🔄 Reconnect attempt:', attemptNumber);
      });

      // 重连失败事件
      socket.on('reconnect_failed', () => {
        console.error('❌ Reconnect failed');
        this.connecting = null;
        reject(new Error('Reconnect failed'));
      });

      // 错误事件
      socket.on('error', (error) => {
        console.error('❌ Socket error:', error);
      });

      // 5秒超时
      setTimeout(() => {
        if (!socket.connected) {
          console.error('⏰ Connection timeout');
          socket.disconnect();
          this.connecting = null;
          reject(new Error('Connection timeout'));
        }
      }, 5000);
    });

    return this.connecting;
  }

  async createRoom(): Promise<RoomInfo> {
    if (!this.socket) {
      await this.connect();
    }

    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error('Socket not connected'));
        return;
      }

      // 生成房间 ID
      const roomId = this.generateRoomId();
      
      // 发送创建房间请求
      this.socket.emit('create-room', { roomId });
      
      // 等待服务器响应
      this.socket.once('create-room-response', (response: any) => {
        if (response.success) {
          resolve({
            roomId: response.roomId,
            hostId: response.hostId,
            peers: response.peers || []
          });
        } else {
          reject(new Error(response.message || 'Failed to create room'));
        }
      });

      // 5秒超时
      setTimeout(() => {
        reject(new Error('Create room timeout'));
      }, 5000);
    });
  }

  async joinRoom(roomId: string): Promise<RoomInfo> {
    if (!this.socket) {
      await this.connect();
    }

    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error('Socket not connected'));
        return;
      }

      // 发送加入房间请求
      this.socket.emit('join-room', { roomId });
      
      // 等待服务器响应
      this.socket.once('join-room-response', (response: any) => {
        if (response.success) {
          resolve({
            roomId: response.roomId,
            hostId: response.hostId,
            peers: response.peers || []
          });
        } else {
          reject(new Error(response.message || 'Failed to join room'));
        }
      });

      // 5秒超时
      setTimeout(() => {
        reject(new Error('Join room timeout'));
      }, 5000);
    });
  }

  getUserInfo(): UserInfo | null {
    return this.userInfo;
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.userInfo = null;
      this.connecting = null;
    }
  }

  private generateRoomId(): string {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let roomId = '';
    for (let i = 0; i < 8; i++) {
      roomId += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return roomId;
  }
}

export const signalClient = new SignalClient();
