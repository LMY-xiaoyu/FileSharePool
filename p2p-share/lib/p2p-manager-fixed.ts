'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { generateFileMetadata } from './chunking'
import { FileMetadata } from './types'
import { useEtaPredictor } from './eta/useEtaPredictor'
import { signalClient } from '../app/lib/signal-client'
import {
  getFileSizeBucket,
  getFileTypeCategory,
  hashForAnalytics,
  trackEvent
} from './analytics'

const SIGNALING_SERVER = process.env.NEXT_PUBLIC_SIGNALING_SERVER || 'http://localhost:3001'

export interface P2PConnection {
  peerId: string
  connection: RTCPeerConnection
  dataChannel: RTCDataChannel | null
  pendingIceCandidates: RTCIceCandidate[]
  eventListeners?: {
    open: () => void
    message: (event: MessageEvent) => void
    error: (error: Event) => void
    close: () => void
  }
}

export function clearP2PStorage() {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem('p2p-current-room')
  } catch (error) {
    console.warn('Failed to clear P2P storage:', error)
  }
}

export function useP2PManager(roomId: string) {
  const [isConnected, setIsConnected] = useState(false)
  const [socket, setSocket] = useState<any>(null)
  const [peers, setPeers] = useState<string[]>([])
  const [connections, setConnections] = useState<Map<string, P2PConnection>>(new Map())
  const [connectionStates, setConnectionStates] = useState<Map<string, string>>(new Map())
  const [currentFile, setCurrentFile] = useState<File | null>(null)
  const [fileMetadata, setFileMetadata] = useState<FileMetadata | null>(null)
  const [pendingMetadata, setPendingMetadata] = useState<FileMetadata | null>(null)
  const [transferProgress, setTransferProgress] = useState<Map<string, any>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [filePool, setFilePool] = useState<Map<string, any>>(new Map()) // fileId -> FilePoolItem
  const [user, setUser] = useState<{ id: string; nickname: string; isHost: boolean } | null>(null)
  const [peerNicknames, setPeerNicknames] = useState<Map<string, string>>(new Map())

  const receivedChunks = useRef<Map<string, Map<number, ArrayBuffer>>>(new Map()) // fileId -> chunks

  // Simple ETA tracking without using Hook
  const downloadStats = useRef<Map<string, { startTime: number; receivedBytes: number; lastChunkTime: number }>>(new Map()) // fileId -> stats

  // Get or create download stats for a specific file
  const getDownloadStats = useCallback((fileId: string) => {
    if (!downloadStats.current.has(fileId)) {
      downloadStats.current.set(fileId, {
        startTime: Date.now(),
        receivedBytes: 0,
        lastChunkTime: Date.now()
      })
    }
    return downloadStats.current.get(fileId)
  }, [])

  // Update download stats when a chunk is received
  const updateDownloadStats = useCallback((fileId: string, chunkSize: number) => {
    const stats = getDownloadStats(fileId)
    if (stats) {
      stats.receivedBytes += chunkSize
      stats.lastChunkTime = Date.now()
    }
  }, [getDownloadStats])

  // Calculate ETA based on current download speed
  const calculateEta = useCallback((fileId: string, totalBytes: number) => {
    const stats = getDownloadStats(fileId)
    if (!stats) return { speed: 0, eta: 'calculating...' }

    const elapsedTime = Date.now() - stats.startTime
    if (elapsedTime < 1000) return { speed: 0, eta: 'calculating...' }

    const speed = (stats.receivedBytes / elapsedTime) * 1000 // bytes per second
    if (speed === 0) return { speed: 0, eta: 'calculating...' }

    const remainingBytes = totalBytes - stats.receivedBytes
    const etaSeconds = remainingBytes / speed

    // Format ETA
    if (etaSeconds < 60) {
      return { speed, eta: `${Math.ceil(etaSeconds)}秒` }
    } else if (etaSeconds < 3600) {
      const minutes = Math.floor(etaSeconds / 60)
      const seconds = Math.ceil(etaSeconds % 60)
      return { speed, eta: `${minutes}分${seconds}秒` }
    } else {
      const hours = Math.floor(etaSeconds / 3600)
      const minutes = Math.ceil((etaSeconds % 3600) / 60)
      return { speed, eta: `${hours}小时${minutes}分` }
    }
  }, [getDownloadStats])

  // Host-side ETA tracking - simple manual calculation with timestamps
  const peerSendStats = useRef<Map<string, { startTime: number; sentBytes: number; samples: Array<{time: number, bytes: number}> }>>(new Map())

  // Helper function to calculate ETA for host-side transfers
  const calculateHostETA = useCallback((peerId: string, sentBytes: number, totalBytes: number) => {
    const stats = peerSendStats.current.get(peerId);
    if (!stats) return { eta: "calculating...", speed: 0, etaStable: false };

    const now = Date.now();
    const elapsedSeconds = (now - stats.startTime) / 1000;

    if (elapsedSeconds < 1) {
      return { eta: "calculating...", speed: 0, etaStable: false };
    }

    // Calculate current speed (bytes per second)
    const speed = sentBytes / elapsedSeconds;
    const remainingBytes = totalBytes - sentBytes;

    if (speed <= 0 || sentBytes === 0) {
      return { eta: "calculating...", speed: 0, etaStable: false };
    }

    const etaSeconds = remainingBytes / speed;
    const etaStable = elapsedSeconds >= 3; // Stable after 3 seconds

    // Format ETA
    const formatETA = (seconds: number): string => {
      if (seconds <= 0 || !isFinite(seconds)) return "0:00";
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const secs = Math.floor(seconds % 60);

      if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
      } else {
        return `${minutes}:${secs.toString().padStart(2, '0')}`;
      }
    };

    return {
      eta: formatETA(etaSeconds),
      speed,
      etaStable
    };
  }, [])

  // Refs for accessing current state in event handlers
  const connectionsRef = useRef<Map<string, P2PConnection>>(new Map())
  const fileMetadataRef = useRef<FileMetadata | null>(null)
  const currentFileRef = useRef<File | null>(null)
  const filePoolRef = useRef<Map<string, any>>(new Map())
  const ownedFilesRef = useRef<Map<string, File>>(new Map()) // Store files owned by current user
  const peersRef = useRef<string[]>([])
  const userRef = useRef<{ id: string; nickname: string; isHost: boolean } | null>(null)
  const downloadQueueRef = useRef<string[]>([])
  const activeDownloadRef = useRef<string | null>(null)

  const rtcConfig = {
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
  }

  // Initialize socket connection
  useEffect(() => {
    let isActive = true
    let roomSocket: any = null
    const managedSocketEvents = [
      'joined',
      'nickname-updated',
      'peer-nickname-changed',
      'peer-joined',
      'peer-left',
      'signal',
      'file-pool-add',
      'file-pool-remove',
      'file-pool-sync',
      'file-pool-peer-left',
      'disconnect'
    ]

    const connectToServer = async () => {
      try {
        const { socket, userInfo } = await signalClient.connect()
        if (!isActive) return

        roomSocket = socket
        managedSocketEvents.forEach(event => socket.off(event))

        console.log('Connected to signaling server:', socket.id)
        setIsConnected(true)
        setSocket(socket)
        setError(null)
        trackEvent('signaling_connect_success', {
          roomIdHash: hashForAnalytics(roomId)
        })

        // Join room
        socket.emit('join', roomId)
        console.log(`🚪 Joining room ${roomId}`)

        socket.on('joined', (data: any) => {
          console.log('🏠 Joined room:', data)
          console.log('📊 My socket ID:', socket.id)
          console.log('📊 All peers in room:', data.peers)
          console.log('👤 User info:', data.user)

          // Filter out ourselves from the peer list
          const otherPeers = data.peers.filter((p: { id: string; nickname: string }) => p.id !== socket.id)
          const uniqueOtherPeers = Array.from(
            new Map(otherPeers.map((peer: any) => [peer.id, peer])).values()
          ) as Array<{ id: string; nickname: string }>
          setPeers(uniqueOtherPeers.map((p) => p.id))

          console.log(`👤 Joined room, other peers:`, otherPeers.map((p: { id: string; nickname: string }) => p.id))

          // Set user info
          if (data.user) {
            setUser({
              id: data.user.id,
              nickname: data.user.nickname,
              isHost: data.user.isHost
            })
            console.log('✅ User info set:', data.user)
          }

          // Set peer nicknames
          if (data.peers) {
            const nicknames = new Map<string, string>()
            data.peers.forEach((peer: any) => {
              nicknames.set(peer.id, peer.nickname)
            })
            setPeerNicknames(nicknames)
            console.log('✅ Peer nicknames set:', nicknames)
          }

          // Get file pool from server
          console.log('📤 Requesting file pool from server')
          socket.emit('file-pool-get')

          // Handle existing peers when joining - all peers can initiate connections
          if (uniqueOtherPeers.length > 0) {
            console.log('🚀 Joining existing room, initiating connections...')
            uniqueOtherPeers.forEach((peer: { id: string; nickname: string }) => {
              console.log(`⏰ Scheduling connection to peer ${peer.id} in 1 second`)
              setTimeout(() => {
                console.log(`🚀 Now creating connection to peer ${peer.id}`)
                createConnection(peer.id, true)
              }, 1000)
            })
          }
        })

        socket.on('nickname-updated', (data: any) => {
          console.log('📥 Received nickname update:', data)
          if (data.success) {
            setUser(prev => {
              if (prev) {
                return { ...prev, nickname: data.nickname }
              }
              // 如果user为null，创建一个基本的用户对象
              return {
                id: socket.id || '',
                nickname: data.nickname,
                isHost: false
              }
            })
            console.log('✅ User nickname updated:', data.nickname)
          } else if (!data.success) {
            console.error('❌ Failed to update nickname:', data.message)
          }
        })

        socket.on('peer-nickname-changed', (data: any) => {
          console.log('📥 Received peer nickname change:', data)
          setPeerNicknames(prev => {
            const newNicknames = new Map(prev)
            newNicknames.set(data.peerId, data.nickname)
            return newNicknames
          })
          console.log('✅ Peer nickname updated:', data.peerId, data.nickname)
        })

        socket.on('peer-joined', (peer: { id: string; nickname: string }) => {
          console.log('👤 PEER-JOINED EVENT:', peer)
          console.log('👤 My current state:', { socketId: socket.id })
          setPeers(prev => prev.includes(peer.id) ? prev : [...prev, peer.id])

          // Add peer nickname
          setPeerNicknames(prev => {
            const newNicknames = new Map(prev)
            newNicknames.set(peer.id, peer.nickname || `用户${peer.id.slice(0, 8)}`)
            return newNicknames
          })
          console.log('✅ Added peer nickname:', peer.id, peer.nickname)

          console.log('🎯 Waiting for the joining peer to initiate connection:', peer.id)
        })

        socket.on('peer-left', (peerId: string) => {
          console.log('Peer left:', peerId)
          setPeers(prev => prev.filter(id => id !== peerId))

          // Clean up connection
          const conn = connections.get(peerId)
          if (conn) {
            // Clean up event listeners if they exist
            if (conn.eventListeners && conn.dataChannel) {
              conn.dataChannel.removeEventListener('open', conn.eventListeners.open)
              conn.dataChannel.removeEventListener('message', conn.eventListeners.message)
              conn.dataChannel.removeEventListener('error', conn.eventListeners.error)
              conn.dataChannel.removeEventListener('close', conn.eventListeners.close)
            }

            conn.connection.close()
            setConnections(prev => {
              const newConnections = new Map(prev)
              newConnections.delete(peerId)
              return newConnections
            })
            setConnectionStates(prev => {
              const newStates = new Map(prev)
              newStates.delete(peerId)
              return newStates
            })
          }

          // Remove files owned by the peer that left
          setFilePool(prev => {
            const newPool = new Map()
            prev.forEach((item, fileId) => {
              if (item.metadata.ownerId !== peerId) {
                newPool.set(fileId, item)
              } else {
                console.log(`📤 Removing file ${item.metadata.name} from pool - owner left`)
              }
            })
            return newPool
          })
        })

        socket.on('signal', ({ from, signal }: { from: string, signal: any }) => {
          console.log('Received signal from', from, signal.type)
          handleSignalingMessage(from, signal, socket)
        })

        socket.on('file-pool-add', (fileData: any) => {
          console.log('📥 Received file pool add from server:', fileData.metadata.name)
          console.log('📥 File data:', JSON.stringify(fileData, null, 2))

          // Add file to local file pool
          setFilePool(prev => {
            const newPool = new Map(prev)
            newPool.set(fileData.fileId, {
              metadata: fileData.metadata,
              status: fileData.status,
              downloadStatus: fileData.downloadStatus,
              downloadedBy: new Set(fileData.downloadedBy || []),
              lastUpdated: fileData.lastUpdated
            })
            return newPool
          })

          console.log('✅ File added to local pool from server:', fileData.fileId)
        })

        socket.on('file-pool-remove', (data: { fileId: string }) => {
          console.log('📥 Received file pool remove from server:', data.fileId)
          setFilePool(prev => {
            const newPool = new Map(prev)
            newPool.delete(data.fileId)
            return newPool
          })
          console.log('✅ File removed from local pool from server:', data.fileId)
        })

        socket.on('file-pool-sync', (filePoolData: any[]) => {
          console.log('📥 Received file pool sync from server:', filePoolData.length, 'files')

          // Sync file pool from server
          const newPool = new Map()
          filePoolData.forEach(item => {
            newPool.set(item.fileId, {
              file: null, // File object is not stored in server, only metadata
              metadata: item.metadata,
              status: item.status,
              downloadStatus: item.downloadStatus,
              downloadedBy: new Set(item.downloadedBy || []),
              lastUpdated: item.lastUpdated
            })
          })

          setFilePool(newPool)
          // Update filePoolRef.current immediately
          filePoolRef.current = newPool
          console.log('✅ File pool synced from server:', newPool.size, 'files')
        })

        socket.on('file-pool-peer-left', (data: { peerId: string, removedFiles: string[] }) => {
          console.log('📥 Received file pool peer left from server:', data.peerId, 'removed files:', data.removedFiles.length)

          // Remove files from local file pool
          setFilePool(prev => {
            const newPool = new Map(prev)
            data.removedFiles.forEach(fileId => {
              newPool.delete(fileId)
            })
            return newPool
          })

          console.log('✅ Files removed from local pool due to peer left:', data.removedFiles.length, 'files')
        })

        socket.on('disconnect', () => {
          console.log('Disconnected from signaling server')
          setIsConnected(false)
          setSocket(null)
        })

        return () => {
          // 不在这里断开连接，因为 signal-client 是单例，可能被其他组件使用
        }
      } catch (error) {
        console.error('Error connecting to server:', error)
        const message = error instanceof Error ? error.message : 'Failed to connect to server'
        setError(`连接服务器失败：${message}`)
        trackEvent('signaling_connect_fail', {
          roomIdHash: hashForAnalytics(roomId),
          errorCode: message
        })
        return () => {}
      }
    }

    connectToServer()

    return () => {
      isActive = false
      if (roomSocket) {
        managedSocketEvents.forEach(event => roomSocket.off(event))
      }
      // 组件卸载时不需要断开连接，因为 signal-client 是单例
    }
  }, [roomId])

  // Update refs when state changes
  useEffect(() => {
    connectionsRef.current = connections
  }, [connections])

  useEffect(() => {
    peersRef.current = peers
  }, [peers])

  useEffect(() => {
    userRef.current = user
  }, [user])

  useEffect(() => {
    fileMetadataRef.current = fileMetadata
  }, [fileMetadata])

  useEffect(() => {
    currentFileRef.current = currentFile
  }, [currentFile])

  useEffect(() => {
    filePoolRef.current = filePool
  }, [filePool])

  const createConnection = useCallback(async (peerId: string, isInitiator: boolean) => {
    console.log(`🔧 Creating connection to ${peerId} (initiator: ${isInitiator})`)

    try {
      const existing = connectionsRef.current.get(peerId)
      if (existing) {
        const connectionState = existing.connection.connectionState
        const channelState = existing.dataChannel?.readyState
        const canReuse =
          !['closed', 'failed', 'disconnected'].includes(connectionState) &&
          channelState !== 'closed'

        if (canReuse) {
          console.log(`♻️ Reusing existing connection to ${peerId}:`, {
            connectionState,
            channelState
          })
          return
        }

        if (existing.eventListeners && existing.dataChannel) {
          existing.dataChannel.removeEventListener('open', existing.eventListeners.open)
          existing.dataChannel.removeEventListener('message', existing.eventListeners.message)
          existing.dataChannel.removeEventListener('error', existing.eventListeners.error)
          existing.dataChannel.removeEventListener('close', existing.eventListeners.close)
        }
        existing.connection.close()
        connectionsRef.current.delete(peerId)
        setConnections(prev => {
          const newConnections = new Map(prev)
          newConnections.delete(peerId)
          return newConnections
        })
      }

      console.log(`🔧 Starting RTCPeerConnection creation for ${peerId}`)
      const pc = new RTCPeerConnection(rtcConfig)

      // Set up connection state handlers
      pc.onconnectionstatechange = () => {
        console.log(`🔄 Connection to ${peerId} state changed:`, pc.connectionState)
        setConnectionStates(prev => new Map(prev.set(peerId, pc.connectionState)))

        if (pc.connectionState === 'failed') {
          console.error(`❌ Connection to ${peerId} failed`)
          trackEvent('p2p_connect_fail', {
            roomIdHash: hashForAnalytics(roomId),
            errorCode: 'rtc_failed'
          })
        } else if (pc.connectionState === 'connected') {
          console.log(`✅ Connection to ${peerId} established successfully`)
          trackEvent('p2p_connect_success', {
            roomIdHash: hashForAnalytics(roomId)
          })
        }
      }

      pc.oniceconnectionstatechange = () => {
        console.log(`🧊 ICE connection to ${peerId} state changed:`, pc.iceConnectionState)
        // Also track ICE connection state
        setConnectionStates(prev => new Map(prev.set(peerId, `${pc.connectionState} (ICE: ${pc.iceConnectionState})`)))

        if (pc.iceConnectionState === 'failed') {
          console.error(`❌ ICE connection to ${peerId} failed`)
        } else if (pc.iceConnectionState === 'connected') {
          console.log(`✅ ICE connection to ${peerId} established`)
        }
      }

      pc.onicegatheringstatechange = () => {
        console.log(`🔍 ICE gathering state for ${peerId}:`, pc.iceGatheringState)
      }

      pc.onsignalingstatechange = () => {
        console.log(`📡 Signaling state for ${peerId}:`, pc.signalingState)
      }

      // Set up ICE candidate handling
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          console.log(`Sending ICE candidate to ${peerId}`)
          // 使用 signal-client 发送信号
          signalClient.connect().then(({ socket }) => {
            socket.emit('signal', {
              to: peerId,
              signal: { type: 'ice', candidate: event.candidate }
            })
            console.log(`📤 ICE candidate sent to ${peerId}`)
          })
        }
      }

      let dataChannel: RTCDataChannel | null = null

      if (isInitiator) {
        // Create data channel
        console.log(`📡 Creating data channel to ${peerId}`)
        dataChannel = pc.createDataChannel('file', { ordered: true })
        console.log(`📡 Data channel created:`, dataChannel)
        setupDataChannel(dataChannel, peerId)
      } else {
        // Wait for data channel
        console.log(`📡 Waiting for data channel from ${peerId}`)
        pc.ondatachannel = (event) => {
          console.log(`📡 Received data channel event from ${peerId}:`, event)
          dataChannel = event.channel
          console.log(`📡 Data channel received:`, dataChannel)
          setupDataChannel(dataChannel, peerId)
        }
      }

      const connection: P2PConnection = {
        peerId,
        connection: pc,
        dataChannel,
        pendingIceCandidates: []
      }

      setConnections(prev => new Map(prev.set(peerId, connection)))
      // Also update the ref immediately for synchronous access
      connectionsRef.current.set(peerId, connection)
      console.log(`💾 Connection stored for ${peerId}, total connections: ${connections.size + 1}`)

      if (isInitiator) {
        // Create offer
        console.log(`🚀 Creating offer for ${peerId}`)
        const offer = await pc.createOffer()
        console.log(`📋 Offer created for ${peerId}:`, offer.type)
        await pc.setLocalDescription(offer)
        console.log(`✅ Local description set for ${peerId}`)

        // 使用 signal-client 发送信号
        signalClient.connect().then(({ socket }) => {
          console.log(`📤 Sending offer to ${peerId} via socket`)
          socket.emit('signal', {
            to: peerId,
            signal: { type: 'offer', offer }
          })
          console.log(`📤 Offer sent to ${peerId}`)
        })
      }

    } catch (error) {
      console.error(`❌ Error creating connection to ${peerId}:`, error)
      setError(`Failed to create connection to ${peerId}`)
    }
  }, [])

  const setupDataChannel = (channel: RTCDataChannel, peerId: string) => {
    console.log(`🔗 Setting up data channel with ${peerId}`)
    console.log(`🔗 Data channel details:`, {
      id: channel.id,
      label: channel.label,
      readyState: channel.readyState,
      ordered: channel.ordered
    })

    // Add event listeners directly to the channel object
    // This ensures they are properly bound even if the channel is passed around
    const handleOpen = () => {
      console.log(`✅ Data channel opened with ${peerId}`)
      console.log(`🔍 Current state - hasFile: ${!!fileMetadataRef.current}`)

      // Update connection object
      const currentConn = connectionsRef.current.get(peerId)
      if (currentConn) {
        currentConn.dataChannel = channel
        connectionsRef.current.set(peerId, currentConn)
      }

      setConnections(prev => {
        const newConnections = new Map(prev)
        const conn = newConnections.get(peerId)
        if (conn) {
          conn.dataChannel = channel
          newConnections.set(peerId, conn)
        }
        return newConnections
      })

      // Send file pool sync to newly connected peer
      console.log(`📤 Sending file pool sync to newly connected peer ${peerId}`)
      syncFilePool(channel)
    }

    const handleMessage = (event: MessageEvent) => {
      console.log(`📥 Received data channel message from ${peerId}`)
      try {
        console.log(`📥 Message data length: ${event.data.length} bytes`)
        console.log(`📥 First 500 bytes:`, event.data.substring(0, 500))
        const message = JSON.parse(event.data)
        console.log(`📥 Message parsed successfully:`, message.type)
        handleDataChannelMessage(message, peerId, channel)
      } catch (error) {
        console.error('❌ Error parsing message:', error)
        console.error('❌ Raw message data:', event.data)
      }
    }

    const handleError = (error: Event) => {
      console.error(`❌ Data channel error with ${peerId}:`, error)
      const activeFileId = activeDownloadRef.current
      if (activeFileId && filePoolRef.current.get(activeFileId)?.metadata.ownerId === peerId) {
        failQueuedDownload(activeFileId, 'Data channel error')
      }
    }

    const handleClose = () => {
      console.log(`🔗 Data channel closed with ${peerId}`)
      const activeFileId = activeDownloadRef.current
      if (activeFileId && filePoolRef.current.get(activeFileId)?.metadata.ownerId === peerId) {
        failQueuedDownload(activeFileId, 'Data channel closed')
      }
    }

    // Add event listeners
    channel.addEventListener('open', handleOpen)
    channel.addEventListener('message', handleMessage)
    channel.addEventListener('error', handleError)
    channel.addEventListener('close', handleClose)

    // Store event listeners for cleanup
    const eventListeners = {
      open: handleOpen,
      message: handleMessage,
      error: handleError,
      close: handleClose
    }

    const currentConn = connectionsRef.current.get(peerId)
    if (currentConn) {
      currentConn.dataChannel = channel
      currentConn.eventListeners = eventListeners
      connectionsRef.current.set(peerId, currentConn)
    }

    // Store event listeners in connection object for cleanup
    setConnections(prev => {
      const newConnections = new Map(prev)
      const conn = newConnections.get(peerId)
      if (conn) {
        conn.eventListeners = eventListeners
        newConnections.set(peerId, conn)
      }
      return newConnections
    })
  }

  const handleSignalingMessage = useCallback(async (from: string, signal: any, socket: any) => {
    console.log(`📨 Handling signaling message from ${from}:`, signal.type)

    let conn = connectionsRef.current.get(from)

    // If we don't have a connection yet, create one (this happens when peer receives offer)
    if (!conn && signal.type === 'offer') {
      console.log(`🔗 Creating connection for incoming offer from ${from}`)
      try {
        await createConnection(from, false)
        conn = connectionsRef.current.get(from)

        if (!conn) {
          console.error(`❌ Failed to create connection for ${from} - connection not found after creation`)
          return
        }
        console.log(`✅ Successfully created connection for ${from}`)
      } catch (error) {
        console.error(`❌ Error creating connection for offer from ${from}:`, error)
        return
      }
    }

    if (!conn) {
      console.error(`❌ No connection found for ${from} and signal type is ${signal.type}`)
      return
    }

    console.log(`🔍 Connection state before handling ${signal.type}:`, {
      connectionState: conn.connection.connectionState,
      signalingState: conn.connection.signalingState,
      iceConnectionState: conn.connection.iceConnectionState
    })

    try {
      switch (signal.type) {
        case 'offer':
          console.log(`Received offer from ${from}`)
          await conn.connection.setRemoteDescription(signal.offer)

          // Process any queued ICE candidates
          await processQueuedIceCandidates(conn)

          const answer = await conn.connection.createAnswer()
          await conn.connection.setLocalDescription(answer)

          // 使用 signal-client 发送信号
          signalClient.connect().then(({ socket: clientSocket }) => {
            clientSocket.emit('signal', {
              to: from,
              signal: { type: 'answer', answer }
            })
            console.log(`📤 Answer sent to ${from}`)
          })
          break

        case 'answer':
          console.log(`Received answer from ${from}`)
          await conn.connection.setRemoteDescription(signal.answer)

          // Process any queued ICE candidates
          await processQueuedIceCandidates(conn)
          break

        case 'ice':
          console.log(`Received ICE candidate from ${from}`)
          // Check if remote description is set before adding ICE candidate
          if (conn.connection.remoteDescription) {
            await conn.connection.addIceCandidate(signal.candidate)
          } else {
            console.log(`Queuing ICE candidate from ${from} (no remote description yet)`)
            conn.pendingIceCandidates.push(signal.candidate)
          }
          break
      }
    } catch (error) {
      console.error('Error handling signaling message:', error)
    }
  }, [createConnection])

  const processQueuedIceCandidates = async (conn: P2PConnection) => {
    console.log(`Processing ${conn.pendingIceCandidates.length} queued ICE candidates for ${conn.peerId}`)

    for (const candidate of conn.pendingIceCandidates) {
      try {
        await conn.connection.addIceCandidate(candidate)
        console.log(`Added queued ICE candidate for ${conn.peerId}`)
      } catch (error) {
        console.error(`Error adding queued ICE candidate for ${conn.peerId}:`, error)
      }
    }

    // Clear the queue
    conn.pendingIceCandidates = []
  }

  const handleDataChannelMessage = (message: any, peerId: string, channel: RTCDataChannel) => {
    console.log(`📥 Data channel message from ${peerId}:`, message.type)

    switch (message.type) {
      case 'file-metadata':
        console.log('📄 Received file metadata:', message.data)
        setPendingMetadata(message.data)
        fileMetadataRef.current = message.data
        receivedChunks.current.set(message.data.fileId, new Map())
        setTransferProgress(prev => {
          const newProgress = new Map(prev)
          newProgress.set(`download-${message.data.fileId}`, {
            received: 0,
            total: message.data.totalChunks,
            percentage: 0,
            status: 'starting',
            receivedBytes: 0,
            totalBytes: message.data.size,
            speed: 0,
            eta: 0,
            fileName: message.data.name
          })
          return newProgress
        })
        const acceptMessage = {
          type: 'file-accepted',
          data: {
            accepted: true,
            fileId: message.data.fileId
          }
        }
        console.log(`📤 Sending file acceptance to ${peerId} for file: ${message.data.fileId}`)
        channel.send(JSON.stringify(acceptMessage))
        break

      case 'file-accepted':
        console.log('✅ Peer accepted file')
        console.log('🔍 File transfer check:', {
          hasCurrentFile: !!currentFileRef.current,
          fileName: currentFileRef.current?.name,
          fileSize: currentFileRef.current?.size
        })
        if (currentFileRef.current) {
          console.log('🚀 Starting file transfer...')
          sendFile(currentFileRef.current, peerId, channel)
        } else {
          console.log('❌ Cannot start file transfer:', {
            currentFile: !!currentFileRef.current
          })
          // 尝试从filePool中查找当前正在处理的文件
          if (fileMetadataRef.current?.fileId) {
            const fileFromPool = filePoolRef.current.get(fileMetadataRef.current.fileId)
            if (fileFromPool && fileFromPool.file) {
              console.log('📄 Found file in pool, using it for transfer:', fileFromPool.metadata.name)
              setCurrentFile(fileFromPool.file)
              currentFileRef.current = fileFromPool.file
              sendFile(fileFromPool.file, peerId, channel)
            }
          }
        }
        break

      case 'chunk':
        console.log(`📦 Received chunk ${message.data.index}`)
        handleChunkReceived(message.data, peerId)
        break

      case 'file-error':
        console.error('❌ Peer reported file transfer error:', message.data)
        if (message.data?.fileId) {
          failQueuedDownload(message.data.fileId, message.data.message || 'File transfer failed')
        }
        break

      case 'file-request':
        console.log('📄 Received file request:', message.data.fileId)
        // Handle file request - find file in ownedFilesRef
        const requestedFile = ownedFilesRef.current.get(message.data.fileId)
        if (requestedFile) {
          console.log('📄 Found requested file:', requestedFile.name)
          // Set current file and metadata
          setCurrentFile(requestedFile)
          currentFileRef.current = requestedFile
          // Get metadata from filePoolRef
          const filePoolItem = filePoolRef.current.get(message.data.fileId)
          if (filePoolItem) {
            setFileMetadata(filePoolItem.metadata)
            fileMetadataRef.current = filePoolItem.metadata
            // Send metadata first
            sendFileMetadata(channel)
          }
        } else {
          console.error('❌ Requested file not found in owned files:', message.data.fileId)
          // Log current owned files for debugging
          console.log('🔍 Current owned files:', Array.from(ownedFilesRef.current.keys()))
          if (channel.readyState === 'open') {
            channel.send(JSON.stringify({
              type: 'file-error',
              data: {
                fileId: message.data.fileId,
                message: 'Requested file is not available on the owner device'
              }
            }))
          }
        }
        break

      case 'FILE_POOL_ADD':
        console.log('📄 Received file pool add:', message.data)
        addFileToPoolFromMessage(message.data)
        break

      case 'FILE_POOL_REMOVE':
        console.log('📄 Received file pool remove:', message.data)
        removeFileFromPoolFromMessage(message.data.fileId)
        break

      case 'FILE_POOL_SYNC':
        console.log('📄 Received file pool sync:', message.data)
        syncFilePoolFromMessage(message.data)
        break

      case 'TEST':
        console.log('📄 Received test message:', message.data)
        break

      default:
        console.log('📄 Received unknown message type:', message.type)
        break
    }
  }

  const sendFileMetadata = (channel: RTCDataChannel) => {
    if (!fileMetadataRef.current) return

    const message = {
      type: 'file-metadata',
      data: fileMetadataRef.current
    }

    if (channel.readyState === 'open') {
      console.log('📤 Sending file metadata')
      channel.send(JSON.stringify(message))
    } else {
      console.log('⚠️ Data channel not open, cannot send metadata')
    }
  }

  const sendFile = async (file: File, peerId: string, channel: RTCDataChannel) => {
    const chunkSize = 32 * 1024 // 32KB chunks
    const totalChunks = Math.ceil(file.size / chunkSize)
    const activeFileId = fileMetadataRef.current?.fileId

    console.log(`📤 Sending file to ${peerId}: ${file.name} (${file.size} bytes, ${totalChunks} chunks)`)
    console.log(`🔍 Channel state:`, channel.readyState)

    if (channel.readyState !== 'open') {
      console.error(`❌ Cannot send file: data channel is ${channel.readyState}`)
      return
    }

    // Initialize peer stats for ETA tracking
    peerSendStats.current.set(peerId, {
      startTime: Date.now(),
      sentBytes: 0,
      samples: []
    })

    // Initialize progress
    setTransferProgress(prev => {
      const newProgress = new Map(prev)
      newProgress.set(peerId, {
        sent: 0,
        total: totalChunks,
        percentage: 0,
        status: 'starting',
        receivedBytes: 0,
        totalBytes: file.size,
        speed: 0,
        eta: "calculating...",
        etaStable: false
      })
      return newProgress
    })

    for (let i = 0; i < totalChunks; i++) {
      const start = i * chunkSize
      const end = Math.min(start + chunkSize, file.size)
      const chunk = file.slice(start, end)
      const arrayBuffer = await chunk.arrayBuffer()

      // Convert to base64 for JSON transmission
      const base64 = btoa(String.fromCharCode(...new Uint8Array(arrayBuffer)))

      const message = {
        type: 'chunk',
        data: {
          fileId: activeFileId,
          index: i,
          data: base64,
          isLast: i === totalChunks - 1
        }
      }

      if (channel.readyState === 'open') {
        channel.send(JSON.stringify(message))

        // Update peer stats and calculate ETA
        const sentBytes = (i + 1) * chunkSize;
        const stats = peerSendStats.current.get(peerId);
        if (stats) {
          stats.sentBytes = sentBytes;
        }

        const etaInfo = calculateHostETA(peerId, sentBytes, file.size);

        // Update progress
        const currentProgress = {
          sent: i + 1,
          total: totalChunks,
          percentage: ((i + 1) / totalChunks) * 100,
          status: i === totalChunks - 1 ? 'completed' : 'uploading',
          receivedBytes: sentBytes,
          totalBytes: file.size,
          speed: etaInfo.speed,
          eta: etaInfo.eta,
          etaStable: etaInfo.etaStable
        }

        console.log(`📊 Upload progress to ${peerId}: ${currentProgress.sent}/${currentProgress.total} chunks (${currentProgress.percentage.toFixed(1)}%)`)

        setTransferProgress(prev => {
          const newProgress = new Map(prev)
          newProgress.set(peerId, currentProgress)
          return newProgress
        })

        // Small delay to prevent overwhelming
        await new Promise(resolve => setTimeout(resolve, 10))
      }
    }

    console.log(`✅ File sent to ${peerId} - ${totalChunks} chunks transferred successfully`)

    // Mark transfer as completed
    setTransferProgress(prev => {
      const newProgress = new Map(prev)
      const currentProgress = newProgress.get(peerId)
      if (currentProgress) {
        newProgress.set(peerId, {
          ...currentProgress,
          status: 'completed',
          percentage: 100,
          eta: "0:00",
          etaStable: true
        })
      }
      return newProgress
    })

    // Clean up peer stats
    peerSendStats.current.delete(peerId)
  }

  const handleChunkReceived = (chunkData: any, peerId: string) => {
    const { index, data: base64Data, isLast, fileId } = chunkData
    const currentFileId = fileId || fileMetadataRef.current?.fileId

    console.log(`📦 Processing chunk ${index}, isLast: ${isLast}, fileId: ${currentFileId}, total chunks expected: ${fileMetadataRef.current?.totalChunks}`)

    if (!currentFileId) {
      console.error('❌ Received file chunk without a fileId')
      const activeFileId = activeDownloadRef.current
      if (activeFileId) {
        failQueuedDownload(activeFileId, 'Missing file id')
      }
      return
    }

    // Convert from base64 back to ArrayBuffer
    const binaryString = atob(base64Data)
    const bytes = new Uint8Array(binaryString.length)
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i)
    }

    // Get or create chunks map for this file
    if (!receivedChunks.current.has(currentFileId)) {
      receivedChunks.current.set(currentFileId, new Map())
    }
    const fileChunks = receivedChunks.current.get(currentFileId)
    fileChunks?.set(index, bytes.buffer)
    console.log(`💾 Stored chunk ${index} for file ${currentFileId}, total received: ${fileChunks?.size}`)

    // Update download stats with chunk size
    if (fileMetadataRef.current) {
      updateDownloadStats(currentFileId, bytes.length)

      // Calculate ETA
      const etaInfo = calculateEta(currentFileId, fileMetadataRef.current.size)

      // Update progress
      const chunkSize = 32 * 1024 // 32KB chunks
      const progress = {
        received: fileChunks?.size || 0,
        total: fileMetadataRef.current.totalChunks,
        percentage: ((fileChunks?.size || 0) / fileMetadataRef.current.totalChunks) * 100,
        status: (fileChunks?.size || 0) === fileMetadataRef.current.totalChunks ? 'completed' : 'downloading',
        receivedBytes: (fileChunks?.size || 0) * chunkSize,
        totalBytes: fileMetadataRef.current.size,
        speed: etaInfo.speed,
        eta: etaInfo.eta,
        fileName: fileMetadataRef.current.name
      }
      console.log(`📊 Download progress for file ${currentFileId}: ${progress.received}/${progress.total} chunks (${progress.percentage.toFixed(1)}%)`)

      setTransferProgress(prev => {
        const newProgress = new Map(prev)
        newProgress.set(`download-${currentFileId}`, progress)
        return newProgress
      })
    }

    // If this is the last chunk, assemble the file
    console.log(`🔍 Checking if should assemble: isLast=${isLast}, hasFileMetadata=${!!fileMetadataRef.current}, fileId=${currentFileId}`)
    if (isLast && fileMetadataRef.current && currentFileId) {
      console.log('🚀 Triggering file assembly...')
      assembleAndDownloadFile(currentFileId)
    } else if (isLast) {
      console.log('⚠️ Last chunk but no file metadata!')
    } else if (fileMetadataRef.current) {
      console.log('📄 Have metadata but not last chunk yet')
    }
  }

  const assembleAndDownloadFile = (fileId: string) => {
    const metadata = fileMetadataRef.current
    if (!metadata) return

    console.log('🔧 Assembling file...')

    // Get chunks for this specific file
    const fileChunks = receivedChunks.current.get(fileId)
    if (!fileChunks) {
      console.error('❌ No chunks available for file:', fileId)
      failQueuedDownload(fileId, 'No chunks available')
      return
    }

    const chunks: ArrayBuffer[] = []
    for (let i = 0; i < metadata.totalChunks; i++) {
      const chunk = fileChunks.get(i)
      if (chunk) {
        chunks.push(chunk)
      }
    }

    if (chunks.length !== metadata.totalChunks) {
      console.error(`❌ Incomplete chunks for file ${fileId}: ${chunks.length}/${metadata.totalChunks}`)
      failQueuedDownload(fileId, 'Incomplete file chunks')
      return
    }

    const blob = new Blob(chunks, { type: metadata.type })
    const url = URL.createObjectURL(blob)

    // Create download link
    const a = document.createElement('a')
    a.href = url
    a.download = metadata.name
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)

    // Clean up
    URL.revokeObjectURL(url)

    // Only clear chunks for this file, not all chunks
    receivedChunks.current.delete(fileId)

    // Clean up download stats for this file
    downloadStats.current.delete(fileId)

    // Update file pool download status
    setFilePool(prev => {
      const newPool = new Map(prev)
      const item = newPool.get(fileId)
      const downloaderId = userRef.current?.id || signalClient.getUserInfo()?.id || ''
      if (item) {
        newPool.set(fileId, {
          ...item,
          downloadStatus: 'completed',
          downloadedBy: downloaderId
            ? new Set([...item.downloadedBy, downloaderId])
            : new Set(item.downloadedBy)
        })
      }
      filePoolRef.current = newPool
      return newPool
    })

    // Update transfer progress for this specific file
    setTransferProgress(prev => {
      const newProgress = new Map(prev)
      const progressKey = `download-${fileId}`
      const downloadProgress = newProgress.get(progressKey)
      if (downloadProgress) {
        newProgress.set(progressKey, {
          ...downloadProgress,
          status: 'completed',
          percentage: 100
        })
      }
      return newProgress
    })

    console.log('✅ File download completed!')

    trackEvent('download_success', {
      roomIdHash: hashForAnalytics(roomId),
      fileSizeBucket: getFileSizeBucket(metadata.size),
      fileTypeCategory: getFileTypeCategory(metadata.type, metadata.name)
    })

    // Clear file metadata ref to avoid affecting next download
    fileMetadataRef.current = null
    setFileMetadata(null)
    setPendingMetadata(null)
    finishQueuedDownload(fileId)
  }

  // API methods
  const shareFile = async (file: File) => {
    try {
      console.log('🚀 Starting file share:', file.name)
      setCurrentFile(file)
      currentFileRef.current = file // Update ref immediately for synchronous access
      const metadata = await generateFileMetadata(file)
      const ownerId = user?.id || signalClient.getUserInfo()?.id || ''
      const ownedMetadata = {
        ...metadata,
        ownerId
      }
      setFileMetadata(ownedMetadata)
      fileMetadataRef.current = ownedMetadata
      setError(null)

      console.log('📋 Generated metadata:', metadata)

      // Keep uploads passive: peers receive metadata only after requesting a file.
      let sentToCount = 0
      const sendMetadataOnUpload = false
      console.log(`🔍 Checking ${connections.size} connections for ready data channels`)

      connections.forEach((conn, peerId) => {
        console.log(`🔍 Connection to ${peerId}:`, {
          hasDataChannel: !!conn.dataChannel,
          dataChannelState: conn.dataChannel?.readyState,
          peerConnectionState: conn.connection.connectionState,
          iceConnectionState: conn.connection.iceConnectionState
        })

        if (sendMetadataOnUpload && conn.dataChannel?.readyState === 'open') {
          console.log(`📤 Sending metadata to ${peerId}`)
          sendFileMetadata(conn.dataChannel)
          sentToCount++
        } else {
          console.log(`⏳ Data channel to ${peerId} not ready yet:`, conn.dataChannel?.readyState)
        }
      })

      console.log(`📤 Metadata sent to ${sentToCount} peers out of ${connections.size} connections`)

      // Add file to local file pool
      const filePoolItem = {
        metadata: ownedMetadata,
        status: 'available',
        downloadStatus: 'completed',
        downloadedBy: new Set([ownerId]),
        lastUpdated: Date.now(),
        file // Store the actual file object locally
      }

      setFilePool(prev => {
        const newPool = new Map(prev)
        newPool.set(ownedMetadata.fileId, filePoolItem)
        return newPool
      })

      // Update filePoolRef.current immediately
      filePoolRef.current.set(ownedMetadata.fileId, filePoolItem)

      // Store file in ownedFilesRef for file requests
      ownedFilesRef.current.set(ownedMetadata.fileId, file)

      // Notify server about the new file
      const { socket } = await signalClient.connect()
      {
        socket.emit('file-pool-add', {
          fileId: ownedMetadata.fileId,
          metadata: ownedMetadata,
          status: 'available',
          downloadStatus: 'completed',
          downloadedBy: [ownerId],
          lastUpdated: Date.now()
        })
        console.log('📤 File pool add event sent to server')
      }

      trackEvent('file_share_success', {
        roomIdHash: hashForAnalytics(roomId),
        fileSizeBucket: getFileSizeBucket(file.size),
        fileTypeCategory: getFileTypeCategory(file.type, file.name),
        isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : false
      })

    } catch (error) {
      console.error('Error sharing file:', error)
      const message = error instanceof Error ? error.message : 'Failed to share file'
      const userMessage = '上传失败：' + message
      setError(userMessage)
      trackEvent('file_share_fail', {
        roomIdHash: hashForAnalytics(roomId),
        fileSizeBucket: getFileSizeBucket(file.size),
        fileTypeCategory: getFileTypeCategory(file.type, file.name),
        isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
        errorCode: message
      })
      throw new Error(userMessage)
    }
  }

  function processDownloadQueue() {
    if (activeDownloadRef.current) return

    const nextFileId = downloadQueueRef.current.shift()
    if (!nextFileId) return

    activeDownloadRef.current = nextFileId
    void startDownload(nextFileId).catch(error => {
      console.error('❌ Download queue failed:', error)
      failQueuedDownload(nextFileId, error instanceof Error ? error.message : 'Download failed')
    })
  }

  function finishQueuedDownload(fileId: string) {
    if (activeDownloadRef.current === fileId) {
      activeDownloadRef.current = null
    }

    window.setTimeout(() => {
      processDownloadQueue()
    }, 0)
  }

  function setDownloadStatus(fileId: string, downloadStatus: 'idle' | 'downloading' | 'completed' | 'error') {
    setFilePool(prev => {
      const newPool = new Map(prev)
      const item = newPool.get(fileId)
      if (item) {
        newPool.set(fileId, {
          ...item,
          downloadStatus
        })
      }
      filePoolRef.current = newPool
      return newPool
    })
  }

  function failQueuedDownload(fileId: string, message: string) {
    console.error(`❌ Download failed for ${fileId}: ${message}`)
    setError(message)
    setDownloadStatus(fileId, 'error')
    receivedChunks.current.delete(fileId)
    downloadStats.current.delete(fileId)
    fileMetadataRef.current = null
    setFileMetadata(null)
    setPendingMetadata(null)

    setTransferProgress(prev => {
      const newProgress = new Map(prev)
      const progressKey = `download-${fileId}`
      const currentProgress = newProgress.get(progressKey)
      if (currentProgress) {
        newProgress.set(progressKey, {
          ...currentProgress,
          status: 'error',
          error: message
        })
      }
      return newProgress
    })

    trackEvent('download_fail', {
      roomIdHash: hashForAnalytics(roomId),
      errorCode: message
    })

    finishQueuedDownload(fileId)
  }

  async function startDownload(fileId: string) {
    console.log('📥 Starting queued file download:', fileId)

    // Find the file in the file pool
    const fileItem = filePoolRef.current.get(fileId)
    if (!fileItem) {
      failQueuedDownload(fileId, 'File not found')
      return
    }

    console.log('📄 File to download:', fileItem.metadata.name)

    const currentUserId = userRef.current?.id || signalClient.getUserInfo()?.id || ''
    if (fileItem.metadata.ownerId === currentUserId) {
      finishQueuedDownload(fileId)
      return
    }

    trackEvent('download_start', {
      roomIdHash: hashForAnalytics(roomId),
      fileSizeBucket: getFileSizeBucket(fileItem.metadata.size),
      fileTypeCategory: getFileTypeCategory(fileItem.metadata.type, fileItem.metadata.name)
    })

    setError(null)
    setDownloadStatus(fileId, 'downloading')

    // Find the owner. Only the original owner has the real File object in memory.
    const ownerId = fileItem.metadata.ownerId
    const targetPeerId = ownerId && peersRef.current.includes(ownerId) ? ownerId : null

    if (!targetPeerId) {
      failQueuedDownload(fileId, 'No peers available to download from')
      return
    }

    // Check if we have a connection to the target peer
    const conn = connectionsRef.current.get(targetPeerId)
    if (!conn || !conn.dataChannel || conn.dataChannel.readyState !== 'open') {
      failQueuedDownload(fileId, 'No active connection to peer')
      return
    }

    // Send file request
    const requestMessage = {
      type: 'file-request',
      data: {
        fileId
      }
    }

    console.log(`📤 Sending file request to ${targetPeerId} for file ${fileId}`)
    conn.dataChannel.send(JSON.stringify(requestMessage))
  }

  const downloadFile = async (fileId: string) => {
    if (activeDownloadRef.current === fileId || downloadQueueRef.current.includes(fileId)) {
      console.log('⏳ File is already in the download queue:', fileId)
      return
    }

    downloadQueueRef.current.push(fileId)
    processDownloadQueue()
  }

  const removeFileFromPool = async (fileId: string) => {
    setFilePool(prev => {
      const newPool = new Map(prev)
      newPool.delete(fileId)
      return newPool
    })
    filePoolRef.current.delete(fileId)
    ownedFilesRef.current.delete(fileId)

    try {
      const { socket } = await signalClient.connect()
      socket.emit('file-pool-remove', { fileId })
    } catch (error) {
      console.error('Failed to remove file from server pool:', error)
      setError('Failed to remove file')
    }
  }

  const clearTransferProgress = () => {
    setTransferProgress(new Map())
  }

  const setNickname = async (nickname: string) => {
    try {
      const { socket } = await signalClient.connect()
      socket.emit('set-nickname', nickname)
    } catch (error) {
      console.error('Failed to update nickname:', error)
      setError('Failed to update nickname')
    }
  }

  const syncFilePool = (channel: RTCDataChannel) => {
    if (channel.readyState !== 'open') {
      console.log('⚠️ Data channel not open, cannot sync file pool')
      return
    }

    const filePoolArray = Array.from(filePoolRef.current.values()).map(item => ({
      fileId: item.metadata.fileId,
      metadata: item.metadata,
      status: item.status,
      downloadStatus: item.downloadStatus,
      downloadedBy: Array.from(item.downloadedBy),
      lastUpdated: item.lastUpdated
    }))

    const syncMessage = {
      type: 'FILE_POOL_SYNC',
      data: filePoolArray
    }

    console.log(`📤 Sending file pool sync to peer: ${filePoolArray.length} files`)
    channel.send(JSON.stringify(syncMessage))
  }

  const addFileToPoolFromMessage = (fileData: any) => {
    console.log('📄 Adding file to pool from message:', fileData.metadata.name)

    setFilePool(prev => {
      const newPool = new Map(prev)
      newPool.set(fileData.fileId, {
        metadata: fileData.metadata,
        status: fileData.status,
        downloadStatus: fileData.downloadStatus,
        downloadedBy: new Set(fileData.downloadedBy || []),
        lastUpdated: fileData.lastUpdated
      })
      return newPool
    })
  }

  const removeFileFromPoolFromMessage = (fileId: string) => {
    console.log('📄 Removing file from pool from message:', fileId)

    setFilePool(prev => {
      const newPool = new Map(prev)
      newPool.delete(fileId)
      return newPool
    })
  }

  const syncFilePoolFromMessage = (filePoolData: any[]) => {
    console.log('📄 Syncing file pool from message:', filePoolData.length, 'files')

    if (filePoolData.length === 0) {
      console.log('Ignoring empty peer file pool sync')
      return
    }

    setFilePool(prev => {
      const mergedPool = new Map(prev)
      filePoolData.forEach(item => {
        const existing = mergedPool.get(item.fileId)
        mergedPool.set(item.fileId, {
          ...existing,
          metadata: item.metadata,
          status: item.status,
          downloadStatus: item.downloadStatus,
          downloadedBy: new Set(item.downloadedBy || []),
          lastUpdated: item.lastUpdated
        })
      })
      filePoolRef.current = mergedPool
      return mergedPool
    })
  }

  return {
    isConnected,
    peers,
    connections,
    connectionStates,
    currentFile,
    fileMetadata,
    pendingMetadata,
    transferProgress,
    error,
    filePool,
    user,
    socket,
    peerNicknames,
    hostEtaPredictors: new Map(),
    shareFile,
    addFileToPool: shareFile,
    downloadFile,
    removeFileFromPool,
    clearTransferProgress,
    setNickname
  }
}
