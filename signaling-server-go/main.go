package main

import (
	"encoding/json"
	"fmt"
	"log"
	"math/rand"
	"net/http"
	"sync"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

// 用户实体
type User struct {
	ID       string
	Nickname string
	IP       string
	IsHost   bool
	Conn     *websocket.Conn
}

// 房间结构
type Room struct {
	ID           string
	Host         string
	Peers        map[string]bool
	Users        map[string]*User           // 管理房间内所有用户
	Connections  map[string]*websocket.Conn // 管理房间内所有 websocket 连接
	FilePool     map[string]FileData
	Nicknames    map[string]bool
	CreatedAt    time.Time
	LastActivity time.Time
}

// 文件数据结构
type FileData struct {
	FileID         string       `json:"fileId"`
	Metadata       FileMetadata `json:"metadata"`
	Status         string       `json:"status"`
	DownloadStatus string       `json:"downloadStatus"`
	DownloadedBy   []string     `json:"downloadedBy"`
	LastUpdated    int64        `json:"lastUpdated"`
}

// 文件元数据结构
type FileMetadata struct {
	FileID      string `json:"fileId"`
	Name        string `json:"name"`
	Size        int64  `json:"size"`
	Type        string `json:"type"`
	ChunkSize   int    `json:"chunkSize"`
	TotalChunks int    `json:"totalChunks"`
	SHA256      string `json:"sha256,omitempty"`
	CreatedAt   int64  `json:"createdAt"`
	OwnerID     string `json:"ownerId"`
	FilePath    string `json:"filePath,omitempty"`
	UploadedAt  int64  `json:"uploadedAt"`
}

// Socket.io 消息结构
type SocketMessage struct {
	Type string          `json:"type"`
	Data json.RawMessage `json:"data"`
	Nsp  string          `json:"nsp"`
	ID   int             `json:"id,omitempty"`
}

// 加入房间消息
type JoinMessage struct {
	RoomID string `json:"roomId"`
}

// 信令消息
type SignalMessage struct {
	To     string          `json:"to"`
	Signal json.RawMessage `json:"signal"`
}

// 昵称消息
type NicknameMessage struct {
	Nickname string `json:"nickname"`
}

// 用户信息更新消息
type UpdateUserMessage struct {
	Nickname string `json:"nickname"`
	// 可以添加其他用户信息字段
}

// 房间信息
type RoomInfo struct {
	User struct {
		ID       string `json:"id"`
		Nickname string `json:"nickname"`
		IsHost   bool   `json:"isHost"`
	} `json:"user"`
	Peers []PeerInfo `json:"peers"`
}

// 对等点信息
type PeerInfo struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
	IsHost   bool   `json:"isHost"`
}

// 全局变量
var (
	rooms          = make(map[string]*Room)
	peerToRoom     = make(map[string]string)
	peerToNickname = make(map[string]string)
	mutex          sync.RWMutex
	upgrader       = websocket.Upgrader{
		CheckOrigin: func(r *http.Request) bool {
			return true
		},
	}
)

// 初始化随机数生成器
func init() {
	rand.Seed(time.Now().UnixNano())
}

// 创建房间
func createRoom(roomID string) *Room {
	mutex.Lock()
	defer mutex.Unlock()

	if room, exists := rooms[roomID]; exists {
		return room
	}

	room := &Room{
		ID:           roomID,
		Peers:        make(map[string]bool),
		Users:        make(map[string]*User),
		Connections:  make(map[string]*websocket.Conn),
		FilePool:     make(map[string]FileData),
		Nicknames:    make(map[string]bool),
		CreatedAt:    time.Now(),
		LastActivity: time.Now(),
	}

	rooms[roomID] = room
	return room
}

// 生成随机昵称
func generateNickname(room *Room) string {
	for {
		nickname := fmt.Sprintf("用户%d", rand.Intn(10000))
		if !room.Nicknames[nickname] {
			return nickname
		}
	}
}

