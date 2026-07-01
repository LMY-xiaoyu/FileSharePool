<template>
  <div class="file-selector">
    <a-upload
      :multiple="true"
      :accept="accept"
      :before-upload="beforeUpload"
      :remove="handleRemove"
      :file-list="fileList"
      @change="handleChange"
    >
      <a-button icon="upload">选择文件</a-button>
    </a-upload>

    <div v-if="fileList.length > 0" class="file-list-preview">
      <a-list
        :data-source="fileList"
        item-layout="horizontal"
        :render-record="renderFileItem"
      >
        <template #renderItem="{ item }">
          <a-list-item>
            <a-list-item-meta>
              <template #title>
                {{ item.name }}
                <span class="file-size">({{ formatFileSize(item.size) }})</span>
              </template>
            </a-list-item-meta>
          </a-list-item>
        </template>
      </a-list>
    </div>

    <div class="file-actions">
      <a-button type="primary" @click="handleSelect" :disabled="fileList.length === 0">
        确认选择
      </a-button>
      <a-button @click="onCancel">
        取消
      </a-button>
    </div>
  </div>
</template>

<script>
import { message } from 'ant-design-vue'

export default {
  name: 'FileSelector',
  props: {
    accept: {
      type: String,
      default: '*/*'
    }
  },
  data() {
    return {
      fileList: [],
      MAX_FILE_SIZE: 100 * 1024 * 1024
    }
  },
  methods: {
    beforeUpload(file) {
      if (file.size > this.MAX_FILE_SIZE) {
        message.error(`文件 ${file.name} 大小超过 100MB 限制`)
        return false
      }
      return true
    },
    handleRemove(file) {
      const index = this.fileList.indexOf(file)
      const newFileList = this.fileList.slice()
      newFileList.splice(index, 1)
      this.fileList = newFileList
      return false
    },
    handleChange({ fileList: newFileList }) {
      this.fileList = newFileList
    },
    handleSelect() {
      if (this.fileList.length > 0) {
        this.$emit('file-selected', this.fileList)
      }
    },
    onCancel() {
      this.$emit('cancel')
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
    renderFileItem(record) {
      return {
        key: record.uid,
        title: record.name,
        description: this.formatFileSize(record.size)
      }
    }
  }
}
</script>

<style scoped>
.file-selector {
  padding: 20px;
}

.file-list-preview {
  margin-top: 20px;
  max-height: 300px;
  overflow-y: auto;
}

.file-actions {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.file-size {
  margin-left: 8px;
  color: #999;
}
</style>
