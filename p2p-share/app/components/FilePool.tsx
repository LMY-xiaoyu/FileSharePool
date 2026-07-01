'use client'

import { useCallback, useMemo, useState } from 'react'
import { formatBytes } from '@/chunking'

interface FilePoolItem {
  metadata: {
    fileId: string
    name: string
    size: number
    type: string
    createdAt: number
    ownerId: string
    uploadedAt?: number
  }
  status: 'available' | 'unavailable'
  downloadStatus: 'idle' | 'downloading' | 'completed' | 'error'
  downloadedBy: Set<string>
  lastUpdated: number
}

interface FilePoolProps {
  filePool: Map<string, FilePoolItem>
  currentUserId: string
  onDownloadFile: (fileId: string, ownerId: string) => void | Promise<void>
  onRemoveFile: (fileId: string) => void
  selectedPeer: string | null
  peerNicknames: Map<string, string>
  connectionStates: Map<string, string>
  compact?: boolean
}

export default function FilePool({
  filePool,
  currentUserId,
  onDownloadFile,
  onRemoveFile,
  selectedPeer,
  peerNicknames,
  connectionStates,
  compact = false
}: FilePoolProps) {
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set())
  const [expandedOwners, setExpandedOwners] = useState<Set<string>>(new Set())

  const filteredFiles = useMemo(() => {
    const entries = Array.from(filePool.entries())
    if (!selectedPeer) return entries
    return entries.filter(([, item]) => item.metadata.ownerId === selectedPeer)
  }, [filePool, selectedPeer])

  const filesByUser = useMemo(() => {
    return filteredFiles.reduce((acc, [fileId, item]) => {
      const ownerId = item.metadata.ownerId || 'unknown'
      if (!acc[ownerId]) acc[ownerId] = []
      acc[ownerId].push([fileId, item])
      return acc
    }, {} as Record<string, [string, FilePoolItem][]>)
  }, [filteredFiles])

  const formatDate = useCallback((timestamp: number) => {
    return new Date(timestamp).toLocaleString()
  }, [])

  const getUserName = (userId: string) => {
    if (userId === currentUserId) return '我'
    if (userId === 'unknown') return '未知用户'
    return peerNicknames.get(userId) || `${userId.slice(0, 8)}...`
  }

  const isConnectedToOwner = (ownerId: string) => {
    if (ownerId === currentUserId) return true
    const state = connectionStates.get(ownerId)
    if (!state) return false
    const normalized = state.toLowerCase()
    return normalized.includes('connected') && !normalized.includes('disconnected') && !normalized.includes('failed')
  }

  const hasDownloadedFile = (item: FilePoolItem) => {
    return item.metadata.ownerId !== currentUserId && item.downloadedBy.has(currentUserId)
  }

  const isBatchDownloadCandidate = (item: FilePoolItem) => {
    return (
      item.metadata.ownerId !== currentUserId &&
      item.status !== 'unavailable' &&
      item.downloadStatus !== 'downloading' &&
      isConnectedToOwner(item.metadata.ownerId)
    )
  }

  const getFileIcon = (fileType: string) => {
    const color = fileType.startsWith('image/')
      ? 'text-blue-600'
      : fileType.startsWith('video/')
      ? 'text-red-600'
      : fileType.startsWith('audio/')
      ? 'text-green-600'
      : fileType.includes('text') || fileType.includes('document')
      ? 'text-yellow-600'
      : 'text-gray-600'

    return (
      <svg className={`w-5 h-5 ${color}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    )
  }

  const toggleFile = (fileId: string) => {
    setSelectedFiles(prev => {
      const next = new Set(prev)
      if (next.has(fileId)) next.delete(fileId)
      else next.add(fileId)
      return next
    })
  }

  const toggleOwner = (ownerId: string) => {
    setExpandedOwners(prev => {
      const next = new Set(prev)
      if (next.has(ownerId)) next.delete(ownerId)
      else next.add(ownerId)
      return next
    })
  }

  const toggleUserFiles = (ownerId: string) => {
    const userFiles = filesByUser[ownerId] || []
    const ids = userFiles.map(([fileId]) => fileId)
    const allSelected = ids.every(id => selectedFiles.has(id))

    setSelectedFiles(prev => {
      const next = new Set(prev)
      ids.forEach(id => {
        if (allSelected) next.delete(id)
        else next.add(id)
      })
      return next
    })
  }

  const batchDownload = (ownerId: string) => {
    const userFiles = filesByUser[ownerId] || []
    userFiles.forEach(([fileId, item]) => {
      if (selectedFiles.has(fileId) && isBatchDownloadCandidate(item)) {
        onDownloadFile(fileId, item.metadata.ownerId)
      }
    })
  }

  const renderFileAction = (fileId: string, item: FilePoolItem) => {
    const { metadata, status, downloadStatus } = item
    const isOwner = metadata.ownerId === currentUserId
    const canConnect = isConnectedToOwner(metadata.ownerId)
    const hasDownloaded = !isOwner && item.downloadedBy.has(currentUserId)
    const isDownloading = downloadStatus === 'downloading'
    const disabled = isOwner || !canConnect || status === 'unavailable' || isDownloading

    const buttonText = isOwner
      ? '本机文件'
      : !canConnect
      ? '无法连接'
      : isDownloading
      ? '下载中...'
      : hasDownloaded
      ? '重新下载'
      : '下载'

    const buttonClass = isOwner
      ? 'bg-gray-100 text-gray-600 cursor-not-allowed'
      : !canConnect || status === 'unavailable'
      ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
      : isDownloading
      ? 'bg-blue-200 text-blue-800'
      : hasDownloaded
      ? 'bg-green-100 text-green-800 hover:bg-green-200'
      : 'bg-[#007aff] text-white hover:bg-[#0066cc]'

    return (
      <div className="flex items-center justify-end gap-2 flex-shrink-0 w-full sm:w-auto">
        {isOwner && (
          <button
            onClick={(event) => {
              event.stopPropagation()
              onRemoveFile(fileId)
            }}
            className="text-gray-500 hover:text-red-500 p-2 rounded-lg hover:bg-red-50 transition-colors duration-200"
            title="移除文件"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
        <button
          onClick={() => onDownloadFile(fileId, metadata.ownerId)}
          disabled={disabled}
          title={isOwner ? '本机文件，可直接移除' : !canConnect ? '无法与该用户建立连接' : undefined}
          className={`px-3 py-2 text-sm font-medium rounded-lg transition-colors duration-200 min-w-[6rem] ${buttonClass}`}
        >
          {buttonText}
        </button>
      </div>
    )
  }

  return (
    <div className="bg-white rounded-xl sm:rounded-2xl shadow-sm sm:shadow-lg p-3 sm:p-6 lg:p-8">
      <div className="mb-3 sm:mb-6">
        <h2 className="text-base sm:text-xl lg:text-2xl font-semibold text-gray-900">文件池</h2>
      </div>

      {Object.keys(filesByUser).length === 0 ? (
        <div className="text-center py-10 sm:py-12">
          <div className="w-12 h-12 sm:w-16 sm:h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-3 sm:mb-4">
            <svg className="w-6 h-6 sm:w-8 sm:h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          </div>
          <h3 className="text-base sm:text-lg font-medium text-gray-900 mb-2">暂无文件</h3>
          <p className="text-sm text-gray-600">{selectedPeer ? '该用户还没有上传文件' : '上传文件以添加到文件池'}</p>
        </div>
      ) : (
        <div className={compact ? 'space-y-2' : 'space-y-6'}>
          {Object.entries(filesByUser).map(([ownerId, userFiles]) => {
            const userName = getUserName(ownerId)
            const selectedCount = userFiles.filter(([fileId]) => selectedFiles.has(fileId)).length
            const selectedDownloadableCount = userFiles.filter(([fileId, item]) => selectedFiles.has(fileId) && isBatchDownloadCandidate(item)).length
            const allSelected = userFiles.length > 0 && selectedCount === userFiles.length
            const canBatchDownload = ownerId !== currentUserId && selectedDownloadableCount > 0
            const canCompactBatchDownload = compact && ownerId !== currentUserId && selectedDownloadableCount > 0
            const expanded = !compact || expandedOwners.has(ownerId)

            return (
              <div key={ownerId} className={compact ? 'border border-gray-200 rounded-lg overflow-hidden' : 'space-y-3'}>
                <div
                  onClick={() => compact && toggleOwner(ownerId)}
                  className={`${compact ? 'w-full p-3 hover:bg-gray-50 cursor-pointer' : 'w-full'} flex items-center gap-2 text-left`}
                >
                  <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-purple-600 rounded-full flex items-center justify-center flex-shrink-0">
                    <span className="text-white text-xs font-semibold">{userName.charAt(0).toUpperCase()}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-medium text-gray-900 truncate">{userName}的文件</h3>
                    <span className="text-xs sm:text-sm text-gray-500">{userFiles.length} 个文件</span>
                  </div>
                  {compact ? (
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {canCompactBatchDownload && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            batchDownload(ownerId)
                          }}
                          className="px-2.5 py-1.5 bg-[#007aff] text-white rounded-md text-xs font-medium"
                        >
                          下载({selectedDownloadableCount})
                        </button>
                      )}
                      {ownerId !== currentUserId && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            toggleUserFiles(ownerId)
                          }}
                          className="px-2 py-1.5 text-blue-600 text-xs font-medium"
                        >
                          {allSelected ? '取消' : '全选'}
                        </button>
                      )}
                      <svg className={`w-4 h-4 text-gray-500 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  ) : (
                    <div className="ml-auto flex items-center gap-2">
                      {canBatchDownload && (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(event) => {
                            event.stopPropagation()
                            batchDownload(ownerId)
                          }}
                          className="px-3 py-1.5 bg-[#007aff] text-white rounded hover:bg-[#0066cc] transition-colors duration-200 text-sm cursor-pointer"
                        >
                          批量下载 ({selectedDownloadableCount})
                        </span>
                      )}
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(event) => {
                          event.stopPropagation()
                          toggleUserFiles(ownerId)
                        }}
                        className="text-sm text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        {allSelected ? '取消全选' : '全选'}
                      </span>
                    </div>
                  )}
                </div>

                {expanded && (
                  <div className={compact ? 'border-t divide-y divide-gray-100' : 'space-y-3'}>
                    {userFiles.map(([fileId, item]) => {
                      const { metadata, status } = item
                      const isSelected = selectedFiles.has(fileId)
                      const hasDownloaded = hasDownloadedFile(item)

                      if (compact) {
                        return (
                          <div key={fileId} className="p-3">
                            <div className="flex items-start gap-2">
                              {metadata.ownerId !== currentUserId && (
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleFile(fileId)}
                                  className="mt-2 w-4 h-4 text-blue-600 rounded focus:ring-blue-500 flex-shrink-0"
                                />
                              )}
                              <div className="w-9 h-9 bg-gray-100 rounded-lg flex items-center justify-center flex-shrink-0">
                                {getFileIcon(metadata.type)}
                              </div>
                              <div className="flex-1 min-w-0">
                                <h3 className="font-medium text-gray-900 text-sm break-all line-clamp-2">{metadata.name}</h3>
                                <div className="mt-1 flex items-center gap-2 text-xs text-gray-500">
                                  <span>{formatBytes(metadata.size)}</span>
                                  {hasDownloaded && <span className="px-1.5 py-0.5 bg-green-100 text-green-700 rounded">已下载</span>}
                                  {status === 'unavailable' && <span>不可用</span>}
                                </div>
                              </div>
                            </div>
                            <div className="mt-2">
                              {renderFileAction(fileId, item)}
                            </div>
                          </div>
                        )
                      }

                      return (
                        <div key={fileId} className={`border ${isSelected ? 'border-blue-500 bg-blue-50' : 'border-gray-200'} rounded-lg p-3 sm:p-4 hover:shadow-sm transition-shadow duration-200`}>
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                            <div className="flex items-start space-x-3 flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleFile(fileId)}
                                className="mt-1 w-4 h-4 text-blue-600 rounded focus:ring-blue-500 flex-shrink-0"
                              />
                              <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center flex-shrink-0">
                                {getFileIcon(metadata.type)}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1">
                                  <h3 className="font-semibold text-gray-900 text-sm sm:text-base break-all">{metadata.name}</h3>
                                  {hasDownloaded && (
                                    <span className="px-2 py-0.5 bg-green-100 text-green-700 text-xs rounded-full flex-shrink-0">已下载</span>
                                  )}
                                  {status === 'unavailable' && (
                                    <span className="px-2 py-0.5 bg-gray-100 text-gray-600 text-xs rounded-full">不可用</span>
                                  )}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2 text-xs sm:text-sm text-gray-600">
                                  <div>大小: <span className="font-medium">{formatBytes(metadata.size)}</span></div>
                                  {metadata.type && <div className="break-all">类型: <span className="font-medium">{metadata.type}</span></div>}
                                  <div>上传时间: <span className="font-medium">{formatDate(metadata.uploadedAt || metadata.createdAt)}</span></div>
                                </div>
                              </div>
                            </div>
                            {renderFileAction(fileId, item)}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
