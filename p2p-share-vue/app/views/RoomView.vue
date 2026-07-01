<template>
  <div class="room-container">
    <a-spin :spinning="loading">
      <div class="room-header">
        <a-card class="room-info-card">
          <template #title>
            <div class="room-title">
              <h2>房间 ID: {{ roomId }}</h2>
            </div>
          </template>
          <template #extra>
            <a-space>
              <a-button @click="copyRoomId">
                复制房间 ID
              </a-button>
              <a-button danger @click="leaveRoom">
                离开房间
              </a-button>
            </a-space>
          </template>
          <div class="room-info-content">
            <a-statistic title="在线用户" :value="peerCount" />
            <a-statistic title="文件数量" :value="fileCount" />
          </div>
        </a-card>
      </div>

      <div class="room-content">
        <div class="file-section">
          <a-card title="文件分享" class="file-card">
            <template #extra>
              <a-button type="primary" @click="showFileSelector = true">
                选择文件
              </a-button>
            </template>
            <div class="file-list">
              <a-list
                :data-source="files"
                item-layout="horizontal"
                :render-record="renderFileItem"
              >
                <template #renderItem="{ item }">
                  <FileItem :file="item" />
                </template>
              </a-list>
            </div>
          </a-card>
        </div>

        <div class="peers-section">
          <a-card title="在线用户" class="peers-card">
            <a-list
              :data-source="peers"
              item-layout="horizontal"
            >
              <template #renderItem="{ item }">
                <a-list-item>
                  <a-list-item-meta>
                    <template #title>
                      <div class="peer-name">
                        <span class="user-icon">{{ getUserIcon(item.id) }}</span>
                        {{ item.nickname }}
                        <a-tag v-if="item.isHost" color="gold">房主</a-tag>
                      </div>
                    </template>
                  </a-list-item-meta>
                </a-list-item>
              </template>
            </a-list>
          </a-card>
        </div>
      </div>
    </a-spin>

    <a-modal
      v-model:open="showFileSelector"
      title="选择文件"
      :footer="null"
      width="600px"
    >
      <FileSelector @file-selected="handleFileSelected" />
    </a-modal>
  </div>
</template>

<script>
import { message } from 'ant-design-vue'

export default {
  name: 'RoomView',
  components: {
    FileItem: () => import('../components/FileItem.vue'),
    FileSelector: () => import('../components/FileSelector.vue')
  },
  data() {
    return {
      roomId: '',
      loading: false,
      showFileSelector: false,
      files: [],
      peers: []
    }
  },
  computed: {
    peerCount() {
      return this.peers.length
    },
    fileCount() {
      return this.files.length
    }
  },
  created() {
    this.roomId = this.$route.params.roomId
  },
  methods: {
    getUserIcon(id) {
      return id.substring(0, 2).toUpperCase()
    },
    copyRoomId() {
      navigator.clipboard.writeText(this.roomId)
      message.success('房间 ID 已复制')
    },
    leaveRoom() {
      this.$router.push('/')
    },
    handleFileSelected(file) {
      message.success(`已选择文件: ${file.name}`)
      this.showFileSelector = false
    },
    renderFileItem(record) {
      return {
        key: record.fileId,
        title: record.name,
        description: `${(record.size / 1024 / 1024).toFixed(2)} MB`
      }
    }
  },
  mounted() {
    this.loading = false
  }
}
</script>

<style scoped>
.room-container {
  min-height: 100vh;
  padding: 20px;
}

.room-header {
  margin-bottom: 20px;
}

.room-info-card {
  text-align: center;
}

.room-title h2 {
  margin: 0;
}

.room-info-content {
  display: flex;
  justify-content: center;
  gap: 40px;
  margin-top: 20px;
}

.room-content {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 20px;
}

.file-section,
.peers-section {
  height: 100%;
}

.file-card,
.peers-card {
  height: 100%;
}

.file-list {
  max-height: 400px;
  overflow-y: auto;
}

.peer-name {
  display: flex;
  align-items: center;
  gap: 8px;
}

.user-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  background-color: #1890ff;
  color: white;
  border-radius: 50%;
  font-weight: bold;
}
</style>
