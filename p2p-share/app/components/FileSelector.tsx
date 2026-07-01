'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getFileSizeBucket,
  hashForAnalytics,
  trackEvent
} from '@/analytics'
import { isWechatContainer } from '@/platform'

interface FileSelectorProps {
  roomId: string
  onFileSelected?: (file: File) => Promise<void> | void
  showMediaPicker?: boolean
}

type PickSource = 'file' | 'media' | 'drop'

export default function FileSelector({
  roomId,
  onFileSelected,
  showMediaPicker = true
}: FileSelectorProps) {
  const [isDragOver, setIsDragOver] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isWechat, setIsWechat] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const mediaInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setIsWechat(isWechatContainer())
  }, [])

  const handleFiles = useCallback(async (files: File[], source: PickSource) => {
    if (files.length === 0) return

    setIsUploading(true)
    setError(null)
    trackEvent('file_selected', {
      source,
      roomIdHash: hashForAnalytics(roomId),
      count: files.length,
      totalSizeBucket: getFileSizeBucket(files.reduce((sum, file) => sum + file.size, 0))
    })

    for (const file of files) {
      try {
        console.log('Starting to share file:', file.name)
        await onFileSelected?.(file)
      } catch (error) {
        const message = error instanceof Error ? error.message : '上传失败'
        console.error('Error sharing file:', error)
        setError(message)
      }
    }

    setIsUploading(false)
  }, [onFileSelected, roomId])

  const openPicker = (source: Exclude<PickSource, 'drop'>) => {
    trackEvent('file_picker_open', {
      source,
      roomIdHash: hashForAnalytics(roomId)
    })

    if (source === 'media') {
      mediaInputRef.current?.click()
    } else {
      fileInputRef.current?.click()
    }
  }

  const handleFileInputChange = (
    event: React.ChangeEvent<HTMLInputElement>,
    source: Exclude<PickSource, 'drop'>
  ) => {
    const input = event.currentTarget
    const files = Array.from(input.files || [])
    input.value = ''
    void handleFiles(files, source)
  }

  const handleDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault()
    setIsDragOver(false)
    void handleFiles(Array.from(event.dataTransfer.files), 'drop')
  }, [handleFiles])

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault()
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault()
    setIsDragOver(false)
  }, [])

  return (
    <div className="bg-white rounded-xl sm:rounded-2xl shadow-sm sm:shadow-lg p-3 sm:p-6">
      <div className="flex items-center justify-between gap-3 mb-3 sm:mb-4">
        <h2 className="text-base sm:text-xl font-semibold text-gray-900">上传文件</h2>
        {isUploading && (
          <span className="text-xs sm:text-sm text-blue-700 bg-blue-50 px-2 py-1 rounded-full">
            处理中...
          </span>
        )}
      </div>

      <div
        className={`drop-zone border sm:border-2 border-dashed rounded-xl p-3 sm:p-6 text-center transition-all duration-300 ${
          isDragOver
            ? 'border-blue-500 bg-blue-50'
            : 'border-gray-300 hover:border-gray-400'
        }`}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
      >
        <div className="hidden sm:flex w-12 h-12 bg-gray-100 rounded-full items-center justify-center mx-auto mb-4">
          <svg className="w-7 h-7 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
          </svg>
        </div>

        <h3 className="hidden sm:block text-lg font-semibold text-gray-900 mb-2">
          拖放文件到这里
        </h3>
        <p className="hidden sm:block text-base text-gray-600 mb-4">
          或选择本机文件
        </p>

        <div className="grid grid-cols-1 sm:flex sm:items-center sm:justify-center gap-2 sm:gap-3">
          {showMediaPicker && (
          <button
            type="button"
            onClick={() => openPicker('file')}
            disabled={isUploading}
            className="bg-[#007aff] text-white px-4 py-2.5 rounded-lg font-medium hover:bg-[#0066cc] disabled:bg-[#80b3ff] disabled:cursor-not-allowed transition-colors duration-200 text-sm sm:text-base flex items-center justify-center gap-2 min-h-11"
          >
            <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <span>选择文件</span>
          </button>
          )}

          <button
            type="button"
            onClick={() => openPicker('media')}
            disabled={isUploading}
            className="bg-gray-100 text-gray-800 px-4 py-2.5 rounded-lg font-medium hover:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed transition-colors duration-200 text-sm sm:text-base flex items-center justify-center gap-2 min-h-11"
          >
            <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <span>照片/视频</span>
          </button>
        </div>

        {showMediaPicker && (
        <input
          ref={fileInputRef}
          type="file"
          onChange={(event) => handleFileInputChange(event, 'file')}
          className="hidden"
          multiple
        />
        )}
        <input
          ref={mediaInputRef}
          type="file"
          onChange={(event) => handleFileInputChange(event, 'media')}
          className="hidden"
          accept="image/*,video/*"
          multiple
        />
      </div>

      {isWechat && (
        <p className="mt-3 text-xs sm:text-sm text-amber-700 bg-amber-50 rounded-lg p-3">
          微信内置浏览器可能限制文件选择。若无法多选或只能打开相册，请用系统浏览器打开当前链接。
        </p>
      )}

      {error && (
        <p className="mt-3 text-xs sm:text-sm text-red-700 bg-red-50 rounded-lg p-3 break-all">
          {error}
        </p>
      )}

      <p className="mt-3 text-xs sm:text-sm text-gray-500 leading-relaxed">
        支持多选文件；照片/视频入口会优先打开媒体选择器，文件入口会优先打开系统文件管理器。
      </p>
    </div>
  )
}
