<template>
  <div class="file-list-item">
    <div class="file-info">
      <a-icon :type="getFileTypeIcon(file.type)" class="file-icon" />
      <div class="file-details">
        <div class="file-name">{{ file.name }}</div>
        <div class="file-meta">
          <span class="file-size">{{ formatFileSize(file.size) }}</span>
          <span class="file-owner">by {{ file.owner }}</span>
        </div>
      </div>
    </div>
    <div class="file-actions">
      <a-button type="link" @click="handleDownload">
        下载
      </a-button>
    </div>
  </div>
</template>

<script>
export default {
  name: 'FileItem',
  props: {
    file: {
      type: Object,
      required: true
    }
  },
  methods: {
    getFileTypeIcon(type) {
      if (type.startsWith('image/')) return 'picture'
      if (type.startsWith('video/')) return 'video'
      if (type.startsWith('audio/')) return 'audio'
      if (type.startsWith('text/')) return 'file-text'
      return 'file'
    },
    formatFileSize(size) {
      if (size < 1024) {
        return size + ' B'
      } else if (size < 1024 * 1024) {
        return (size / 1024).toFixed(2) + ' KB'
      } else {
        return (size / 1024 / 1024).toFixed(2) + ' MB'
      }
    },
    handleDownload() {
      console.log('Download file:', this.file)
    }
  }
}
</script>

<style scoped>
.file-list-item {
  display: flex;
  align-items: center;
  padding: 12px;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  margin-bottom: 8px;
  transition: all 0.3s;
}

.file-list-item:hover {
  border-color: #1890ff;
  background-color: #e6f7ff;
}

.file-info {
  display: flex;
  align-items: center;
  flex: 1;
}

.file-icon {
  font-size: 48px;
  color: #1890ff;
  margin-right: 16px;
}

.file-details {
  display: flex;
  flex-direction: column;
}

.file-name {
  font-weight: 500;
  font-size: 16px;
}

.file-meta {
  display: flex;
  gap: 12px;
  font-size: 14px;
  color: #999;
}

.file-size,
.file-owner {
  font-size: 12px;
}

.file-actions {
  display: flex;
  gap: 8px;
}
</style>
