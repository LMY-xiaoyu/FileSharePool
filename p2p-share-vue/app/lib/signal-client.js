import { io } from 'socket.io-client'

const SIGNALING_SERVER = import.meta.env.VITE_SIGNALING_SERVER || 'http://localhost:3001'

export class SignalClient {
  constructor() {
    this.socket = null
    this.userInfo = null
    this.connectingPromise = null
  }

  connect() {
    console.log('SignalClient.connect() called')
    
    if (this.socket && this.socket.connected && this.userInfo) {
      console.log('Already connected, returning existing connection')
      return Promise.resolve({ socket: this.socket, userInfo: this.userInfo })
    }

    if (this.connectingPromise) {
      console.log('Already connecting, returning existing promise')
      return this.connectingPromise
    }

    console.log('Creating new connection to signaling server:', SIGNALING_SERVER)
    
    this.connectingPromise = new Promise((resolve, reject) => {
      if (this.socket) {
        console.log('Disconnecting old socket')
        this.socket.disconnect()
      }

      const socket = io(SIGNALING_SERVER, {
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
      })

      socket.on('connect', () => {
        console.log('✅ Connected to signaling server:', socket.id)
        this.socket = socket
        
        console.log('📤 Sending get-user-info event')
        try {
          socket.emit('get-user-info')
          console.log('✅ get-user-info event sent successfully')
        } catch (error) {
          console.error('❌ Failed to send get-user-info event:', error)
          this.connectingPromise = null
          reject(error)
        }
      })

      socket.on('user-info', (data) => {
        console.log('📥 Received user-info event:', data)
        if (data.success) {
          this.userInfo = {
            id: data.user.id,
            nickname: data.user.nickname,
            isHost: data.user.isHost,
            ip: data.user.ip
          }
          console.log('✅ User info received:', this.userInfo)
          this.connectingPromise = null
          resolve({ socket, userInfo: this.userInfo })
        } else {
          console.error('❌ Failed to get user info:', data.message)
          this.connectingPromise = null
          reject(new Error(data.message || 'Failed to get user info'))
        }
      })

      socket.on('connect_error', (error) => {
        console.error('❌ Connection error:', error)
        this.connectingPromise = null
        reject(error)
      })

      socket.on('disconnect', (reason) => {
        console.log('🔌 Socket disconnected:', reason)
        this.socket = null
        this.userInfo = null
        this.connectingPromise = null
      })

      socket.on('reconnect_attempt', (attemptNumber) => {
        console.log('🔄 Reconnect attempt:', attemptNumber)
      })

      socket.on('reconnect_failed', () => {
        console.error('❌ Reconnect failed')
        this.connectingPromise = null
        reject(new Error('Reconnect failed'))
      })

      socket.on('error', (error) => {
        console.error('❌ Socket error:', error)
      })

      setTimeout(() => {
        if (!socket.connected) {
          console.error('⏰ Connection timeout')
          socket.disconnect()
          this.connectingPromise = null
          reject(new Error('Connection timeout'))
        }
      }, 5000)
    })

    return this.connectingPromise
  }

  async createRoom() {
    if (!this.socket) {
      await this.connect()
    }

    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error('Socket not connected'))
        return
      }

      const roomId = this.generateRoomId()
      
      this.socket.emit('create-room', { roomId })
      
      this.socket.once('create-room-response', (response) => {
        if (response.success) {
          resolve({
            roomId: response.roomId,
            hostId: response.hostId,
            peers: response.peers || []
          })
        } else {
          reject(new Error(response.message || 'Failed to create room'))
        }
      })

      setTimeout(() => {
        reject(new Error('Create room timeout'))
      }, 5000)
    })
  }

  async joinRoom(roomId) {
    if (!this.socket) {
      await this.connect()
    }

    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error('Socket not connected'))
        return
      }

      this.socket.emit('join-room', { roomId })
      
      this.socket.once('join-room-response', (response) => {
        if (response.success) {
          resolve({
            roomId: response.roomId,
            hostId: response.hostId,
            peers: response.peers || []
          })
        } else {
          reject(new Error(response.message || 'Failed to join room'))
        }
      })

      setTimeout(() => {
        reject(new Error('Join room timeout'))
      }, 5000)
    })
  }

  getUserInfo() {
    return this.userInfo
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect()
      this.socket = null
      this.userInfo = null
      this.connectingPromise = null
    }
  }

  generateRoomId() {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let roomId = ''
    for (let i = 0; i < 8; i++) {
      roomId += chars.charAt(Math.floor(Math.random() * chars.length))
    }
    return roomId
  }
}

export const signalClient = new SignalClient()