// 添加用户到房间
func addPeerToRoom(roomID, socketID string, conn *websocket.Conn, ip string) *Room {
	mutex.Lock()
	defer mutex.Unlock()

	room := createRoom(roomID)

	// 设置主机
	isHost := false
	if len(room.Peers) == 0 {
		room.Host = socketID
		isHost = true
		fmt.Printf("🎯 %s becomes HOST of room %s (first peer)\n", socketID, roomID)
	}

	// 添加用户
	room.Peers[socketID] = true
	room.LastActivity = time.Now()
	peerToRoom[socketID] = roomID

	// 生成昵称
	nickname := generateNickname(room)
	peerToNickname[socketID] = nickname
	room.Nicknames[nickname] = true

	// 创建用户实体
	user := &User{
		ID:       socketID,
		Nickname: nickname,
		IP:       ip,
		IsHost:   isHost,
		Conn:     conn,
	}

	// 添加到房间的用户和连接映射
	room.Users[socketID] = user
	room.Connections[socketID] = conn

	fmt.Printf("👤 Assigned nickname \"%s\" to %s in room %s\n", nickname, socketID, roomID)

	return room
}

// 从房间移除用户
func removePeerFromRoom(socketID string) {
	mutex.Lock()
	defer mutex.Unlock()

	roomID, exists := peerToRoom[socketID]
	if !exists {
		return
	}

	room, exists := rooms[roomID]
	if !exists {
		return
	}

	// 移除用户
	delete(room.Peers, socketID)
	delete(room.Users, socketID)
	delete(room.Connections, socketID)
	delete(peerToRoom, socketID)

	// 移除昵称
	nickname, exists := peerToNickname[socketID]
	if exists {
		delete(room.Nicknames, nickname)
		delete(peerToNickname, socketID)
	}

	// 重新分配主机
	if room.Host == socketID && len(room.Peers) > 0 {
		for peerID := range room.Peers {
			room.Host = peerID
			// 更新新主机的 IsHost 标志
			if user, exists := room.Users[peerID]; exists {
				user.IsHost = true
			}
			fmt.Printf("🎯 %s becomes HOST of room %s (reassigned)\n", peerID, roomID)
			break
		}
	}

	// 清理文件池（移除用户拥有的文件）
	filesToRemove := []string{}
	for fileID, fileData := range room.FilePool {
		if fileData.Metadata.OwnerID == socketID {
			filesToRemove = append(filesToRemove, fileID)
		}
	}

	for _, fileID := range filesToRemove {
		delete(room.FilePool, fileID)
		broadcastToRoom(roomID, map[string]interface{}{
			"type": "FILE_POOL_REMOVE",
			"data": map[string]string{"fileId": fileID},
		})
	}

	// 广播用户离开消息
	broadcastToRoom(roomID, map[string]interface{}{
		"type": "peer-left",
		"data": socketID,
	})

	fmt.Printf("👤 %s left room %s\n", socketID, roomID)

	// 如果房间为空，删除房间
	if len(room.Peers) == 0 {
		delete(rooms, roomID)
		fmt.Printf("🚪 Room %s deleted (empty)\n", roomID)
	}
}

// 广播消息到房间
func broadcastToRoom(roomID string, message interface{}) {
	mutex.RLock()
	defer mutex.RUnlock()

	room, exists := rooms[roomID]
	if !exists {
		return
	}

	// 构建 Socket.io 事件消息格式：42["event", data]
	msgMap, ok := message.(map[string]interface{})
	if !ok {
		log.Printf("Invalid message format: %v", message)
		return
	}

	eventType, ok := msgMap["type"].(string)
	if !ok {
		log.Printf("Missing event type: %v", message)
		return
	}

	eventData, ok := msgMap["data"]
	if !ok {
		eventData = nil
	}

	// 构建正确的事件消息结构
	eventMessage := []interface{}{eventType, eventData}
	eventMsgBytes, err := json.Marshal(eventMessage)
	if err != nil {
		log.Printf("Error marshaling event message: %v", err)
		return
	}

	// Socket.io 格式：42["event", data]
	socketIOFormat := fmt.Sprintf("42%s", eventMsgBytes)

	for peerID, conn := range room.Connections {
		if err := conn.WriteMessage(websocket.TextMessage, []byte(socketIOFormat)); err != nil {
			log.Printf("Error sending message to %s: %v", peerID, err)
		}
	}
}

