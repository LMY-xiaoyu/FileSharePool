'use client'

import { useState, useRef, useCallback } from 'react'
import { formatBytes } from '@/chunking'

interface FileSelectorProps {
  roomId: string
  onFileSelected?: (file: File) => void
}

export default function FileSelector({ roomId, onFileSelected }: FileSelectorProps) {
  const [isDragOver, setIsDragOver] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFileSelect = useCallback((file: File) => {
    setIsUploading(true)
    try {
      console.log('Starting to share file:', file.name)
      onFileSelected?.(file)
    } catch (error) {
      console.error('Error sharing file:', error)
    } finally {
      setIsUploading(false)
    }
  }, [onFileSelected])

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (files.length > 0) {
      files.forEach(file => handleFileSelect(file))
    }
  }

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)

    const files = Array.from(e.dataTransfer.files)
    if (files.length > 0) {
      files.forEach(file => handleFileSelect(file))
    }
  }, [handleFileSelect])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
  }, [])

  return (
    <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6">
      <h2 className="text-lg sm:text-xl font-semibold text-gray-900 mb-4">上传文件</h2>

      {/* File Drop Zone */}
      <div
        className={`drop-zone border-2 border-dashed rounded-xl p-4 sm:p-6 text-center transition-all duration-300 ${
          isDragOver 
            ? 'border-blue-500 bg-blue-50' 
            : 'border-gray-300 hover:border-gray-400'
        }`}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
      >
        <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-3 sm:mb-4">
          <svg className="w-6 h-6 sm:w-7 sm:h-7 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
          </svg>
        </div>
        
        <h3 className="text-base sm:text-lg font-semibold text-gray-900 mb-2">
          在此处拖放文件
        </h3>
        <p className="text-sm sm:text-base text-gray-600 mb-4">
          或点击浏览文件
        </p>
        
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="bg-[#007aff] text-white px-4 sm:px-6 py-2 sm:py-3 rounded-lg font-medium hover:bg-[#0066cc] disabled:bg-[#80b3ff] disabled:cursor-not-allowed transition-colors duration-200 text-sm sm:text-base flex items-center justify-center space-x-2 mx-auto"
        >
          {isUploading ? (
            <>
              <svg className="animate-spin w-4 h-4 sm:w-5 sm:h-5" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="m12 2a10 10 0 0 1 10 10h-4a6 6 0 0 0-6-6V2z"></path>
              </svg>
              <span>上传中...</span>
            </>
          ) : (
            <>
              <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>
              <span>浏览文件</span>
            </>
          )}
        </button>
        
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFileInputChange}
          className="hidden"
          accept="*/*"
          multiple
        />
      </div>

      {/* File Type Info */}
      <div className="mt-4 p-3 sm:p-4 bg-blue-50 rounded-lg">
        <h4 className="font-medium text-blue-900 mb-1 sm:mb-2 text-sm sm:text-base">支持的文件</h4>
        <p className="text-xs sm:text-sm text-blue-700 leading-relaxed">
          支持任何文件类型。大文件会自动分块以实现高效传输，
          并支持暂停/恢复功能。
        </p>
      </div>
    </div>
  )
}