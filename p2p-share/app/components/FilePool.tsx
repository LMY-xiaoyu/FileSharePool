'use client'

import { useCallback, useState } from 'react'
import { formatBytes } from '@/chunking'

interface FilePoolItem {
  metadata: {
    fileId: string
    name: string
    size: number
    type: string
    createdAt: number
    ownerId: string
  }
  status: 'available' | 'unavailable'
  downloadStatus: 'idle' | 'downloading' | 'completed' | 'error'
  downloadedBy: Set<string>
  lastUpdated: number
}

interface FilePoolProps {
  filePool: Map<string, FilePoolItem>
  currentUserId: string
  onDownloadFile: (fileId: string, ownerId: string) => void
  onRemoveFile: (fileId: string) => void
  selectedPeer: string | null
  peerNicknames: Map<string, string>
}

export default function FilePool({ filePool, currentUserId, onDownloadFile, onRemoveFile, selectedPeer, peerNicknames }: FilePoolProps) {
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set())

  const formatDate = useCallback((timestamp: number) => {
    return new Date(timestamp).toLocaleString()
  }, [])

  const handleDownload = useCallback((fileId: string, ownerId: string) => {
    onDownloadFile(fileId, ownerId)
  }, [onDownloadFile])

  const handleRemove = useCallback((e: React.MouseEvent, fileId: string) => {
    e.stopPropagation()
    onRemoveFile(fileId)
  }, [onRemoveFile])

  const getFileIcon = (fileType: string) => {
    if (fileType.startsWith('image/')) {
      return (
        <svg className="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      )
    } else if (fileType.startsWith('video/')) {
      return (
        <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      )
    } else if (fileType.startsWith('audio/')) {
      return (
        <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
        </svg>
      )
    } else if (fileType.includes('text') || fileType.includes('document')) {
      return (
        <svg className="w-5 h-5 text-yellow-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      )
    } else {
      return (
        <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
      )
    }
  }

  const isOwner = (ownerId: string) => {
    return ownerId === currentUserId
  }

  const isDownloaded = (downloadedBy: Set<string>) => {
    return downloadedBy.has(currentUserId)
  }

  // 处理文件选择
  const handleFileSelect = (fileId: string) => {
    setSelectedFiles(prev => {
      const newSelected = new Set(prev)
      if (newSelected.has(fileId)) {
        newSelected.delete(fileId)
      } else {
        newSelected.add(fileId)
      }
      return newSelected
    })
  }

  // 处理用户文件全选
  const handleSelectAllByUser = (ownerId: string) => {
    const userFiles = filesByUser[ownerId] || []
    const userFileIds = userFiles.map(([fileId]) => fileId)
    const allSelected = userFileIds.every(fileId => selectedFiles.has(fileId))

    setSelectedFiles(prev => {
      const newSelected = new Set(prev)
      if (allSelected) {
        // 取消全选
        userFileIds.forEach(fileId => newSelected.delete(fileId))
      } else {
        // 全选
        userFileIds.forEach(fileId => newSelected.add(fileId))
      }
      return newSelected
    })
  }

  // 检查用户文件是否全选
  const isUserFilesAllSelected = (ownerId: string) => {
    const userFiles = filesByUser[ownerId] || []
    const userFileIds = userFiles.map(([fileId]) => fileId)
    return userFileIds.length > 0 && userFileIds.every(fileId => selectedFiles.has(fileId))
  }

  // 处理批量下载单个用户的文件
  const handleBatchDownloadByUser = (ownerId: string) => {
    const userFiles = filesByUser[ownerId] || []
    const userFileIds = userFiles.map(([fileId]) => fileId)
    
    // 只下载该用户选中的文件
    userFileIds.forEach(fileId => {
      if (selectedFiles.has(fileId)) {
        const item = filePool.get(fileId)
        if (item) {
          handleDownload(fileId, item.metadata.ownerId)
        }
      }
    })
  }

  const getUserName = (userId: string) => {
    if (userId === currentUserId) {
      return '我'
    }
    return peerNicknames.get(userId) || `${userId.slice(0, 8)}...`
  }

  // 按选中的同伴过滤文件
  const filteredFiles = selectedPeer 
    ? Array.from(filePool.entries()).filter(([_, item]) => item.metadata.ownerId === selectedPeer)
    : Array.from(filePool.entries())

  // 按用户分组文件
  const filesByUser = filteredFiles.reduce((acc, [fileId, item]) => {
    const ownerId = item.metadata.ownerId
    if (!acc[ownerId]) {
      acc[ownerId] = []
    }
    acc[ownerId].push([fileId, item])
    return acc
  }, {} as Record<string, [string, FilePoolItem][]>)

  return (
    <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6 lg:p-8">
      <div className="mb-4 sm:mb-6">
        <h2 className="text-lg sm:text-xl lg:text-2xl font-semibold text-gray-900">文件池</h2>
      </div>

      {Object.keys(filesByUser).length === 0 ? (
        <div className="text-center py-12">
          <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          </div>
          <h3 className="text-lg font-medium text-gray-900 mb-2">暂无文件</h3>
          <p className="text-gray-600">{selectedPeer ? '该用户还未上传文件' : '上传文件以添加到文件池'}</p>
        </div>
      ) : (
        <div className="space-y-6">
          {Object.entries(filesByUser).map(([ownerId, userFiles]) => {
            const userName = getUserName(ownerId)
            const allSelected = isUserFilesAllSelected(ownerId)
            const userSelectedCount = userFiles.filter(([fileId]) => selectedFiles.has(fileId)).length
            
            return (
              <div key={ownerId} className="space-y-3">
                <div className="flex items-center space-x-2">
                  <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-purple-600 rounded-full flex items-center justify-center flex-shrink-0">
                    <span className="text-white text-xs font-semibold">
                      {userName.charAt(0).toUpperCase()}
                    </span>
                  </div>
                  <h3 className="font-medium text-gray-900">{userName}的文件</h3>
                  <span className="text-sm text-gray-500">({userFiles.length}个文件)</span>
                  <div className="ml-auto flex items-center space-x-2">
                    {userSelectedCount > 0 && (
                      <button
                        onClick={() => handleBatchDownloadByUser(ownerId)}
                        className="px-3 py-1.5 bg-[#007aff] text-white rounded hover:bg-[#0066cc] transition-colors duration-200 text-sm"
                      >
                        批量下载 ({userSelectedCount})
                      </button>
                    )}
                    <button
                      onClick={() => handleSelectAllByUser(ownerId)}
                      className="text-sm text-blue-600 hover:text-blue-800"
                    >
                      {allSelected ? '取消全选' : '全选'}
                    </button>
                  </div>
                </div>
                
                <div className="space-y-3">
                  {userFiles.map(([fileId, item]) => {
                    const { metadata, status, downloadStatus } = item
                    const canRemove = isOwner(metadata.ownerId)
                    const hasDownloaded = isDownloaded(item.downloadedBy)
                    const isSelected = selectedFiles.has(fileId)

                    return (
                      <div key={fileId} className={`border ${isSelected ? 'border-blue-500 bg-blue-50' : 'border-gray-200'} rounded-lg p-3 sm:p-4 hover:shadow-sm transition-shadow duration-200`}>
                        <div className="flex items-start justify-between">
                          <div className="flex items-start space-x-3 flex-1 min-w-0">
                            <div className="flex-shrink-0">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => handleFileSelect(fileId)}
                                className="mt-1 w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                              />
                            </div>
                            <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center flex-shrink-0">
                              {getFileIcon(metadata.type)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center space-x-2 mb-1">
                                <h3 className="font-semibold text-gray-900 text-sm sm:text-base break-all">
                                  {metadata.name}
                                </h3>
                                {status === 'unavailable' && (
                                  <span className="px-2 py-0.5 bg-gray-100 text-gray-600 text-xs rounded-full">
                                    不可用
                                  </span>
                                )}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm text-gray-600">
                                <div>大小：<span className="font-medium">{formatBytes(metadata.size)}</span></div>
                                {metadata.type && (
                                  <div className="break-all">类型：<span className="font-medium">{metadata.type}</span></div>
                                )}
                                <div>上传时间：<span className="font-medium">{formatDate(metadata.createdAt)}</span></div>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center space-x-2 flex-shrink-0">
                            {canRemove && (
                              <button
                                onClick={(e) => handleRemove(e, fileId)}
                                className="text-gray-500 hover:text-red-500 p-1.5 rounded-lg hover:bg-red-50 transition-colors duration-200"
                                title="移除文件"
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                              </button>
                            )}
                            <button
                              onClick={() => handleDownload(fileId, metadata.ownerId)}
                              disabled={status === 'unavailable' || downloadStatus === 'downloading'}
                              className={`px-3 py-1.5 text-sm font-medium rounded-lg transition-colors duration-200 ${
                                status === 'unavailable'
                                  ? 'bg-gray-300 text-gray-600 cursor-not-allowed'
                                  : downloadStatus === 'downloading'
                                  ? 'bg-blue-200 text-blue-800'
                                  : hasDownloaded
                                  ? 'bg-green-100 text-green-800 hover:bg-green-200'
                                  : 'bg-[#007aff] text-white hover:bg-[#0066cc]'
                              }`}
                            >
                              {downloadStatus === 'downloading' ? '下载中...' : hasDownloaded ? '已下载' : '下载'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
