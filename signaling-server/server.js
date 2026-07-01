const express = require("express");
const { createServer } = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

const app = express();
const server = createServer(app);

// CORS configuration
app.use(
  cors({
    origin: true, // Allow all origins in development
    methods: ["GET", "POST"],
    credentials: true,
  })
);

const io = new Server(server, {
  cors: {
    origin: true, // Allow all origins in development
    methods: ["GET", "POST"],
    credentials: true,
  },
  transports: ["websocket", "polling"],
});

// Room and peer management
const rooms = new Map();
const peerToRoom = new Map();
const peerToNickname = new Map(); // Map of socket ID to nickname
const roomToNicknames = new Map(); // Map of room ID to set of nicknames

// Room management helper functions
function createRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      id: roomId,
      host: null,
      peers: new Set(),
      fileId: null,
      filePool: new Map(), // File pool for the room
      nicknames: new Set(), // Set of nicknames in the room
      createdAt: Date.now(),
      lastActivity: Date.now(),
    });
    roomToNicknames.set(roomId, new Set());
  }
  return rooms.get(roomId);
}

function addPeerToRoom(roomId, socketId, isHost = false) {
  const room = createRoom(roomId);

  // Only assign host if room is empty OR if explicitly requested to be host
  if (room.peers.size === 0) {
    room.host = socketId;
    console.log(`🎯 ${socketId} becomes HOST of room ${roomId} (first peer)`);
  } else if (isHost && room.host !== socketId) {
    // Allow explicit host takeover only if current host is not in room
    const currentHostInRoom = room.peers.has(room.host);
    if (!currentHostInRoom) {
      room.host = socketId;
      console.log(`🎯 ${socketId} becomes HOST of room ${roomId} (takeover)`);
    } else {
      console.log(
        `⚠️ ${socketId} tried to become host but ${room.host} is still active`
      );
    }
  }

  room.peers.add(socketId);
  room.lastActivity = Date.now();
  peerToRoom.set(socketId, roomId);
  // Generate default nickname for new user
  let defaultNickname = `用户${Math.floor(Math.random() * 10000)}`;
  let counter = 1;
  while (room.nicknames.has(defaultNickname)) {
    defaultNickname = `用户${Math.floor(Math.random() * 10000)}`;
    counter++;
  }
  
  // Set nickname for the peer
  peerToNickname.set(socketId, defaultNickname);
  room.nicknames.add(defaultNickname);
  roomToNicknames.get(roomId)?.add(defaultNickname);
  
  console.log(`👤 Assigned nickname "${defaultNickname}" to ${socketId} in room ${roomId}`);

  console.log(
    `📊 Room ${roomId}: host=${room.host}, peers=${Array.from(room.peers).join(
      ", "
    )}`
  );

  return room;
}

function removePeerFromRoom(socketId) {
  const roomId = peerToRoom.get(socketId);
  if (!roomId) return null;

  const room = rooms.get(roomId);
  if (!room) return null;

  room.peers.delete(socketId);
  peerToRoom.delete(socketId);

  // Remove nickname from maps
  const nickname = peerToNickname.get(socketId);
  if (nickname) {
    peerToNickname.delete(socketId);
    room.nicknames.delete(nickname);
    roomToNicknames.get(roomId)?.delete(nickname);
    console.log(`👤 Removed nickname "${nickname}" from ${socketId} in room ${roomId}`);
  }

  // If host left, assign new host
  if (room.host === socketId && room.peers.size > 0) {
    room.host = room.peers.values().next().value;
  }

  // Clean up empty rooms immediately
  if (room.peers.size === 0) {
    console.log(`🏠 Destroying room ${roomId} - no peers left`);
    rooms.delete(roomId);
    roomToNicknames.delete(roomId);
    return null;
  }

  room.lastActivity = Date.now();
  return room;
}

