'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/password-input'
import { Database, ArrowRight, Loader2 } from 'lucide-react'
import { setStoredToken, verifyToken } from '@/lib/api/auth-session'

export default function LoginPage() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const token = password.trim()
    if (!token) {
      setError('请输入访问 Token')
      return
    }

    setError('')
    setLoading(true)

    try {
      const result = await verifyToken(token)
      if (result === 'valid') {
        setStoredToken(token)
        // 整页跳转，确保首页以新 Token 重新初始化
        window.location.replace('/')
        return
      }
      setError(result === 'rate_limited' ? '尝试次数过多，请 1 小时后再试' : 'Token 错误，请重新输入')
    } catch {
      setError('无法连接网关服务，请检查网络或服务地址')
    }
    setLoading(false)
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background relative overflow-hidden">
      {/* 背景装饰 - 微妙的网格 */}
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: `
            linear-gradient(oklch(0.62 0.15 160) 1px, transparent 1px),
            linear-gradient(90deg, oklch(0.62 0.15 160) 1px, transparent 1px)
          `,
          backgroundSize: '60px 60px',
        }}
      />
      {/* 渐变光晕 */}
      <div
        className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full opacity-[0.06]"
        style={{
          background: 'radial-gradient(circle, oklch(0.62 0.15 160), transparent 70%)',
        }}
      />

      <div className="w-full max-w-sm relative z-10">
        {/* Logo 区域 */}
        <div className="flex flex-col items-center mb-10">
          <div className="w-14 h-14 rounded-xl bg-primary/10 flex items-center justify-center mb-5 ring-1 ring-primary/20">
            <Database className="w-7 h-7 text-primary" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">DBX</h1>
          <p className="text-[13px] text-muted-foreground mt-1.5">轻量级数据库管理工具</p>
        </div>

        {/* 登录卡片 */}
        <div className="bg-card rounded-xl border border-border/60 p-6 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                访问 Token
              </label>
              <PasswordInput
                placeholder="请输入访问 Token"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError('') }}
                className="h-9 text-sm bg-background"
                autoFocus
              />
              {error && (
                <p className="text-destructive text-xs mt-2">{error}</p>
              )}
            </div>

            <Button
              type="submit"
              className="w-full h-9 text-sm gap-2"
              disabled={loading || !password}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  进入
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              )}
            </Button>
          </form>
        </div>

        <p className="text-center text-[11px] text-muted-foreground/60 mt-6">
          DBX v0.2.0
        </p>
      </div>
    </div>
  )
}
