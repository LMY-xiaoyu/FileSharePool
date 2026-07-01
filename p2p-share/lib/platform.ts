export type RuntimeEnv = 'web' | 'wechat-h5' | 'wechat-mini'

export interface PlatformContext {
  env: RuntimeEnv
  userAgent: string
  isSecureContext: boolean
  viewport: {
    width: number
    height: number
  }
}

declare const wx: any

export function detectRuntimeEnv(): RuntimeEnv {
  if (typeof wx !== 'undefined' && wx?.getSystemInfoSync) {
    return 'wechat-mini'
  }

  if (typeof navigator !== 'undefined' && /micromessenger/i.test(navigator.userAgent)) {
    return 'wechat-h5'
  }

  return 'web'
}

export function getPlatformContext(): PlatformContext {
  if (typeof window === 'undefined') {
    return {
      env: 'web',
      userAgent: '',
      isSecureContext: false,
      viewport: {
        width: 0,
        height: 0
      }
    }
  }

  return {
    env: detectRuntimeEnv(),
    userAgent: navigator.userAgent,
    isSecureContext: window.isSecureContext,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight
    }
  }
}

export function isWechatContainer() {
  const env = detectRuntimeEnv()
  return env === 'wechat-h5' || env === 'wechat-mini'
}