// 全局连接映射，用于存储所有连接
var (
	globalConnections = make(map[string]*websocket.Conn)
	globalMutex       sync.RWMutex
)

// 发送消息给单个用户
func sendToPeer(peerID string, message interface{}) {
	// 尝试从全局连接映射中获取连接
	globalMutex.RLock()
	conn, exists := globalConnections[peerID]
	globalMutex.RUnlock()

	if !exists {
		// 如果全局连接映射中没有，尝试从房间的 Connections 映射中获取连接
		mutex.RLock()
		roomID, roomExists := peerToRoom[peerID]
		var roomConn *websocket.Conn
		if roomExists {
			if room, roomExists := rooms[roomID]; roomExists {
				if c, connExists := room.Connections[peerID]; connExists {
					roomConn = c
				}
			}
		}
		mutex.RUnlock()

		if roomConn != nil {
			conn = roomConn
		} else {
			log.Printf("Connection not found for peer: %s", peerID)
			return
		}
	}

	// 构建 Socket.io 事件消息格式：42["event", data]
	msgMap, ok := message.(map[string]interface{})
	if !ok {
		log.Printf("Invalid message format: %v", message)
		return
	}

	eventType, ok := msgMap["type"].(string)
	if !ok {
		log.Printf("Missing event type: %v", message)
		return
	}

	eventData, ok := msgMap["data"]
	if !ok {
		eventData = nil
	}

	// 构建正确的事件消息结构
	eventMessage := []interface{}{eventType, eventData}
	eventMsgBytes, err := json.Marshal(eventMessage)
	if err != nil {
		log.Printf("Error marshaling event message: %v", err)
		return
	}

	// Socket.io 格式：42["event", data]
	socketIOFormat := fmt.Sprintf("42%s", eventMsgBytes)

	if err := conn.WriteMessage(websocket.TextMessage, []byte(socketIOFormat)); err != nil {
		log.Printf("Error sending message to %s: %v", peerID, err)
	} else {
		log.Printf("Message sent to %s: %s", peerID, socketIOFormat)
	}
}

// 处理 WebSocket 连接
func handleWebSocket(c *gin.Context) {
	// 升级 HTTP 连接为 WebSocket
	conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		log.Printf("Error upgrading connection: %v", err)
		return
	}
	defer conn.Close()

	// 生成唯一的 socket ID
	socketID := fmt.Sprintf("%d", time.Now().UnixNano())

	// 获取客户端 IP 地址
	clientIP := c.ClientIP()

	log.Printf("Client connected: %s, IP: %s", socketID, clientIP)

	// 将连接添加到全局连接映射
	globalMutex.Lock()
	globalConnections[socketID] = conn
	globalMutex.Unlock()

	// 发送 Socket.io 连接确认
	welcomeMessage := "0{\"sid\":\"%s\",\"upgrades\":[],\"pingInterval\":25000,\"pingTimeout\":5000}"
	welcomeMsg := fmt.Sprintf(welcomeMessage, socketID)
	if err := conn.WriteMessage(websocket.TextMessage, []byte(welcomeMsg)); err != nil {
		log.Printf("Error sending welcome message: %v", err)
	} else {
		log.Printf("Sent welcome message: %s", welcomeMsg)
	}

	// 处理消息
	for {
		messageType, message, err := conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				log.Printf("Error reading message: %v", err)
			}
			break
		}

		if messageType == websocket.TextMessage {
			messageStr := string(message)
			log.Printf("Received message from %s: %s", socketID, messageStr)
			handleSocketMessage(socketID, conn, clientIP, messageStr)
		}
	}

	// 连接关闭，清理资源
	// 从全局连接映射中删除
	globalMutex.Lock()
	delete(globalConnections, socketID)
	globalMutex.Unlock()

	// 从房间映射中删除
	removePeerFromRoom(socketID)
	log.Printf("Client disconnected: %s", socketID)
}