function getRoomPeers(roomId) {
  const room = rooms.get(roomId);
  if (!room) return [];

  return Array.from(room.peers).map(peerId => ({
    id: peerId,
    nickname: peerToNickname.get(peerId) || `用户${peerId.slice(0, 8)}`,
    isHost: peerId === room.host
  }));
}

function setPeerNickname(socketId, newNickname) {
  const roomId = peerToRoom.get(socketId);
  if (!roomId) return { success: false, message: 'Not in a room' };

  const room = rooms.get(roomId);
  if (!room) return { success: false, message: 'Room not found' };

  // Check if nickname is already in use
  if (room.nicknames.has(newNickname)) {
    return { success: false, message: 'Nickname already in use' };
  }

  // Remove old nickname
  const oldNickname = peerToNickname.get(socketId);
  if (oldNickname) {
    room.nicknames.delete(oldNickname);
    roomToNicknames.get(roomId)?.delete(oldNickname);
  }

  // Set new nickname
  peerToNickname.set(socketId, newNickname);
  room.nicknames.add(newNickname);
  roomToNicknames.get(roomId)?.add(newNickname);

  console.log(`👤 Updated nickname for ${socketId}: ${oldNickname} -> ${newNickname}`);
  return { success: true, message: 'Nickname updated successfully' };
}

// File pool management functions
function addFileToRoomPool(roomId, fileData) {
  const room = rooms.get(roomId);
  if (!room) return false;

  room.filePool.set(fileData.fileId, fileData);
  room.lastActivity = Date.now();
  console.log(`📄 Added file ${fileData.metadata.name} to room ${roomId} pool`);
  return true;
}

function removeFileFromRoomPool(roomId, fileId, peerId) {
  const room = rooms.get(roomId);
  if (!room) return false;

  const fileData = room.filePool.get(fileId);
  if (!fileData) return false;

  // Only allow the owner to remove the file
  if (fileData.metadata.ownerId !== peerId) {
    console.log(`⚠️  ${peerId} tried to remove file ${fileId} but is not the owner`);
    return false;
  }

  room.filePool.delete(fileId);
  room.lastActivity = Date.now();
  console.log(`📄 Removed file ${fileId} from room ${roomId} pool`);
  return true;
}

function getRoomFilePool(roomId) {
  const room = rooms.get(roomId);
  if (!room) return [];

  return Array.from(room.filePool.values());
}

function removePeerFilesFromPool(roomId, peerId) {
  const room = rooms.get(roomId);
  if (!room) return;

  const filesToRemove = [];
  room.filePool.forEach((fileData, fileId) => {
    if (fileData.metadata.ownerId === peerId) {
      filesToRemove.push(fileId);
    }
  });

  filesToRemove.forEach(fileId => {
    room.filePool.delete(fileId);
    console.log(`📄 Removed file ${fileId} from room ${roomId} pool - owner left`);
  });

  if (filesToRemove.length > 0) {
    room.lastActivity = Date.now();
  }
  return filesToRemove;
}

