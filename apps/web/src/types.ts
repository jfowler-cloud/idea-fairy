/** Shared type definitions for the Idea Fairy frontend. */

export interface Idea {
  ideaId?: string
  submitterId?: string
  submitterName?: string
  rawPainPoint?: string
  status?: string
  createdAt?: number
  updatedAt?: number
  title?: string
  description?: string
  category?: string
  effort?: string
  impactScore?: number
  urgencyScore?: number
  estimatedTimeSaved?: string
  affectedTeams?: string[]
  alignmentTags?: string[]
  priorityScore?: number
  priorityOverride?: number
  kpiAlignment?: Record<string, number>
  initiativeAlignment?: string[]
  lastScoredAt?: number
  enrichedAt?: number
  adminNotes?: string
  estimatedTimeline?: string
}

export interface ScoringRun {
  runId: string
  contextId?: string
  contextVersion?: number
  ideasScored?: number
  topIdeas?: Idea[]
  triggeredBy?: string
  durationMs?: number
  createdAt?: number
  expiresAt?: number
}