// 处理 Socket.io 消息
func handleSocketMessage(socketID string, conn *websocket.Conn, clientIP string, message string) {
	// 处理 Socket.io 消息格式
	if len(message) == 0 {
		return
	}

	// 消息类型：
	// 0: 连接确认
	// 1: ping
	// 2: pong
	// 3: upgrade
	// 4: message
	// 40: error
	// 42: event message
	switch message[0] {
	case '0':
		// 连接确认，已处理
		log.Printf("Received connection acknowledgment: %s", message)
		break
	case '1':
		// ping 消息
		if err := conn.WriteMessage(websocket.TextMessage, []byte("2")); err != nil {
			log.Printf("Error sending pong: %v", err)
		}
		log.Printf("Received ping, sent pong")
		break
	case '2':
		// pong 消息
		log.Printf("Received pong")
		break
	case '3':
		// upgrade 消息
		log.Printf("Received upgrade message: %s", message)
		break
	case '4':
		if len(message) > 1 {
			switch message[1] {
			case '0':
				// error message
				log.Printf("Received error message: %s", message)
				// 处理错误消息
			case '2':
				// 事件消息：42["event", data]
				handleEventMessage(socketID, conn, clientIP, message[2:])
			default:
				log.Printf("Unknown message subtype: %s", message)
			}
		}
		break
	default:
		log.Printf("Unknown message format: %s", message)
	}
}

// 处理事件消息
func handleEventMessage(socketID string, conn *websocket.Conn, clientIP string, message string) {
	var eventData []json.RawMessage
	if err := json.Unmarshal([]byte(message), &eventData); err != nil {
		log.Printf("Error unmarshaling event message: %v", err)
		return
	}

	if len(eventData) < 1 {
		log.Println("Invalid event message format")
		return
	}

	var eventType string
	if err := json.Unmarshal(eventData[0], &eventType); err != nil {
		log.Printf("Error unmarshaling event type: %v", err)
		return
	}

	switch eventType {
	case "join":
		if len(eventData) < 2 {
			log.Println("Invalid join message format")
			return
		}
		handleJoin(socketID, conn, clientIP, eventData[1])
	case "create-room":
		if len(eventData) < 2 {
			log.Println("Invalid create-room message format")
			return
		}
		handleCreateRoom(socketID, eventData[1])
	case "join-room":
		if len(eventData) < 2 {
			log.Println("Invalid join-room message format")
			return
		}
		handleJoinRoom(socketID, eventData[1])
	case "get-user-info":
		handleGetUserInfo(socketID, clientIP)
	case "signal":
		if len(eventData) < 2 {
			log.Println("Invalid signal message format")
			return
		}
		handleSignal(socketID, eventData[1])
	case "set-nickname":
		if len(eventData) < 2 {
			log.Println("Invalid set-nickname message format")
			return
		}
		handleSetNickname(socketID, eventData[1])
	case "update-user":
		if len(eventData) < 2 {
			log.Println("Invalid update-user message format")
			return
		}
		handleUpdateUser(socketID, eventData[1])
	case "file-pool-add":
		if len(eventData) < 2 {
			log.Println("Invalid file-pool-add message format")
			return
		}
		handleFilePoolAdd(socketID, eventData[1])
	case "file-pool-remove":
		if len(eventData) < 2 {
			log.Println("Invalid file-pool-remove message format")
			return
		}
		handleFilePoolRemove(socketID, eventData[1])
	case "file-pool-get":
		handleFilePoolGet(socketID)
	default:
		log.Printf("Unknown event type: %s", eventType)
	}
}

// 处理获取用户信息请求
func handleGetUserInfo(socketID string, clientIP string) {
	// 生成用户昵称
	nickname := "User_" + socketID[:8]

	// 发送用户信息响应
	sendToPeer(socketID, map[string]interface{}{
		"type": "user-info",
		"data": map[string]interface{}{
			"success": true,
			"user": map[string]interface{}{
				"id":       socketID,
				"nickname": nickname,
				"isHost":   false,
				"ip":       clientIP,
			},
		},
	})

	fmt.Printf("📋 User info requested by %s, IP: %s\n", socketID, clientIP)
}

