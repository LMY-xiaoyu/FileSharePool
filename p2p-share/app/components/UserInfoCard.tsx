'use client'

import { useState, useRef } from 'react'

interface UserInfoCardProps {
  user: {
    id: string
    nickname: string
    isHost: boolean
  } | null
  onSetNickname: (nickname: string) => void
}

export default function UserInfoCard({ user, onSetNickname }: UserInfoCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [editValue, setEditValue] = useState('')
  const [error, setError] = useState('')
  const editContainerRef = useRef<HTMLDivElement>(null)

  const handleSaveNickname = () => {
    if (!editValue.trim()) {
      setError('昵称不能为空')
      return
    }
    if (editValue.length > 20) {
      setError('昵称长度不能超过20个字符')
      return
    }
    
    onSetNickname(editValue.trim())
    setIsEditing(false)
    setError('')
  }

  // 点击其他地方自动取消编辑
  const handleClickOutside = (event: MouseEvent) => {
    if (editContainerRef.current && !editContainerRef.current.contains(event.target as Node)) {
      setIsEditing(false)
      setError('')
    }
  }

  // 处理修改按钮点击
  const handleEditClick = () => {
    if (user) {
      setEditValue(user.nickname)
      setIsEditing(true)
      // 延迟添加事件监听器，确保编辑框已经渲染
      setTimeout(() => {
        document.addEventListener('mousedown', handleClickOutside)
      }, 100)
    }
  }

  // 处理确定按钮点击
  const handleConfirmClick = () => {
    handleSaveNickname()
    document.removeEventListener('mousedown', handleClickOutside)
  }

  if (!user) {
    return (
      <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">个人信息</h3>
        <div className="text-gray-500 text-sm">加载中...</div>
      </div>
    )
  }

  return (
    <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6">
      <h3 className="text-lg font-semibold text-gray-900 mb-4">个人信息</h3>
      
      <div className="space-y-4">
        {/* Nickname */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">昵称</label>
          {isEditing ? (
            <div ref={editContainerRef} className="space-y-2">
              <div className="flex space-x-2">
                <input
                  type="text"
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  className="flex-1 px-2 py-1 border border-gray-300 rounded text-gray-900 focus:outline-none"
                  placeholder="输入新昵称"
                  maxLength={20}
                  autoFocus
                />
                <button
                  onClick={handleConfirmClick}
                  className="px-2 py-1 bg-[#007aff] text-white rounded hover:bg-[#0066cc] text-sm whitespace-nowrap"
                >
                  确定
                </button>
              </div>
              {error && (
                <div className="text-red-600 text-xs">{error}</div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <div className="text-gray-900 font-medium">{user.nickname}</div>
              <button
                onClick={handleEditClick}
                className="text-blue-600 hover:text-blue-800 text-sm"
              >
                修改
              </button>
            </div>
          )}
        </div>

        {/* User ID */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">用户 ID</label>
          <div className="text-gray-600 text-sm font-mono break-all">{user.id}</div>
        </div>

        {/* Role */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">角色</label>
          <div className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
            user.isHost
              ? 'bg-yellow-100 text-yellow-800'
              : 'bg-gray-100 text-gray-800'
          }`}>
            {user.isHost ? '房主' : '成员'}
          </div>
        </div>
      </div>
    </div>
  )
}