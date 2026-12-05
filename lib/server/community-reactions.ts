import { Types } from "mongoose"

import { PostLike } from "./models"

export const REACTION_TYPES = ["like", "goal", "fire", "laugh", "sad"] as const
export type ReactionType = (typeof REACTION_TYPES)[number]
export type ReactionCounts = Partial<Record<ReactionType, number>>

export function parseReaction(value: unknown): ReactionType | null {
  return typeof value === "string" && (REACTION_TYPES as readonly string[]).includes(value) ? (value as ReactionType) : null
}

function asReaction(value: unknown): ReactionType {
  return parseReaction(value) || "like"
}

// Per-post reaction counts plus the viewer's own reaction, for a page of posts in two queries.
export async function loadReactionSummaries(postIds: string[], viewerId?: string) {
  const ids = postIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id))
  const counts = new Map<string, ReactionCounts>()
  const mine = new Map<string, ReactionType>()
  if (!ids.length) return { counts, mine }

  const [grouped, own] = await Promise.all([
    PostLike.aggregate<{ _id: { post: Types.ObjectId; reaction: string | null }; count: number }>([
      { $match: { post: { $in: ids } } },
      { $group: { _id: { post: "$post", reaction: "$reaction" }, count: { $sum: 1 } } },
    ]),
    viewerId && Types.ObjectId.isValid(viewerId)
      ? PostLike.find({ post: { $in: ids }, user: new Types.ObjectId(viewerId) }).select("post reaction").lean<Array<{ post: Types.ObjectId; reaction?: string }>>()
      : Promise.resolve([]),
  ])

  for (const row of grouped) {
    const postId = row._id.post.toString()
    const reaction = asReaction(row._id.reaction)
    const entry = counts.get(postId) || {}
    entry[reaction] = (entry[reaction] || 0) + row.count
    counts.set(postId, entry)
  }
  for (const row of own) mine.set(row.post.toString(), asReaction(row.reaction))
  return { counts, mine }
}
