'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { PeerInfo, SignalingMessage, UseSignalingReturn } from './types'
import { signalClient } from '../app/lib/signal-client'

const RECONNECT_ATTEMPTS = 5
const RECONNECT_DELAY = 2000

/**
 * Hook for managing Socket.IO signaling connection
 */
export function useSignaling(): UseSignalingReturn {
  const [isConnected, setIsConnected] = useState(false)
  const [roomId, setRoomId] = useState<string | null>(null)
  const [peers, setPeers] = useState<PeerInfo[]>([])
  const [isHost, setIsHost] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reconnectAttempts = useRef(0)
  const messageCallbacks = useRef<Map<string, (data: any) => void>>(new Map())

  // Initialize socket connection
  useEffect(() => {
    const connectToServer = async () => {
      try {
        const { socket, userInfo } = await signalClient.connect()
        console.log('Connected to signaling server:', socket.id)
        setIsConnected(true)
        setError(null)
        reconnectAttempts.current = 0

        // Connection event handlers
        socket.on('disconnect', (reason) => {
          console.log('Disconnected from signaling server:', reason)
          setIsConnected(false)
        })

        // Room event handlers
        socket.on('joined', (data: { roomId: string; peers: PeerInfo[]; isHost: boolean }) => {
          console.log('Joined room:', data)
          setRoomId(data.roomId)
          setPeers(data.peers)
          setIsHost(data.isHost)
          setError(null)
        })

        socket.on('peer-joined', (peer: PeerInfo) => {
          console.log('Peer joined:', peer)
          setPeers(prev => [...prev, peer])
          
          // Notify callback if registered
          const callback = messageCallbacks.current.get('peer-joined')
          callback?.(peer)
        })

        socket.on('peer-left', (peerId: string) => {
          console.log('Peer left:', peerId)
          setPeers(prev => prev.filter(p => p.id !== peerId))
          
          // Notify callback if registered
          const callback = messageCallbacks.current.get('peer-left')
          callback?.(peerId)
        })

        // Signaling message handlers
        socket.on('signal', (data: { from: string; signal: SignalingMessage }) => {
          console.log('Received signal from:', data.from, data.signal.type)
          
          // Notify callback if registered
          const callback = messageCallbacks.current.get('signal')
          callback?.(data)
        })

        // Host status handlers
        socket.on('host-status', (data: { isOnline: boolean }) => {
          console.log('Host status changed:', data)
          
          // Notify callback if registered
          const callback = messageCallbacks.current.get('host-status')
          callback?.(data)
        })

        socket.on('host-rejoined', (data: { fileId?: string }) => {
          console.log('Host rejoined:', data)
          
          // Notify callback if registered
          const callback = messageCallbacks.current.get('host-rejoined')
          callback?.(data)
        })

        // Error handlers
        socket.on('error', (message: string) => {
          console.error('Server error:', message)
          setError(message)
        })

        return () => {
          // 不在这里断开连接，因为 signal-client 是单例，可能被其他组件使用
        }
      } catch (error) {
        console.error('Error connecting to server:', error)
        setError('Failed to connect to signaling server')
        return () => {}
      }
    }

    connectToServer()

    return () => {
      // 组件卸载时不需要断开连接，因为 signal-client 是单例
    }
  }, [])

  // Join a room
  const joinRoom = useCallback((roomId: string) => {
    signalClient.connect().then(({ socket }) => {
      console.log('Joining room:', roomId)
      socket.emit('join', roomId)
    }).catch(error => {
      console.error('Error joining room:', error)
      setError('Failed to join room')
    })
  }, [])

  // Send signaling message
  const sendSignal = useCallback((peerId: string, signal: SignalingMessage) => {
    signalClient.connect().then(({ socket }) => {
      console.log('Sending signal to:', peerId, signal.type)
      socket.emit('signal', { to: peerId, signal })
    }).catch(error => {
      console.error('Cannot send signal:', error)
    })
  }, [])

  // Register event callback
  const onMessage = useCallback((event: string, callback: (data: any) => void) => {
    messageCallbacks.current.set(event, callback)
    
    return () => {
      messageCallbacks.current.delete(event)
    }
  }, [])

  // Leave current room
  const leaveRoom = useCallback(() => {
    if (roomId) {
      signalClient.connect().then(({ socket }) => {
        console.log('Leaving room:', roomId)
        socket.emit('leave', roomId)
        setRoomId(null)
        setPeers([])
        setIsHost(false)
      }).catch(error => {
        console.error('Error leaving room:', error)
      })
    }
  }, [roomId])

  // Get current connection status
  const getStatus = useCallback(() => {
    return {
      isConnected,
      roomId,
      peers,
      isHost,
      error
    }
  }, [isConnected, roomId, peers, isHost, error])

  // Get socket instance from signal-client
  const getSocket = useCallback(() => {
    let socket: any = null
    signalClient.connect().then(({ socket: clientSocket }) => {
      socket = clientSocket
    })
    return socket
  }, [])

  return {
    socket: getSocket(),
    isConnected,
    roomId,
    peers,
    isHost,
    joinRoom,
    error
  }
}

/**
 * Hook for managing P2P connections through signaling
 */
export function useP2PSignaling(roomId: string | null) {
  const signaling = useSignaling()
  const [connections, setConnections] = useState<Map<string, any>>(new Map())

  // Auto-join room when roomId changes
  useEffect(() => {
    if (roomId && signaling.isConnected) {
      signaling.joinRoom(roomId)
    }
  }, [roomId, signaling.isConnected, signaling.joinRoom])

  return {
    ...signaling,
    connections
  }
}

/**
 * Generate a random room ID
 */
export function generateRoomId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let result = ''
  for (let i = 0; i < 8; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return result
}

/**
 * Validate room ID format
 */
export function isValidRoomId(roomId: string): boolean {
  return /^[a-z0-9]{8}$/.test(roomId)
}