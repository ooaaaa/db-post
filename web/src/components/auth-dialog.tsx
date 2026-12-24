'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PasswordInput } from '@/components/ui/password-input'
import {
  clearStoredToken,
  setStoredToken,
  settleTokenPrompt,
  subscribeAuthRequired,
  verifyToken,
  type AuthRequiredReason,
} from '@/lib/api/auth-session'

/**
 * 全局 Token 重新输入弹窗
 * 任意请求返回 401 时由 auth-session 触发，验证通过后覆盖 localStorage
 */
export function AuthDialog() {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<AuthRequiredReason>('expired')
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    return subscribeAuthRequired((nextReason) => {
      setReason(nextReason)
      setToken('')
      setError('')
      setChecking(false)
      setOpen(true)
    })
  }, [])

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setOpen(true)
      return
    }
    // 校验中不允许关闭，避免请求一直挂起
    if (checking) return
    setOpen(false)
    settleTokenPrompt(null)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const value = token.trim()
    if (!value) {
      setError('请输入访问 Token')
      return
    }

    setChecking(true)
    setError('')
    try {
      const result = await verifyToken(value)
      if (result === 'valid') {
        setStoredToken(value)
        setOpen(false)
        settleTokenPrompt(value)
      } else {
        setError(
          result === 'rate_limited'
            ? '尝试次数过多，请稍后再试'
            : 'Token 错误，请重新输入',
        )
        setChecking(false)
      }
    } catch {
      setError('无法连接网关服务，请稍后重试')
      setChecking(false)
    }
  }

  const handleLogout = () => {
    clearStoredToken()
    setOpen(false)
    settleTokenPrompt(null)
    window.location.replace('/login')
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {reason === 'missing' ? '需要访问 Token' : 'Token 已失效'}
          </DialogTitle>
          <DialogDescription>
            请输入网关的访问 Token。验证通过后会保存在本机浏览器，并自动重试刚才的请求。
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <PasswordInput
            autoFocus
            placeholder="请输入访问 Token"
            value={token}
            disabled={checking}
            onChange={(event) => {
              setToken(event.target.value)
              setError('')
            }}
          />
          {error && <p className="text-destructive text-xs">{error}</p>}
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground"
              disabled={checking}
              onClick={handleLogout}
            >
              退出登录
            </Button>
            <Button type="submit" disabled={checking || !token.trim()}>
              {checking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                '验证并继续'
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
