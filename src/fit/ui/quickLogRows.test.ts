import { describe, expect, it } from 'vitest'
import type { FitSet, PlannedExercise } from '../types'
import { initialRows } from './QuickLogSheet'

const ex: PlannedExercise = { id: 'bench', name: 'Incline Dumbbell Bench Press', sets: 3, repsMin: 8, repsMax: 10, perSide: false, weightG: null, restSec: 90 }
const set = (setNo: number, weightG: number | null, reps = 9): FitSet => ({ id: `s${setNo}`, sessionId: 'x', exerciseId: 'bench', setNo, reps, weightG, loggedAt: '2026-11-20T11:00:00Z', restUntil: null })

describe('initialRows (log-as-done sheet defaults)', () => {
  it('leaves the weight unpicked when neither the plan nor history knows it — never guesses “no dumbbell”', () => {
    expect(initialRows(ex, [], []).map((r) => r.weightG)).toEqual([undefined, undefined, undefined])
    expect(initialRows(ex, [], []).every((r) => r.on && r.reps === 8)).toBe(true)
  })
  it('uses the plan weight, then the last session, and keeps a deliberate bodyweight set', () => {
    expect(initialRows({ ...ex, weightG: 8000 }, [], []).map((r) => r.weightG)).toEqual([8000, 8000, 8000])
    expect(initialRows(ex, [], [set(1, 12000, 10), set(2, 12000, 9)]).map((r) => [r.weightG, r.reps])).toEqual([[12000, 10], [12000, 9], [12000, 8]])
    expect(initialRows(ex, [], [set(1, null, 12)])[0]).toMatchObject({ weightG: null, reps: 12 })
  })
  it('shows what is already logged today and unticks the rest', () => {
    const rows = initialRows(ex, [set(2, 16000, 7)], [])
    expect(rows.map((r) => r.on)).toEqual([false, true, false])
    expect(rows[1]).toMatchObject({ weightG: 16000, reps: 7 })
  })
})
