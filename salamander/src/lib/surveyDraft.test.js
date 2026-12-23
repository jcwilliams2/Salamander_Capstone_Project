import { describe, it, expect } from 'vitest'
import { loadDraft, saveDraft, clearDraft } from './surveyDraft'

function fakeStorage() {
    const data = new Map()
    return {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => data.set(k, v),
        removeItem: (k) => data.delete(k),
    }
}
const IDS = ['a', 'b', 'c']

describe('surveyDraft', () => {
    it('returns null when nothing is saved', () => {
        expect(loadDraft('u1', IDS, fakeStorage())).toBeNull()
    })
    it('restores the saved question order and answers', () => {
        const s = fakeStorage()
        saveDraft('u1', ['c', 'a', 'b'], { a: 4, c: 2 }, s)
        expect(loadDraft('u1', IDS, s)).toEqual({ order: ['c', 'a', 'b'], answers: { a: 4, c: 2 } })
    })
    it('keeps drafts separate per participant', () => {
        const s = fakeStorage()
        saveDraft('u1', IDS, { a: 5 }, s)
        expect(loadDraft('u2', IDS, s)).toBeNull()
    })
    it('ignores a draft whose questions no longer match the survey', () => {
        const s = fakeStorage()
        saveDraft('u1', ['a', 'b', 'x'], { a: 1 }, s)
        expect(loadDraft('u1', IDS, s)).toBeNull()
    })
    it('drops out-of-range or unknown answers', () => {
        const s = fakeStorage()
        saveDraft('u1', IDS, { a: 6, b: 0, c: 3, zzz: 2, a2: 'x' }, s)
        expect(loadDraft('u1', IDS, s).answers).toEqual({ c: 3 })
    })
    it('survives corrupt data', () => {
        const s = fakeStorage()
        s.setItem('salamander.survey.v1.u1', '{not json')
        expect(loadDraft('u1', IDS, s)).toBeNull()
    })
    it('clearDraft removes the saved draft', () => {
        const s = fakeStorage()
        saveDraft('u1', IDS, { a: 3 }, s)
        clearDraft('u1', s)
        expect(loadDraft('u1', IDS, s)).toBeNull()
    })
    it('does not throw when storage is blocked', () => {
        const blocked = { getItem() { throw new Error('no') }, setItem() { throw new Error('no') }, removeItem() { throw new Error('no') } }
        expect(() => saveDraft('u1', IDS, { a: 1 }, blocked)).not.toThrow()
        expect(loadDraft('u1', IDS, blocked)).toBeNull()
        expect(() => clearDraft('u1', blocked)).not.toThrow()
    })
})