// Socket.IO connection handling
io.on("connection", (socket) => {
  console.log(`Client connected: ${socket.id}`);

  socket.on("get-user-info", () => {
    const nickname =
      peerToNickname.get(socket.id) || `User_${socket.id.slice(0, 8)}`;

    socket.emit("user-info", {
      success: true,
      user: {
        id: socket.id,
        nickname,
        isHost: false,
        ip: socket.handshake.address,
      },
    });
  });

  socket.on("create-room", ({ roomId } = {}) => {
    try {
      if (!roomId || typeof roomId !== "string" || roomId.length !== 8) {
        socket.emit("create-room-response", {
          success: false,
          message: "Invalid room ID",
        });
        return;
      }

      if (rooms.has(roomId)) {
        socket.emit("create-room-response", {
          success: false,
          message: "Room already exists",
        });
        return;
      }

      createRoom(roomId);
      socket.emit("create-room-response", {
        success: true,
        roomId,
        hostId: socket.id,
        peers: [],
      });
    } catch (error) {
      console.error("Error creating room:", error);
      socket.emit("create-room-response", {
        success: false,
        message: "Failed to create room",
      });
    }
  });

  socket.on("join-room", ({ roomId } = {}) => {
    try {
      if (!roomId || typeof roomId !== "string" || roomId.length !== 8) {
        socket.emit("join-room-response", {
          success: false,
          message: "Invalid room ID",
        });
        return;
      }

      const room = rooms.get(roomId);
      if (!room) {
        socket.emit("join-room-response", {
          success: false,
          message: "Room not found",
        });
        return;
      }

      socket.emit("join-room-response", {
        success: true,
        roomId,
        hostId: room.host,
        peers: getRoomPeers(roomId),
      });
    } catch (error) {
      console.error("Error joining room:", error);
      socket.emit("join-room-response", {
        success: false,
        message: "Failed to join room",
      });
    }
  });

  // Join room
  socket.on("join", (roomId, options = {}) => {
    try {
      console.log(`${socket.id} joining room: ${roomId}`, options);

      // Validate room ID
      if (!roomId || typeof roomId !== "string" || roomId.length !== 8) {
        socket.emit("error", "Invalid room ID");
        return;
      }

      const currentRoomId = peerToRoom.get(socket.id);

      if (currentRoomId === roomId) {
        const existingRoom = rooms.get(roomId);
        if (existingRoom) {
          socket.join(roomId);
          const peers = getRoomPeers(roomId);
          const isHost = existingRoom.host === socket.id;
          const currentUser = peers.find((p) => p.id === socket.id);

          socket.emit("joined", {
            roomId,
            peers: peers.filter((p) => p.id !== socket.id),
            isHost,
            user: currentUser || {
              id: socket.id,
              nickname:
                peerToNickname.get(socket.id) ||
                `用户${socket.id.slice(0, 8)}`,
              isHost,
            },
          });
          socket.emit("file-pool-sync", getRoomFilePool(roomId));

          console.log(
            `${socket.id} already joined room ${roomId}; sent current state`
          );
          return;
        }

        peerToRoom.delete(socket.id);
      }

      // Leave current room if in a different one
      if (currentRoomId) {
        socket.leave(currentRoomId);
        removePeerFromRoom(socket.id);
      }

      // Join new room
      socket.join(roomId);
      const room = addPeerToRoom(
        roomId,
        socket.id,
        options.preferHost || false
      );
      const peers = getRoomPeers(roomId);
      const isHost = room.host === socket.id;
      const currentUser = peers.find(p => p.id === socket.id);

      console.log(`👤 Current user info:`, currentUser);
      console.log(`👤 All peers:`, peers);

      // Notify the joining peer
      socket.emit("joined", {
        roomId,
        peers: peers.filter((p) => p.id !== socket.id), // Exclude self
        isHost,
        user: currentUser || {
          id: socket.id,
          nickname: peerToNickname.get(socket.id) || `用户${socket.id.slice(0, 8)}`,
          isHost
        }, // Send current user info
      });

      // Notify other peers in the room
      socket.to(roomId).emit("peer-joined", {
        id: socket.id,
        nickname: peerToNickname.get(socket.id) || `用户${socket.id.slice(0, 8)}`,
        isHost,
        joinedAt: Date.now(),
      });

      console.log(
        `${socket.id} joined room ${roomId} as ${isHost ? "host" : "peer"}`
      );
      console.log(`Room ${roomId} now has ${room.peers.size} peers`);
    } catch (error) {
      console.error("Error joining room:", error);
      socket.emit("error", "Failed to join room");
    }
  });

  // Leave room
  socket.on("leave", (roomId) => {
    try {
      console.log(`${socket.id} leaving room: ${roomId}`);

      socket.leave(roomId);
      const room = removePeerFromRoom(socket.id);

      if (room) {
        // Notify other peers
        socket.to(roomId).emit("peer-left", socket.id);
        console.log(`${socket.id} left room ${roomId}`);
      }
    } catch (error) {
      console.error("Error leaving room:", error);
    }
  });

  // Handle signaling messages
  socket.on("signal", (data) => {
    try {
      const { to, signal } = data;

      if (!to || !signal) {
        socket.emit("error", "Invalid signal data");
        return;
      }

      console.log(`Relaying ${signal.type} from ${socket.id} to ${to}`);

      // Relay signaling message to target peer
      socket.to(to).emit("signal", {
        from: socket.id,
        signal,
      });
    } catch (error) {
      console.error("Error handling signal:", error);
      socket.emit("error", "Failed to relay signal");
    }
  });

  // Handle file sharing status
  socket.on("file-status", (data) => {
    try {
      const roomId = peerToRoom.get(socket.id);
      if (!roomId) return;

      const room = rooms.get(roomId);
      if (!room || room.host !== socket.id) return;

      // Update room file status
      if (data.fileId) {
        room.fileId = data.fileId;
      }

      // Broadcast file status to all peers in room
      socket.to(roomId).emit("file-status", data);
    } catch (error) {
      console.error("Error handling file status:", error);
    }
  });

  // Handle file pool operations
  socket.on("file-pool-add", (fileData) => {
    try {
      const roomId = peerToRoom.get(socket.id);
      if (!roomId) return;

      console.log(`📄 Received file pool add from ${socket.id} in room ${roomId}`);
      console.log(`📄 File: ${fileData.metadata.name}, ID: ${fileData.fileId}`);

      // Add file to room pool
      const success = addFileToRoomPool(roomId, fileData);
      if (success) {
        // Broadcast file pool add to all peers in room
        socket.to(roomId).emit("file-pool-add", fileData);
        console.log(`📤 Broadcasted file pool add to room ${roomId}`);
      } else {
        console.error(`❌ Failed to add file to room ${roomId} pool`);
      }
    } catch (error) {
      console.error("Error handling file pool add:", error);
    }
  });

  // Handle nickname setting
  socket.on("set-nickname", (newNickname) => {
    try {
      console.log(`👤 ${socket.id} attempting to set nickname: ${newNickname}`);
      
      const result = setPeerNickname(socket.id, newNickname);
      
      if (result.success) {
        const roomId = peerToRoom.get(socket.id);
        if (roomId) {
          // Emit to the user that nickname was updated
          socket.emit("nickname-updated", {
            success: true,
            nickname: newNickname,
          });
          
          // Broadcast to other peers in the room that this user's nickname changed
          socket.to(roomId).emit("peer-nickname-changed", {
            peerId: socket.id,
            nickname: newNickname,
          });
          
          console.log(`📢 Broadcasted nickname change for ${socket.id} to room ${roomId}`);
        }
      } else {
        socket.emit("nickname-updated", {
          success: false,
          message: result.message,
        });
      }
      
    } catch (error) {
      console.error("Error handling set-nickname event:", error);
      socket.emit("nickname-updated", {
        success: false,
        message: "An error occurred while updating nickname",
      });
    }
  });

  socket.on("file-pool-remove", (data) => {
    try {
      const roomId = peerToRoom.get(socket.id);
      if (!roomId) return;

      const { fileId } = data;
      console.log(`📄 Received file pool remove from ${socket.id} in room ${roomId}`);
      console.log(`📄 File ID: ${fileId}`);

      // Remove file from room pool
      const success = removeFileFromRoomPool(roomId, fileId, socket.id);
      if (success) {
        // Broadcast file pool remove to all peers in room
        socket.to(roomId).emit("file-pool-remove", data);
        console.log(`📤 Broadcasted file pool remove to room ${roomId}`);
      } else {
        console.error(`❌ Failed to remove file from room ${roomId} pool`);
      }
    } catch (error) {
      console.error("Error handling file pool remove:", error);
    }
  });

  socket.on("file-pool-get", () => {
    try {
      const roomId = peerToRoom.get(socket.id);
      if (!roomId) return;

      console.log(`📄 Received file pool get from ${socket.id} in room ${roomId}`);

      // Get room file pool
      const filePool = getRoomFilePool(roomId);
      // Send file pool to requesting peer
      socket.emit("file-pool-sync", filePool);
      console.log(`📤 Sent file pool to ${socket.id}, ${filePool.length} files`);
    } catch (error) {
      console.error("Error handling file pool get:", error);
    }
  });

  // Handle host reconnection
  socket.on("host-reconnect", (data) => {
    try {
      const { roomId, fileId } = data;

      if (!roomId) return;

      const room = rooms.get(roomId);
      if (!room) return;

      // Rejoin as host
      socket.join(roomId);
      room.host = socket.id;
      room.peers.add(socket.id);
      peerToRoom.set(socket.id, roomId);

      if (fileId) {
        room.fileId = fileId;
      }

      // Notify all peers that host has rejoined
      socket.to(roomId).emit("host-rejoined", {
        fileId: room.fileId,
      });

      console.log(
        `Host ${socket.id} rejoined room ${roomId} with file ${fileId}`
      );
    } catch (error) {
      console.error("Error handling host reconnect:", error);
    }
  });

  // Handle disconnection
  socket.on("disconnect", (reason) => {
    try {
      console.log(`Client disconnected: ${socket.id} (${reason})`);

      const roomId = peerToRoom.get(socket.id);
      if (roomId) {
        const room = removePeerFromRoom(socket.id);

        if (room) {
          const wasHost = room.host === socket.id;

          // Remove files owned by the disconnected peer
          const removedFiles = removePeerFilesFromPool(roomId, socket.id);
          
          // Notify remaining peers
          socket.to(roomId).emit("peer-left", socket.id);

          // Broadcast file pool changes if files were removed
          if (removedFiles.length > 0) {
            socket.to(roomId).emit("file-pool-peer-left", {
              peerId: socket.id,
              removedFiles
            });
            console.log(`📤 Broadcasted file pool changes to room ${roomId}`);
          }

          if (wasHost) {
            // Notify peers that host went offline
            socket.to(roomId).emit("host-status", { isOnline: false });
          }

          console.log(`Peer ${socket.id} removed from room ${roomId}`);
        }
      }
    } catch (error) {
      console.error("Error handling disconnect:", error);
    }
  });
});

