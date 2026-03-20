'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'
import { generateFileMetadata } from './chunking'
import { FileMetadata } from './types'
import { useEtaPredictor } from './eta/useEtaPredictor'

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

export function useP2PManager(roomId: string) {
  const [socket, setSocket] = useState<Socket | null>(null)
  const [isConnected, setIsConnected] = useState(false)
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

  const receivedChunks = useRef<Map<number, ArrayBuffer>>(new Map())
  
  // ETA predictor for download progress (peer side)
  const downloadEta = useEtaPredictor(
    'download', 
    fileMetadata?.size || 0,
    {
      windowMs: 4000,
      updateIntervalMs: 1000,
      stallTimeMs: 2000,
    }
  )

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
  const socketRef = useRef<Socket | null>(null)
  const connectionsRef = useRef<Map<string, P2PConnection>>(new Map())
  const fileMetadataRef = useRef<FileMetadata | null>(null)
  const currentFileRef = useRef<File | null>(null)
  const filePoolRef = useRef<Map<string, any>>(new Map())

  const rtcConfig = {
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
  }



  // Initialize socket connection
  useEffect(() => {
    const socketInstance = io(SIGNALING_SERVER, {
      transports: ['websocket', 'polling']
    })

    socketInstance.on('connect', () => {
      console.log('Connected to signaling server:', socketInstance.id)
      setIsConnected(true)
      setError(null)
      
      // Join room
      socketInstance.emit('join', roomId)
      console.log(`🚪 Joining room ${roomId}`)
    })

    socketInstance.on('joined', (data: any) => {
      console.log('🏠 Joined room:', data)
      console.log('📊 My socket ID:', socketInstance.id)
      console.log('📊 All peers in room:', data.peers)
      console.log('👤 User info:', data.user)
      
      // Filter out ourselves from the peer list
      const otherPeers = data.peers.filter((p: { id: string; nickname: string }) => p.id !== socketInstance.id)
      setPeers(otherPeers.map((p: { id: string; nickname: string }) => p.id))
      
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
      socketInstance.emit('file-pool-get')
      
      // Handle existing peers when joining - all peers can initiate connections
      if (otherPeers.length > 0) {
        console.log('🚀 Joining existing room, initiating connections...')
        otherPeers.forEach((peer: { id: string; nickname: string }) => {
          console.log(`⏰ Scheduling connection to peer ${peer.id} in 1 second`)
          setTimeout(() => {
            console.log(`🚀 Now creating connection to peer ${peer.id}`)
            createConnection(peer.id, true)
          }, 1000)
        })
      }
    })

    socketInstance.on('nickname-updated', (data: any) => {
      console.log('📥 Received nickname update:', data)
      if (data.success) {
        setUser(prev => {
          if (prev) {
            return { ...prev, nickname: data.nickname }
          }
          // 如果user为null，创建一个基本的用户对象
          return {
            id: socketInstance.id,
            nickname: data.nickname,
            isHost: false
          }
        })
        console.log('✅ User nickname updated:', data.nickname)
      } else if (!data.success) {
        console.error('❌ Failed to update nickname:', data.message)
      }
    })

    socketInstance.on('peer-nickname-changed', (data: any) => {
      console.log('📥 Received peer nickname change:', data)
      setPeerNicknames(prev => {
        const newNicknames = new Map(prev)
        newNicknames.set(data.peerId, data.nickname)
        return newNicknames
      })
      console.log('✅ Peer nickname updated:', data.peerId, data.nickname)
    })

    socketInstance.on('peer-joined', (peer: { id: string; nickname: string }) => {
      console.log('👤 PEER-JOINED EVENT:', peer)
      console.log('👤 My current state:', { socketId: socketInstance.id })
      setPeers(prev => [...prev, peer.id])
      
      // Add peer nickname
      setPeerNicknames(prev => {
        const newNicknames = new Map(prev)
        newNicknames.set(peer.id, peer.nickname || `用户${peer.id.slice(0, 8)}`)
        return newNicknames
      })
      console.log('✅ Added peer nickname:', peer.id, peer.nickname)
      
      // Determine if current peer should be initiator based on socket ID
      // Only the peer with smaller socket ID initiates connection to avoid conflicts
      const isInitiator = socketInstance.id && peer.id ? socketInstance.id < peer.id : false
      console.log('🎯 New peer joined, determining initiator status:', {
        mySocketId: socketInstance.id,
        peerSocketId: peer.id,
        isInitiator
      })
      
      if (isInitiator) {
        console.log('🎯 I will initiate connection to new peer:', peer.id)
        setTimeout(() => {
          console.log('🚀 Now creating connection to new peer:', peer.id)
          console.log('🔍 Socket state:', { 
            hasSocket: !!socketRef.current, 
            socketId: socketRef.current?.id,
            socketConnected: socketRef.current?.connected 
          })
          createConnection(peer.id, true)
        }, 500) // Small delay for stability
      } else {
        console.log('🎯 I will wait for connection from new peer:', peer.id)
      }
    })

    socketInstance.on('peer-left', (peerId: string) => {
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

    socketInstance.on('signal', ({ from, signal }: { from: string, signal: any }) => {
      console.log('Received signal from', from, signal.type)
      handleSignalingMessage(from, signal)
    })

    socketInstance.on('file-pool-add', (fileData: any) => {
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

    socketInstance.on('file-pool-remove', (data: { fileId: string }) => {
      console.log('📥 Received file pool remove from server:', data.fileId)
      
      // Remove file from local file pool
      setFilePool(prev => {
        const newPool = new Map(prev)
        newPool.delete(data.fileId)
        return newPool
      })
      
      console.log('✅ File removed from local pool from server:', data.fileId)
    })

    socketInstance.on('file-pool-sync', (filePoolData: any[]) => {
      console.log('📥 Received file pool sync from server:', filePoolData.length, 'files')
      
      // Sync file pool from server
      const newPool = new Map()
      filePoolData.forEach(item => {
        newPool.set(item.fileId, {
          metadata: item.metadata,
          status: item.status,
          downloadStatus: item.downloadStatus,
          downloadedBy: new Set(item.downloadedBy || []),
          lastUpdated: item.lastUpdated
        })
      })
      
      setFilePool(newPool)
      console.log('✅ File pool synced from server:', newPool.size, 'files')
    })

    socketInstance.on('file-pool-peer-left', (data: { peerId: string, removedFiles: string[] }) => {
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

    socketInstance.on('disconnect', () => {
      console.log('Disconnected from signaling server')
      setIsConnected(false)
    })

    setSocket(socketInstance)

    return () => {
      socketInstance.disconnect()
    }
  }, [roomId])

  // Update refs when state changes
  useEffect(() => {
    socketRef.current = socket
  }, [socket])
  
  useEffect(() => {
    connectionsRef.current = connections
  }, [connections])
  

  
  useEffect(() => {
    fileMetadataRef.current = fileMetadata
  }, [fileMetadata])
  
  useEffect(() => {
    currentFileRef.current = currentFile
  }, [currentFile])

  const createConnection = useCallback(async (peerId: string, isInitiator: boolean) => {
    console.log(`🔧 Creating connection to ${peerId} (initiator: ${isInitiator})`)
    
    try {
      console.log(`🔧 Starting RTCPeerConnection creation for ${peerId}`)
      const pc = new RTCPeerConnection(rtcConfig)
      
      // Set up connection state handlers
      pc.onconnectionstatechange = () => {
        console.log(`🔄 Connection to ${peerId} state changed:`, pc.connectionState)
        setConnectionStates(prev => new Map(prev.set(peerId, pc.connectionState)))
        
        if (pc.connectionState === 'failed') {
          console.error(`❌ Connection to ${peerId} failed`)
        } else if (pc.connectionState === 'connected') {
          console.log(`✅ Connection to ${peerId} established successfully`)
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
        if (event.candidate && socketRef.current) {
          console.log(`Sending ICE candidate to ${peerId}`)
          socketRef.current.emit('signal', {
            to: peerId,
            signal: { type: 'ice', candidate: event.candidate }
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
        
        if (socketRef.current) {
          console.log(`📤 Sending offer to ${peerId} via socket`)
          socketRef.current.emit('signal', {
            to: peerId,
            signal: { type: 'offer', offer }
          })
          console.log(`📤 Offer sent to ${peerId}`)
        } else {
          console.error(`❌ No socket available to send offer to ${peerId}`)
        }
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
    }

    const handleClose = () => {
      console.log(`🔗 Data channel closed with ${peerId}`)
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

  const handleSignalingMessage = useCallback(async (from: string, signal: any) => {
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
          
          if (socketRef.current) {
            socketRef.current.emit('signal', {
              to: from,
              signal: { type: 'answer', answer }
            })
          }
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
        }
        break

      case 'chunk':
        console.log(`📦 Received chunk ${message.data.index}`)
        handleChunkReceived(message.data, peerId)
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
    const { index, data: base64Data, isLast } = chunkData
    
    console.log(`📦 Processing chunk ${index}, isLast: ${isLast}, total chunks expected: ${fileMetadataRef.current?.totalChunks}`)
    
    // Convert from base64 back to ArrayBuffer
    const binaryString = atob(base64Data)
    const bytes = new Uint8Array(binaryString.length)
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i)
    }
    
    receivedChunks.current.set(index, bytes.buffer)
    console.log(`💾 Stored chunk ${index}, total received: ${receivedChunks.current.size}`)
    
    // Update ETA predictor with chunk size
    downloadEta.onChunk(bytes.length)
    
    // Update progress
    if (fileMetadataRef.current) {
      const chunkSize = 32 * 1024 // 32KB chunks
      const progress = {
        received: receivedChunks.current.size,
        total: fileMetadataRef.current.totalChunks,
        percentage: (receivedChunks.current.size / fileMetadataRef.current.totalChunks) * 100,
        status: receivedChunks.current.size === fileMetadataRef.current.totalChunks ? 'completed' : 'downloading',
        receivedBytes: receivedChunks.current.size * chunkSize,
        totalBytes: fileMetadataRef.current.size,
        speed: downloadEta.currentSpeed,
        eta: downloadEta.etaText,
        etaLowText: downloadEta.etaLowText,
        etaHighText: downloadEta.etaHighText,
        etaStable: downloadEta.stable
      }
      console.log(`📊 Download progress: ${progress.received}/${progress.total} chunks (${progress.percentage.toFixed(1)}%)`)
      
      setTransferProgress(prev => {
        const newProgress = new Map(prev)
        newProgress.set('download', progress)
        return newProgress
      })
    }
    
    // If this is the last chunk, assemble the file
    console.log(`🔍 Checking if should assemble: isLast=${isLast}, hasFileMetadata=${!!fileMetadataRef.current}`)
    if (isLast && fileMetadataRef.current) {
      console.log('🚀 Triggering file assembly...')
      assembleAndDownloadFile()
    } else if (isLast) {
      console.log('⚠️ Last chunk but no file metadata!')
    } else if (fileMetadataRef.current) {
      console.log('📄 Have metadata but not last chunk yet')
    }
  }

  const assembleAndDownloadFile = () => {
    if (!fileMetadataRef.current) return
    
    console.log('🔧 Assembling file...')
    const chunks: ArrayBuffer[] = []
    for (let i = 0; i < fileMetadataRef.current.totalChunks; i++) {
      const chunk = receivedChunks.current.get(i)
      if (chunk) {
        chunks.push(chunk)
      }
    }
    
    const blob = new Blob(chunks, { type: fileMetadataRef.current.type })
    const url = URL.createObjectURL(blob)
    
    // Create download link
    const a = document.createElement('a')
    a.href = url
    a.download = fileMetadataRef.current.name
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    
    // Clean up
    URL.revokeObjectURL(url)
    receivedChunks.current.clear()
    
    // Update file pool download status
    if (fileMetadataRef.current.fileId) {
      setFilePool(prev => {
        const newPool = new Map(prev)
        const fileId = fileMetadataRef.current?.fileId
        if (!fileId) return
        const item = newPool.get(fileId)
        if (item) {
          const fileId = fileMetadataRef.current?.fileId
          if (!fileId) return
          newPool.set(fileId, {
            ...item,
            downloadStatus: 'completed',
            downloadedBy: new Set([...item.downloadedBy, socket?.id || ''])
          })
        }
        return newPool
      })
    }
    
    console.log('✅ File download completed!')
  }

  // API methods
  const shareFile = async (file: File) => {
    try {
      console.log('🚀 Starting file share:', file.name)
      setCurrentFile(file)
      currentFileRef.current = file // Update ref immediately for synchronous access
      const metadata = await generateFileMetadata(file)
      setFileMetadata(metadata)
      setError(null)
      
      console.log('📋 Generated metadata:', metadata)
      
      // Send metadata to all connected peers with open data channels immediately
      let sentToCount = 0
      console.log(`🔍 Checking ${connections.size} connections for ready data channels`)
      
      connections.forEach((conn, peerId) => {
        console.log(`🔍 Connection to ${peerId}:`, {
          hasDataChannel: !!conn.dataChannel,
          dataChannelState: conn.dataChannel?.readyState,
          peerConnectionState: conn.connection.connectionState,
          iceConnectionState: conn.connection.iceConnectionState
        })
        
        if (conn.dataChannel?.readyState === 'open') {
          console.log(`📤 Sending metadata to ${peerId}`)
          sendFileMetadata(conn.dataChannel)
          sentToCount++
        } else {
          console.log(`⏳ Data channel to ${peerId} not ready yet:`, conn.dataChannel?.readyState)
        }
      })
      
      console.log(`📤 Metadata sent to ${sentToCount} peers out of ${connections.size} connections`)
      
      if (sentToCount === 0 && connections.size > 0) {
        console.log('⏳ No peers ready yet, metadata will be sent automatically when data channels open')
        
        // Debug: Show detailed connection diagnostics
        console.log('🔍 DIAGNOSTIC - Connection Details:')
        connections.forEach((conn, peerId) => {
          console.log(`  Peer ${peerId}:`, {
            signalingState: conn.connection.signalingState,
            connectionState: conn.connection.connectionState,
            iceConnectionState: conn.connection.iceConnectionState,
            iceGatheringState: conn.connection.iceGatheringState,
            hasLocalDescription: !!conn.connection.localDescription,
            hasRemoteDescription: !!conn.connection.remoteDescription,
            dataChannelState: conn.dataChannel?.readyState,
            pendingIceCandidates: conn.pendingIceCandidates.length
          })
        })
      }
      
    } catch (error) {
      console.error('Error sharing file:', error)
      setError('Failed to share file')
    }
  }

  const acceptFile = (metadata: FileMetadata) => {
    console.log('✅ Accepting file:', metadata.name)
    setPendingMetadata(null)
    setFileMetadata(metadata)
    fileMetadataRef.current = metadata // Update ref immediately for synchronous access
    receivedChunks.current.clear()
    
    // Initialize download progress
    setTransferProgress(prev => {
      const newProgress = new Map(prev)
      newProgress.set('download', {
        received: 0,
        total: metadata.totalChunks,
        percentage: 0,
        status: 'starting',
        receivedBytes: 0, // Changed from bytesTransferred
        totalBytes: metadata.size,
        speed: 0,
        eta: 0
      })
      return newProgress
    })
    
    // Send acceptance to host
    connections.forEach((conn, peerId) => {
      if (conn.dataChannel?.readyState === 'open') {
        const message = {
          type: 'file-accepted',
          data: { accepted: true }
        }
        console.log(`📤 Sending file acceptance to ${peerId}`)
        conn.dataChannel.send(JSON.stringify(message))
      }
    })
  }

  const rejectFile = () => {
    console.log('❌ Rejecting file')
    setPendingMetadata(null)
  }

  // File pool functions
  const syncFilePool = (channel: RTCDataChannel) => {
    if (channel.readyState !== 'open') {
      console.log('⏳ Data channel not open for sync')
      return
    }

    const filePoolArray = Array.from(filePool.entries()).map(([fileId, item]) => ({
      fileId,
      metadata: item.metadata,
      status: item.status,
      downloadStatus: item.downloadStatus,
      downloadedBy: Array.from(item.downloadedBy || []),
      lastUpdated: item.lastUpdated
    }))

    const message = {
      type: 'FILE_POOL_SYNC',
      data: filePoolArray
    }

    try {
      channel.send(JSON.stringify(message))
      console.log('📤 Sent file pool sync:', filePoolArray.length, 'files')
    } catch (error) {
      console.error('❌ Error sending file pool sync:', error)
    }
  }

  const addFileToPoolFromMessage = (fileData: any) => {
    setFilePool(prev => {
      const newPool = new Map(prev)
      newPool.set(fileData.fileId, {
        metadata: fileData.metadata,
        status: 'available',
        downloadStatus: 'idle',
        downloadedBy: new Set(fileData.downloadedBy || []),
        lastUpdated: Date.now()
      })
      return newPool
    })
  }

  const removeFileFromPoolFromMessage = (fileId: string) => {
    setFilePool(prev => {
      const newPool = new Map(prev)
      newPool.delete(fileId)
      return newPool
    })
  }

  const syncFilePoolFromMessage = (filePoolData: any[]) => {
    // Only sync if we're receiving files from another peer
    // This prevents new users with empty pools from clearing existing files
    if (filePoolData.length === 0) {
      console.log('📥 Received empty file pool sync - ignoring')
      return
    }

    const newPool = new Map()
    filePoolData.forEach(item => {
      newPool.set(item.fileId, {
        metadata: item.metadata,
        status: item.status,
        downloadStatus: item.downloadStatus,
        downloadedBy: new Set(item.downloadedBy || []),
        lastUpdated: item.lastUpdated
      })
    })
    
    // Merge with existing pool instead of replacing
    // This ensures we don't lose files from other peers
    setFilePool(prev => {
      const mergedPool = new Map(prev)
      newPool.forEach((item, fileId) => {
        mergedPool.set(fileId, item)
      })
      return mergedPool
    })
    console.log('📥 Synced file pool:', newPool.size, 'files merged with existing pool')
  }

  const addFileToPool = async (file: File) => {
    try {
      console.log('🚀 Adding file to pool:', file.name)
      const metadata = await generateFileMetadata(file)
      metadata.ownerId = socket?.id || ''

      const fileItem = {
        fileId: metadata.fileId,
        metadata,
        status: 'available',
        downloadStatus: 'idle',
        downloadedBy: [],
        lastUpdated: Date.now()
      }

      // Add to server-side file pool
      if (socket) {
        console.log('📤 Sending file pool add to server')
        console.log('📤 File data:', JSON.stringify(fileItem, null, 2))
        socket.emit('file-pool-add', fileItem)
        console.log('✅ File add request sent to server')
      } else {
        console.error('❌ Cannot add file - not connected to server')
        setError('Not connected to server')
        return
      }

      // Add to local file pool immediately for UI feedback
      setFilePool(prev => {
        const newPool = new Map(prev)
        newPool.set(metadata.fileId, {
          metadata,
          status: 'available',
          downloadStatus: 'idle',
          downloadedBy: new Set(),
          lastUpdated: Date.now()
        })
        return newPool
      })

      console.log('✅ File added to local pool:', metadata.fileId)
    } catch (error) {
      console.error('Error adding file to pool:', error)
      setError('Failed to add file to pool')
    }
  }

  const removeFileFromPool = (fileId: string) => {
    const fileItem = filePool.get(fileId)
    if (!fileItem) return

    // Check if current user is the owner
    if (fileItem.metadata.ownerId !== socket?.id) {
      console.error('❌ Cannot remove file - not the owner')
      return
    }

    // Remove from server-side file pool
    if (socket) {
      console.log('📤 Sending file pool remove to server')
      console.log('📤 File ID:', fileId)
      socket.emit('file-pool-remove', { fileId })
      console.log('✅ File remove request sent to server')
    } else {
      console.error('❌ Cannot remove file - not connected to server')
      setError('Not connected to server')
      return
    }

    // Remove from local file pool immediately for UI feedback
    setFilePool(prev => {
      const newPool = new Map(prev)
      newPool.delete(fileId)
      return newPool
    })

    console.log('✅ File removed from local pool:', fileId)
  }

  const downloadFile = async (fileId: string, ownerId: string) => {
    try {
      console.log('🚀 Downloading file:', fileId, 'from owner:', ownerId)
      
      // Update download status to 'downloading'
      setFilePool(prev => {
        const newPool = new Map(prev)
        const item = newPool.get(fileId)
        if (item) {
          newPool.set(fileId, {
            ...item,
            downloadStatus: 'downloading'
          })
        }
        return newPool
      })
      
      // Find the connection to the owner using connectionsRef.current for real-time access
      const conn = connectionsRef.current.get(ownerId)
      if (!conn) {
        console.error('❌ No connection to file owner')
        setError('No connection to file owner')
        // Reset download status to 'idle' on error
        setFilePool(prev => {
          const newPool = new Map(prev)
          const item = newPool.get(fileId)
          if (item) {
            newPool.set(fileId, {
              ...item,
              downloadStatus: 'idle'
            })
          }
          return newPool
        })
        return
      }

      if (!conn.dataChannel || conn.dataChannel.readyState !== 'open') {
        console.error('❌ Data channel not open:', conn.dataChannel?.readyState)
        setError('Data channel not open')
        // Reset download status to 'idle' on error
        setFilePool(prev => {
          const newPool = new Map(prev)
          const item = newPool.get(fileId)
          if (item) {
            newPool.set(fileId, {
              ...item,
              downloadStatus: 'idle'
            })
          }
          return newPool
        })
        return
      }

      // Send file request
      const message = {
        type: 'file-request',
        data: { fileId }
      }
      try {
        conn.dataChannel.send(JSON.stringify(message))
        console.log('📤 Sent file request to owner:', ownerId)
      } catch (sendError) {
        console.error('❌ Error sending file request:', sendError)
        setError('Failed to send file request')
        // Reset download status to 'idle' on error
        setFilePool(prev => {
          const newPool = new Map(prev)
          const item = newPool.get(fileId)
          if (item) {
            newPool.set(fileId, {
              ...item,
              downloadStatus: 'idle'
            })
          }
          return newPool
        })
      }
    } catch (error) {
      console.error('Error downloading file:', error)
      setError('Failed to download file')
      // Reset download status to 'error' on error
      setFilePool(prev => {
        const newPool = new Map(prev)
        const item = newPool.get(fileId)
        if (item) {
          newPool.set(fileId, {
            ...item,
            downloadStatus: 'error'
          })
        }
        return newPool
      })
    }
  }

  // Set user nickname
  const setNickname = useCallback((newNickname: string) => {
    if (!socket) {
      console.error('❌ Cannot set nickname - not connected to server')
      return
    }
    
    console.log('📤 Setting nickname:', newNickname)
    socket.emit('set-nickname', newNickname)
  }, [socket])

  return {
    isConnected,
    peers,
    error,
    currentFile,
    fileMetadata,
    pendingMetadata,
    transferProgress,
    connections,
    connectionStates,
    shareFile,
    acceptFile,
    rejectFile,
    downloadEta,
    hostEtaPredictors: peerSendStats,
    socket,
    filePool,
    addFileToPool,
    removeFileFromPool,
    downloadFile,
    user,
    peerNicknames,
    setNickname
  }
}

// Utility functions for room management
export const clearP2PStorage = () => {
  if (typeof window === 'undefined') return
  // Clear all p2p related localStorage keys
  const allKeys = Object.keys(localStorage).filter(key => key.startsWith('p2p-'))
  allKeys.forEach(key => {
    localStorage.removeItem(key)
  })
  console.log(`🧹 Cleared all P2P storage data`)
}