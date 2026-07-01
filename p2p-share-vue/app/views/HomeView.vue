<template>
  <div class="home-container">
    <a-spin :spinning="loading">
      <div class="hero-section">
        <a-card class="hero-card">
          <template #title>
            <div class="hero-title">
              <a-icon type="share-alt" class="logo-icon" />
              <h1>P2P 点对点文件分享</h1>
            </div>
          </template>
          <template #extra>
            <a-button type="primary" @click="showCreateModal = true">
              创建房间
            </a-button>
          </template>
          <div class="hero-content">
            <p class="hero-description">
              基于 WebRTC 技术的点对点文件分享系统，无需服务器存储，直接在浏览器之间传输文件
            </p>
            <div class="join-section">
              <a-input
                v-model:value="roomId"
                placeholder="输入房间 ID 加入现有房间"
                @pressEnter="joinRoom"
                class="room-input"
              >
                <template #addonAfter>
                  <a-button type="primary" @click="joinRoom">
                    加入房间
                  </a-button>
                </template>
              </a-input>
            </div>
          </div>
        </a-card>
      </div>
    </a-spin>

    <a-modal
      v-model:open="showCreateModal"
      title="创建新房间"
      :footer="null"
      @ok="createRoom"
    >
      <div class="create-room-content">
        <p>点击创建按钮生成新的房间 ID</p>
        <a-button
          type="primary"
          :loading="creatingRoom"
          @click="createRoom"
          class="mt-4"
        >
          创建房间
        </a-button>
      </div>
    </a-modal>
  </div>
</template>

<script>
import { message } from 'ant-design-vue'

export default {
  name: 'HomeView',
  data() {
    return {
      roomId: '',
      loading: false,
      showCreateModal: false,
      creatingRoom: false
    }
  },
  methods: {
    async createRoom() {
      this.creatingRoom = true
      try {
        const newRoomId = Math.random().toString(36).substring(2, 10)
        this.showCreateModal = false
        this.roomId = newRoomId
        await this.joinRoom()
      } catch (error) {
        message.error('创建房间失败: ' + error.message)
      } finally {
        this.creatingRoom = false
      }
    },
    joinRoom() {
      if (!this.roomId.trim()) {
        message.warning('请输入房间 ID')
        return
      }
      this.loading = true
      try {
        this.$router.push(`/r/${this.roomId}`)
      } catch (error) {
        message.error('加入房间失败: ' + error.message)
      } finally {
        this.loading = false
      }
    }
  }
}
</script>

<style scoped>
.home-container {
  min-height: 100vh;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 20px;
}

.hero-section {
  width: 100%;
  max-width: 600px;
}

.hero-card {
  text-align: center;
}

.hero-title {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.logo-icon {
  font-size: 48px;
  color: #1890ff;
}

.hero-description {
  font-size: 16px;
  color: #666;
  margin: 24px 0;
}

.join-section {
  margin-top: 24px;
}

.room-input {
  width: 100%;
}

.create-room-content {
  text-align: center;
}
</style>