// 处理创建房间请求
func handleCreateRoom(socketID string, data json.RawMessage) {
	var createMsg struct {
		RoomID string `json:"roomId"`
	}
	if err := json.Unmarshal(data, &createMsg); err != nil {
		log.Printf("Error unmarshaling create-room message: %v", err)
		sendToPeer(socketID, map[string]interface{}{
			"type": "create-room-response",
			"data": map[string]interface{}{
				"success": false,
				"message": "Invalid request format",
			},
		})
		return
	}

	roomID := createMsg.RoomID
	if roomID == "" {
		sendToPeer(socketID, map[string]interface{}{
			"type": "create-room-response",
			"data": map[string]interface{}{
				"success": false,
				"message": "Room ID is required",
			},
		})
		return
	}

	mutex.Lock()
	defer mutex.Unlock()

	// 检查房间是否已存在
	if _, exists := rooms[roomID]; exists {
		sendToPeer(socketID, map[string]interface{}{
			"type": "create-room-response",
			"data": map[string]interface{}{
				"success": false,
				"message": "Room already exists",
			},
		})
		return
	}

	// 创建房间
	_ = createRoom(roomID)
	fmt.Printf("🏠 Created room: %s by %s\n", roomID, socketID)

	// 发送成功响应，包含房间基础信息
	sendToPeer(socketID, map[string]interface{}{
		"type": "create-room-response",
		"data": map[string]interface{}{
			"success": true,
			"roomId":  roomID,
			"hostId":  socketID,
			"peers":   []interface{}{},
		},
	})
}

// 处理加入房间请求
func handleJoinRoom(socketID string, data json.RawMessage) {
	var joinMsg struct {
		RoomID string `json:"roomId"`
	}
	if err := json.Unmarshal(data, &joinMsg); err != nil {
		log.Printf("Error unmarshaling join-room message: %v", err)
		sendToPeer(socketID, map[string]interface{}{
			"type": "join-room-response",
			"data": map[string]interface{}{
				"success": false,
				"message": "Invalid request format",
			},
		})
		return
	}

	roomID := joinMsg.RoomID
	if roomID == "" {
		sendToPeer(socketID, map[string]interface{}{
			"type": "join-room-response",
			"data": map[string]interface{}{
				"success": false,
				"message": "Room ID is required",
			},
		})
		return
	}

	mutex.RLock()
	defer mutex.RUnlock()

	// 检查房间是否存在
	room, exists := rooms[roomID]
	if !exists {
		sendToPeer(socketID, map[string]interface{}{
			"type": "join-room-response",
			"data": map[string]interface{}{
				"success": false,
				"message": "Room not found",
			},
		})
		return
	}

	// 构建房间内的用户列表
	peers := make([]map[string]interface{}, 0)
	for peerID, user := range room.Users {
		peers = append(peers, map[string]interface{}{
			"id":       peerID,
			"nickname": user.Nickname,
			"isHost":   user.IsHost,
		})
	}

	// 发送成功响应，包含房间基础信息
	sendToPeer(socketID, map[string]interface{}{
		"type": "join-room-response",
		"data": map[string]interface{}{
			"success": true,
			"roomId":  roomID,
			"hostId":  room.Host,
			"peers":   peers,
		},
	})

	fmt.Printf("📥 User %s requested to join room %s\n", socketID, roomID)
}

