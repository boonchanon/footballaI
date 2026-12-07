"use client"

import { type ReactNode, useEffect, useRef, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import useSWR from "swr"
import { ExternalLink, Eye, Loader2, MessageCircle, SendHorizonal } from "lucide-react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { requestLoginFor } from "@/components/login-prompt"
import { useToast } from "@/hooks/use-toast"
import { fetchJson } from "@/lib/api-client"
import { cn } from "@/lib/utils"

// Facebook-style post popup for the community feed. It opens at once with what the feed already
// loaded (title, excerpt, images, counts) and fetches the full text and comments behind it, so
// reading a post no longer means loading a whole new page.

export type PostModalPreview = {
  id: string
  title: string
  excerpt?: string
  content?: string
  categoryLabel?: string
  timeAgo?: string
  images?: string[]
  likes?: number
  comments?: number
  views?: number
  sharedItem?: { type: string; title: string; url: string; image: string; source: string } | null
  author: { id: string; name: string; avatar: string }
}

type PostComment = {
  id: string
  content: string
  timeAgo: string
  moderationStatus?: string
  user: { id: string; name: string; avatar: string }
}

type PostDetail = { item: PostModalPreview & { content?: string }; comments: PostComment[] }

function avatarSrc(url?: string) {
  return url || "/placeholder-user.jpg"
}

export function CommunityPostModal({
  postId,
  preview,
  token,
  viewer,
  actions,
  focusComposer = false,
  onClose,
  onCommentsChanged,
}: {
  postId: string | null
  preview: PostModalPreview | null
  token: string | null
  viewer: { id: string; name?: string; avatar?: string } | null
  // Like / share buttons from the feed, so their state stays in sync with the card behind.
  actions?: ReactNode
  // Opened from the "comment" button: put the cursor in the comment box.
  focusComposer?: boolean
  onClose: () => void
  onCommentsChanged?: () => void
}) {
  const { toast } = useToast()
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState("")
  const commentsEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const { data, isLoading, error, mutate } = useSWR<PostDetail>(
    postId ? [`/community/posts/${postId}`, token || ""] : null,
    ([url, authToken]: [string, string]) =>
      fetchJson<PostDetail>(url, authToken ? { headers: { Authorization: `Bearer ${authToken}` } } : undefined),
    // Every fetch counts a view, so do not refetch just because the tab regained focus.
    { revalidateOnFocus: false, dedupingInterval: 10000 },
  )

  useEffect(() => {
    setDraft("")
    setEditingId(null)
    if (!postId || !focusComposer) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 250)
    return () => window.clearTimeout(timer)
  }, [postId, focusComposer])

  const detail = data?.item
  const post = preview || detail || null
  const rawContent = detail?.content ?? preview?.content ?? preview?.excerpt ?? ""
  // The link card below already shows the shared article, so drop the "ลิงก์อ้างอิง: <url>" line.
  const content = post?.sharedItem?.url
    ? rawContent.replace(/ลิงก์อ้างอิง\s*:?\s*\S*/g, "").replace(/\n{3,}/g, "\n\n").trim()
    : rawContent
  const images = (preview?.images?.length ? preview.images : detail?.images) || []
  const comments = [...(data?.comments || [])].reverse() // API sends newest first; read top-down like a thread
  const commentCount = preview?.comments ?? detail?.comments ?? comments.length

  function requireLogin(message: string) {
    if (token) return true
    requestLoginFor(message)
    return false
  }

  async function sendComment() {
    if (!requireLogin("กรุณาเข้าสู่ระบบเพื่อคอมเมนต์")) return
    const text = draft.trim()
    if (!text || !postId) return
    setSending(true)
    try {
      await fetchJson(`/community/posts/${postId}/comments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ content: text }),
      })
      setDraft("")
      await mutate()
      onCommentsChanged?.()
      requestAnimationFrame(() => commentsEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }))
    } catch (err) {
      toast({ title: "คอมเมนต์ไม่สำเร็จ", description: err instanceof Error ? err.message : "เกิดข้อผิดพลาด", variant: "destructive" })
    } finally {
      setSending(false)
    }
  }

  async function saveEdit(commentId: string) {
    if (!token || !editDraft.trim()) return
    try {
      await fetchJson(`/community/comments/${commentId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ content: editDraft.trim() }),
      })
      setEditingId(null)
      await mutate()
    } catch (err) {
      toast({ title: "แก้ไขคอมเมนต์ไม่สำเร็จ", description: err instanceof Error ? err.message : "เกิดข้อผิดพลาด", variant: "destructive" })
    }
  }

  async function deleteComment(commentId: string) {
    if (!token || !window.confirm("ลบคอมเมนต์นี้ใช่หรือไม่")) return
    try {
      await fetchJson(`/community/comments/${commentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      })
      await mutate()
      onCommentsChanged?.()
    } catch (err) {
      toast({ title: "ลบคอมเมนต์ไม่สำเร็จ", description: err instanceof Error ? err.message : "เกิดข้อผิดพลาด", variant: "destructive" })
    }
  }

  return (
    <Dialog open={Boolean(postId)} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-full max-w-full flex-col gap-0 overflow-hidden rounded-none border-border p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-[680px] sm:rounded-[20px]">
        <div className="flex h-14 shrink-0 items-center justify-center border-b border-border px-12">
          <DialogTitle className="truncate text-base font-bold">
            {post ? `โพสต์ของ ${post.author.name}` : "โพสต์"}
          </DialogTitle>
          <DialogDescription className="sr-only">รายละเอียดโพสต์และความคิดเห็น</DialogDescription>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {!post ? (
            <div className="flex min-h-[40vh] items-center justify-center">
              {error ? (
                <p className="text-sm text-muted-foreground">ไม่พบโพสต์นี้ หรือโพสต์ถูกลบไปแล้ว</p>
              ) : (
                <Loader2 className="h-7 w-7 animate-spin text-primary" />
              )}
            </div>
          ) : (
            <>
              <article className="px-4 pt-4">
                <div className="flex items-center gap-3">
                  <Link href={`/community/friends/${post.author.id}`}>
                    <Avatar className="h-10 w-10">
                      <AvatarImage src={avatarSrc(post.author.avatar)} />
                      <AvatarFallback>{post.author.name.charAt(0)}</AvatarFallback>
                    </Avatar>
                  </Link>
                  <div className="min-w-0">
                    <Link href={`/community/friends/${post.author.id}`} className="block truncate text-[15px] font-semibold hover:underline">
                      {post.author.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {[post.timeAgo, post.categoryLabel].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                </div>

                <h2 className="mt-3 text-lg font-bold leading-snug text-foreground">{post.title}</h2>
                {content ? (
                  <p className="mt-2 whitespace-pre-wrap break-words text-[15px] leading-7 text-foreground/90">{content}</p>
                ) : null}
                {!detail && isLoading && preview?.excerpt ? (
                  <span className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    กำลังโหลดเนื้อหาเต็ม
                  </span>
                ) : null}

                {post.sharedItem?.title && post.sharedItem.url ? (
                  <a
                    href={post.sharedItem.url}
                    target={post.sharedItem.type === "post" ? undefined : "_blank"}
                    rel="noopener noreferrer"
                    className="mt-3 flex items-center gap-3 rounded-[14px] border border-border bg-muted/50 p-2.5 transition hover:border-primary/40"
                  >
                    {post.sharedItem.image ? (
                      <span className="relative h-16 w-24 shrink-0 overflow-hidden rounded-[10px] bg-muted">
                        <Image src={post.sharedItem.image} alt="" fill className="object-cover" unoptimized />
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] uppercase tracking-wide text-muted-foreground">{post.sharedItem.source || "ลิงก์"}</span>
                      <span className="line-clamp-2 text-sm font-semibold">{post.sharedItem.title}</span>
                    </span>
                    <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </a>
                ) : null}
              </article>

              {images.length ? (
                <div className="mt-3 space-y-1">
                  {images.map((image, index) => (
                    <div key={`${image}-${index}`} className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                      <Image src={image} alt="" aria-hidden fill className="scale-110 object-cover opacity-60 blur-2xl" unoptimized />
                      <Image src={image} alt={`${post.title} ${index + 1}`} fill className="object-contain" unoptimized />
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="px-4">
                <div className="flex items-center justify-between py-2.5 text-xs text-muted-foreground">
                  <span>{post.likes ? `${post.likes.toLocaleString("th-TH")} คนถูกใจ` : "ยังไม่มีคนกดถูกใจ"}</span>
                  <span className="flex items-center gap-3">
                    <span>{commentCount} ความคิดเห็น</span>
                    {typeof post.views === "number" ? (
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3.5 w-3.5" />
                        {post.views}
                      </span>
                    ) : null}
                  </span>
                </div>
                {actions ? <div className="border-y border-border py-1">{actions}</div> : <div className="border-t border-border" />}
              </div>

              <section className="space-y-3 px-4 py-4" aria-label="ความคิดเห็น">
                {isLoading && !data ? (
                  [0, 1, 2].map((index) => (
                    <div key={index} className="flex gap-2">
                      <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-muted" />
                      <div className="h-14 w-2/3 animate-pulse rounded-2xl bg-muted" />
                    </div>
                  ))
                ) : comments.length ? (
                  comments.map((comment) => {
                    const mine = Boolean(viewer?.id && comment.user.id === viewer.id)
                    return (
                      <div key={comment.id} className="flex gap-2">
                        <Avatar className="h-8 w-8 shrink-0">
                          <AvatarImage src={avatarSrc(comment.user.avatar)} />
                          <AvatarFallback>{comment.user.name.charAt(0)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 max-w-[85%]">
                          {editingId === comment.id ? (
                            <div className="space-y-2">
                              <textarea
                                value={editDraft}
                                onChange={(event) => setEditDraft(event.target.value)}
                                rows={2}
                                autoFocus
                                className="w-full min-w-[240px] resize-none rounded-2xl border border-border bg-muted px-3 py-2 text-sm outline-none focus:border-primary/50"
                              />
                              <div className="flex gap-3 px-1 text-xs font-semibold">
                                <button type="button" onClick={() => setEditingId(null)} className="text-muted-foreground hover:underline">ยกเลิก</button>
                                <button type="button" onClick={() => void saveEdit(comment.id)} className="text-primary hover:underline">บันทึก</button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="rounded-2xl bg-muted px-3 py-2">
                                <p className="text-[13px] font-semibold text-foreground">{comment.user.name}</p>
                                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground/90">{comment.content}</p>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-3 px-3 text-[11px] text-muted-foreground">
                                <span>{comment.timeAgo}</span>
                                {comment.moderationStatus === "pending_review" ? <span className="text-amber-600">รอตรวจสอบ</span> : null}
                                {mine ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingId(comment.id)
                                        setEditDraft(comment.content)
                                      }}
                                      className="font-semibold hover:underline"
                                    >
                                      แก้ไข
                                    </button>
                                    <button type="button" onClick={() => void deleteComment(comment.id)} className="font-semibold hover:text-destructive hover:underline">
                                      ลบ
                                    </button>
                                  </>
                                ) : null}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="flex flex-col items-center gap-1 py-6 text-center text-muted-foreground">
                    <MessageCircle className="h-7 w-7 opacity-50" />
                    <p className="text-sm font-medium">ยังไม่มีความคิดเห็น</p>
                    <p className="text-xs">เป็นคนแรกที่แสดงความคิดเห็น</p>
                  </div>
                )}
                <div ref={commentsEndRef} />
              </section>
            </>
          )}
        </div>

        {post ? (
          <div className="shrink-0 border-t border-border bg-card px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
            {token ? (
              <form
                className="flex items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void sendComment()
                }}
              >
                <Avatar className="h-8 w-8 shrink-0">
                  <AvatarImage src={avatarSrc(viewer?.avatar)} />
                  <AvatarFallback>{viewer?.name?.charAt(0) || "?"}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-1 items-end rounded-[20px] bg-muted pl-3.5 pr-1 focus-within:ring-2 focus-within:ring-primary/30">
                  <textarea
                    ref={inputRef}
                    value={draft}
                    onChange={(event) => {
                      setDraft(event.target.value)
                      event.target.style.height = "auto"
                      event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault()
                        void sendComment()
                      }
                    }}
                    rows={1}
                    maxLength={1000}
                    placeholder={`แสดงความคิดเห็นในชื่อ ${viewer?.name || "คุณ"}`}
                    aria-label="เขียนความคิดเห็น"
                    className="max-h-[120px] min-h-[40px] flex-1 resize-none bg-transparent py-2.5 text-sm outline-none placeholder:text-muted-foreground"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    aria-label="ส่งความคิดเห็น"
                    className="mb-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-primary transition hover:bg-primary/10 disabled:text-muted-foreground disabled:opacity-60"
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizonal className="h-4 w-4" />}
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => requestLoginFor("กรุณาเข้าสู่ระบบเพื่อคอมเมนต์")}
                className={cn("flex h-11 w-full items-center gap-2 rounded-[20px] bg-muted px-4 text-left text-sm text-muted-foreground transition hover:bg-muted/70")}
              >
                <MessageCircle className="h-4 w-4" />
                เข้าสู่ระบบเพื่อแสดงความคิดเห็น
              </button>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
