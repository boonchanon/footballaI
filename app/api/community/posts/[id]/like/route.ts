import { NextRequest } from "next/server"

import { requireAuthUser } from "@/lib/server/auth"
import { createCommunityNotification } from "@/lib/server/community-notifications"
import { loadReactionSummaries, parseReaction } from "@/lib/server/community-reactions"
import { assertCommunityInteractionAllowed } from "@/lib/server/content-moderation"
import { connectDatabase } from "@/lib/server/db"
import { errorResponse, ok } from "@/lib/server/http"
import { CommunityPost, PostLike } from "@/lib/server/models"

// Body (optional): { reaction: "like" | "goal" | "fire" | "laugh" | "sad" }.
// No reaction, or the same one the user already gave, toggles it off; a different one swaps it.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await connectDatabase()
    const user = await requireAuthUser(request)
    await assertCommunityInteractionAllowed(user._id.toString(), "like")
    const { id } = await params
    const post = await CommunityPost.findById(id)
    if (!post) return errorResponse("Post not found", 404)

    const body = await request.json().catch(() => ({}))
    const requested = parseReaction(body?.reaction)

    const existingLike = await PostLike.findOne({ post: post._id, user: user._id })
    const userId = user._id.toString()
    const likedBy = Array.isArray(post.likedBy) ? post.likedBy.map((item: any) => item?.toString?.() || String(item)) : []
    let liked = false
    let reaction: string | null = null

    if (existingLike && requested && (existingLike.reaction || "like") !== requested) {
      await PostLike.updateOne({ _id: existingLike._id }, { $set: { reaction: requested } }, { strict: false })
      liked = true
      reaction = requested
    } else if (existingLike) {
      await existingLike.deleteOne()
      post.likesCount = Math.max(0, Number(post.likesCount || 0) - 1)
      if (typeof post.likes === "number") {
        post.likes = Math.max(0, Number(post.likes || 0) - 1)
      }
      if (Array.isArray(post.likedBy)) {
        post.likedBy = likedBy.filter((item: string) => item !== userId)
      }
      await post.save()
    } else {
      await PostLike.create({ post: post._id, user: user._id, reaction: requested || "like" })
      post.likesCount = Math.max(Number(post.likesCount || 0), Number(post.likes || 0), likedBy.length) + 1
      if (typeof post.likes === "number") {
        post.likes = Math.max(Number(post.likes || 0), likedBy.length) + 1
      }
      if (Array.isArray(post.likedBy) && !likedBy.includes(userId)) {
        post.likedBy = [...likedBy, userId]
      }
      await post.save()
      await createCommunityNotification({
        recipientId: post.author.toString(),
        actorId: user._id.toString(),
        postId: post._id.toString(),
        type: "post_like",
      })
      liked = true
      reaction = requested || "like"
    }

    const summary = await loadReactionSummaries([post._id.toString()])

    return ok({
      liked,
      reaction,
      reactions: summary.counts.get(post._id.toString()) || {},
      likes: Math.max(Number(post.likesCount || 0), Number(post.likes || 0), Array.isArray(post.likedBy) ? post.likedBy.length : 0),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to like post"
    return errorResponse(message, message === "Authentication required" ? 401 : 500)
  }
}