// 处理用户信息更新
func handleUpdateUser(socketID string, data json.RawMessage) {
	var updateMsg UpdateUserMessage
	if err := json.Unmarshal(data, &updateMsg); err != nil {
		log.Printf("Error unmarshaling update-user message: %v", err)
		return
	}

	newNickname := updateMsg.Nickname

	roomID, exists := peerToRoom[socketID]
	if !exists {
		log.Println("User not in any room")
		return
	}

	room, exists := rooms[roomID]
	if !exists {
		log.Println("Room not found")
		return
	}

	mutex.Lock()
	defer mutex.Unlock()

	// 检查昵称是否已存在
	if newNickname != "" && room.Nicknames[newNickname] {
		// 发送失败消息
		sendToPeer(socketID, map[string]interface{}{
			"type": "user-updated",
			"data": map[string]interface{}{
				"success": false,
				"message": "昵称已存在",
			},
		})
		return
	}

	// 更新用户信息
	user, exists := room.Users[socketID]
	if !exists {
		log.Println("User not found in room")
		return
	}

	// 如果昵称有变化，更新昵称
	if newNickname != "" && newNickname != user.Nickname {
		// 移除旧昵称
		delete(room.Nicknames, user.Nickname)
		// 设置新昵称
		user.Nickname = newNickname
		peerToNickname[socketID] = newNickname
		room.Nicknames[newNickname] = true
	}

	// 发送成功消息
	sendToPeer(socketID, map[string]interface{}{
		"type": "user-updated",
		"data": map[string]interface{}{
			"success": true,
			"user": map[string]interface{}{
				"id":       user.ID,
				"nickname": user.Nickname,
				"ip":       user.IP,
				"isHost":   user.IsHost,
			},
		},
	})

	// 广播用户信息变更消息
	broadcastToRoom(roomID, map[string]interface{}{
		"type": "peer-updated",
		"data": map[string]interface{}{
			"peerId":   socketID,
			"nickname": user.Nickname,
		},
	})

	fmt.Printf("👤 %s updated user info, new nickname: %s\n", socketID, user.Nickname)
}

// 处理加入房间
func handleJoin(socketID string, conn *websocket.Conn, clientIP string, data json.RawMessage) {
	var joinMsg JoinMessage
	if err := json.Unmarshal(data, &joinMsg); err != nil {
		log.Printf("Error unmarshaling join message: %v", err)
		return
	}

	roomID := joinMsg.RoomID
	fmt.Printf("%s joining room: %s\n", socketID, roomID)

	// 添加用户到房间
	room := addPeerToRoom(roomID, socketID, conn, clientIP)

	// 构建房间信息
	roomInfo := RoomInfo{}
	roomInfo.User.ID = socketID
	roomInfo.User.Nickname = peerToNickname[socketID]
	roomInfo.User.IsHost = room.Host == socketID

	// 添加所有对等点信息
	for peerID := range room.Peers {
		peerInfo := PeerInfo{
			ID:       peerID,
			Nickname: peerToNickname[peerID],
			IsHost:   peerID == room.Host,
		}
		roomInfo.Peers = append(roomInfo.Peers, peerInfo)
	}

	// 发送房间信息给新用户
	sendToPeer(socketID, map[string]interface{}{
		"type": "joined",
		"data": roomInfo,
	})

	// 广播新用户加入消息
	broadcastToRoom(roomID, map[string]interface{}{
		"type": "peer-joined",
		"data": map[string]string{
			"id":       socketID,
			"nickname": peerToNickname[socketID],
		},
	})

	fmt.Printf("%s joined room %s as %s\n", socketID, roomID, roomInfo.User.Nickname)
	fmt.Printf("Room %s now has %d peers\n", roomID, len(room.Peers))
}

// 处理信令消息
func handleSignal(socketID string, data json.RawMessage) {
	var signalMsg SignalMessage
	if err := json.Unmarshal(data, &signalMsg); err != nil {
		log.Printf("Error unmarshaling signal message: %v", err)
		return
	}

	to := signalMsg.To

	// 转发信令消息
	sendToPeer(to, map[string]interface{}{
		"type": "signal",
		"data": map[string]interface{}{
			"from":   socketID,
			"signal": signalMsg.Signal,
		},
	})
}

