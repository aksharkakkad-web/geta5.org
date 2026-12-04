export const efficacyPhases = ['baseline', 'post', 'delayed'] as const
export type EfficacyPhase = (typeof efficacyPhases)[number]

export const efficacyPhaseNames: Record<EfficacyPhase, string> = {
  baseline: 'Baseline check',
  post: 'Follow-up check',
  delayed: 'Delayed check',
}

type Pilot = { id: string; title: string; className: string; synthetic: boolean }
type Window = { phase: EfficacyPhase; opensAt: string; closesAt: string }

export type EfficacyList = {
  checks: Array<Pilot & { phases: Array<Window & { receivedAt: string | null }> }>
  reports: Pilot[]
}

export type EfficacyReceipt = { status: 'submitted'; receivedAt: string }
export type EfficacyOpenForm = {
  status: 'open'
  title: string
  synthetic: boolean
  closesAt: string
  questions: Array<{
    id: string
    prompt: string
    stimulus: string | null
    choices: Array<{ id: string; text: string }>
  }>
}
export type EfficacyForm = EfficacyOpenForm | EfficacyReceipt

export const efficacyComparisons = [
  { key: 'postPaired', phase: 'post', name: 'Baseline to follow-up' },
  { key: 'delayedPaired', phase: 'delayed', name: 'Baseline to delayed check' },
] as const

export const efficacyPairRule =
  'Each comparison uses active learners who completed both checks without reported prior exposure or help.'

/** Shared by the report page and CSV export so the caveat travels with the numbers. */
export const efficacyStudyCaveat =
  'Observed change in an uncontrolled single-class pilot without a comparison group; it does not show that GetA5 caused the change. '
  + 'Small groups can be identifiable. Review before any external use.'

export type EfficacyPair = {
  n: number
  baselineMean: number | null
  followupMean: number | null
  meanChange: number | null
  standardError: number | null
}

export type EfficacyReport = {
  title: string
  protocolVersion: string
  capturedAt: string
  design: 'uncontrolled_pairs'
  synthetic: boolean
  enrolled: number
  withdrawn: number
  phases: Array<Window & {
    formKey: string
    formVersion: number
    submitted: number
    missing: number
    excluded: number
  }>
  postPaired: EfficacyPair
  delayedPaired: EfficacyPair
}