// Health check endpoint
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    rooms: rooms.size,
    connections: io.sockets.sockets.size,
    uptime: process.uptime(),
  });
});

// Room stats endpoint
app.get("/stats", (req, res) => {
  const roomStats = Array.from(rooms.entries()).map(([id, room]) => ({
    id,
    peers: room.peers.size,
    host: room.host,
    hasFile: !!room.fileId,
    createdAt: room.createdAt,
    lastActivity: room.lastActivity,
  }));

  res.json({
    totalRooms: rooms.size,
    totalConnections: io.sockets.sockets.size,
    rooms: roomStats,
  });
});

// Cleanup old empty rooms periodically
setInterval(() => {
  const now = Date.now();
  const maxAge = 24 * 60 * 60 * 1000; // 24 hours

  for (const [roomId, room] of rooms.entries()) {
    if (room.peers.size === 0 && now - room.lastActivity > maxAge) {
      rooms.delete(roomId);
      console.log(`Cleaned up old room: ${roomId}`);
    }
  }
}, 60 * 60 * 1000); // Run every hour

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`🚀 P2P Signaling Server running on port ${PORT}`);
  
  // Use Railway URL if available, fallback to localhost for development
  const isProduction = process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT;
  const baseUrl = isProduction && process.env.RAILWAY_PUBLIC_DOMAIN 
    ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
    : `http://localhost:${PORT}`;
  
  console.log(`🌐 Server URL: ${baseUrl}`);
  console.log(`💡 Health check: ${baseUrl}/health`);
  console.log(`📊 Stats: ${baseUrl}/stats`);
});