// 处理设置昵称
func handleSetNickname(socketID string, data json.RawMessage) {
	var nicknameMsg NicknameMessage
	if err := json.Unmarshal(data, &nicknameMsg); err != nil {
		log.Printf("Error unmarshaling set-nickname message: %v", err)
		return
	}

	newNickname := nicknameMsg.Nickname

	roomID, exists := peerToRoom[socketID]
	if !exists {
		log.Println("User not in any room")
		return
	}

	room, exists := rooms[roomID]
	if !exists {
		log.Println("Room not found")
		return
	}

	mutex.Lock()
	defer mutex.Unlock()

	// 检查昵称是否已存在
	if room.Nicknames[newNickname] {
		// 发送失败消息
		sendToPeer(socketID, map[string]interface{}{
			"type": "nickname-updated",
			"data": map[string]interface{}{
				"success": false,
				"message": "昵称已存在",
			},
		})
		return
	}

	// 移除旧昵称
	oldNickname := peerToNickname[socketID]
	delete(room.Nicknames, oldNickname)

	// 设置新昵称
	peerToNickname[socketID] = newNickname
	room.Nicknames[newNickname] = true

	// 发送成功消息
	sendToPeer(socketID, map[string]interface{}{
		"type": "nickname-updated",
		"data": map[string]interface{}{
			"success":  true,
			"nickname": newNickname,
		},
	})

	// 广播昵称变更消息
	broadcastToRoom(roomID, map[string]interface{}{
		"type": "peer-nickname-changed",
		"data": map[string]string{
			"peerId":   socketID,
			"nickname": newNickname,
		},
	})

	fmt.Printf("👤 %s changed nickname from %s to %s\n", socketID, oldNickname, newNickname)
}

// 处理添加文件到文件池
func handleFilePoolAdd(socketID string, data json.RawMessage) {
	roomID, exists := peerToRoom[socketID]
	if !exists {
		log.Println("User not in any room")
		return
	}

	room, exists := rooms[roomID]
	if !exists {
		log.Println("Room not found")
		return
	}

	var fileData map[string]interface{}
	if err := json.Unmarshal(data, &fileData); err != nil {
		log.Printf("Error unmarshaling file pool add message: %v", err)
		return
	}

	fileID, ok := fileData["fileId"].(string)
	if !ok {
		log.Println("Missing fileId")
		return
	}

	mutex.Lock()
	defer mutex.Unlock()

	// 添加文件到文件池
	room.FilePool[fileID] = parseFileData(fileData)

	// 广播文件添加消息
	broadcastToRoom(roomID, map[string]interface{}{
		"type": "FILE_POOL_ADD",
		"data": fileData,
	})

	fmt.Printf("📄 Added file %s to room %s pool\n", fileID, roomID)
}

// 解析文件数据
func parseFileData(data map[string]interface{}) FileData {
	fileData := FileData{
		FileID:         getString(data, "fileId"),
		Status:         getString(data, "status"),
		DownloadStatus: getString(data, "downloadStatus"),
		LastUpdated:    int64(getFloat(data, "lastUpdated")),
	}

	// 解析下载者列表
	if downloadedBy, ok := data["downloadedBy"].([]interface{}); ok {
		for _, item := range downloadedBy {
			if str, ok := item.(string); ok {
				fileData.DownloadedBy = append(fileData.DownloadedBy, str)
			}
		}
	}

	// 解析元数据
	if metadata, ok := data["metadata"].(map[string]interface{}); ok {
		fileData.Metadata = FileMetadata{
			FileID:      getString(metadata, "fileId"),
			Name:        getString(metadata, "name"),
			Size:        int64(getFloat(metadata, "size")),
			Type:        getString(metadata, "type"),
			ChunkSize:   int(getFloat(metadata, "chunkSize")),
			TotalChunks: int(getFloat(metadata, "totalChunks")),
			SHA256:      getString(metadata, "sha256"),
			CreatedAt:   int64(getFloat(metadata, "createdAt")),
			OwnerID:     getString(metadata, "ownerId"),
			FilePath:    getString(metadata, "filePath"),
			UploadedAt:  int64(getFloat(metadata, "uploadedAt")),
		}
	}

	return fileData
}

// 处理从文件池移除文件
func handleFilePoolRemove(socketID string, data json.RawMessage) {
	roomID, exists := peerToRoom[socketID]
	if !exists {
		log.Println("User not in any room")
		return
	}

	room, exists := rooms[roomID]
	if !exists {
		log.Println("Room not found")
		return
	}

	var removeMsg map[string]string
	if err := json.Unmarshal(data, &removeMsg); err != nil {
		log.Printf("Error unmarshaling file pool remove message: %v", err)
		return
	}

	fileID := removeMsg["fileId"]
	if fileID == "" {
		log.Println("Missing fileId")
		return
	}

	mutex.Lock()
	defer mutex.Unlock()

	// 检查文件是否存在
	fileData, exists := room.FilePool[fileID]
	if !exists {
		return
	}

	// 检查是否是文件所有者
	if fileData.Metadata.OwnerID != socketID {
		log.Printf("%s tried to remove file %s but is not the owner", socketID, fileID)
		return
	}

	// 从文件池移除文件
	delete(room.FilePool, fileID)

	// 广播文件移除消息
	broadcastToRoom(roomID, map[string]interface{}{
		"type": "FILE_POOL_REMOVE",
		"data": map[string]string{"fileId": fileID},
	})

	fmt.Printf("📄 Removed file %s from room %s pool\n", fileID, roomID)
}

// 处理获取文件池
func handleFilePoolGet(socketID string) {
	roomID, exists := peerToRoom[socketID]
	if !exists {
		log.Println("User not in any room")
		return
	}

	room, exists := rooms[roomID]
	if !exists {
		log.Println("Room not found")
		return
	}

	// 构建文件池数据
	var filePool []FileData
	for _, fileData := range room.FilePool {
		filePool = append(filePool, fileData)
	}

	// 发送文件池数据
	sendToPeer(socketID, map[string]interface{}{
		"type": "FILE_POOL_SYNC",
		"data": filePool,
	})

	fmt.Printf("📤 Sent file pool to %s, %d files\n", socketID, len(filePool))
}

// 辅助函数：获取字符串值
func getString(data map[string]interface{}, key string) string {
	if val, ok := data[key]; ok {
		if str, ok := val.(string); ok {
			return str
		}
	}
	return ""
}

// 辅助函数：获取浮点值
func getFloat(data map[string]interface{}, key string) float64 {
	if val, ok := data[key]; ok {
		if num, ok := val.(float64); ok {
			return num
		}
	}
	return 0
}

// 健康检查
func healthCheck(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"status":  "ok",
		"message": "P2P Signaling Server is running",
	})
}

// 统计信息
func stats(c *gin.Context) {
	mutex.RLock()
	defer mutex.RUnlock()

	// 计算所有房间中的连接总数
	connectionCount := 0
	for _, room := range rooms {
		connectionCount += len(room.Connections)
	}

	stats := gin.H{
		"rooms":       len(rooms),
		"connections": connectionCount,
	}

	c.JSON(http.StatusOK, stats)
}

func main() {
	// 创建 Gin 引擎
	router := gin.Default()

	// CORS 配置
	router.Use(cors.New(cors.Config{
		AllowOrigins:     []string{"*"},
		AllowMethods:     []string{"GET", "POST"},
		AllowHeaders:     []string{"*"},
		ExposeHeaders:    []string{"Content-Length"},
		AllowCredentials: true,
	}))

	// 路由
	router.GET("/health", healthCheck)
	router.GET("/stats", stats)
	router.GET("/socket.io/*any", handleWebSocket)

	// 启动服务器
	port := 3001
	fmt.Printf("🍕 P2P Signaling Server running on port %d\n", port)
	fmt.Printf("🍔 Server URL: http://localhost:%d\n", port)
	fmt.Printf("🍟 Health check: http://localhost:%d/health\n", port)
	fmt.Printf("🌭 Stats: http://localhost:%d/stats\n", port)

	if err := router.Run(fmt.Sprintf(":%d", port)); err != nil {
		log.Fatalf("Error starting server: %v", err)
	}
}
