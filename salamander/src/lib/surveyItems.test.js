import { describe, it, expect } from 'vitest'
import { ALL_ITEMS, EVALUATION_ITEMS, ITEM_IDS, PROFILE_ITEMS, SCALES, scaleFor } from './surveyItems'

describe('surveyItems', () => {
    it('has 14 evaluation items and 5 profile items with unique ids', () => {
        expect(EVALUATION_ITEMS).toHaveLength(14)
        expect(PROFILE_ITEMS).toHaveLength(5)
        expect(new Set(ITEM_IDS).size).toBe(19)
    })
    it('matches the ids the backend accepts', () => {
        expect(EVALUATION_ITEMS.map((i) => i.id)).toEqual(['r1', 'r2', 'r3', 'n1', 'n2', 'n3', 'd1', 'd2', 'd3', 'd4', 's1', 's2', 's3', 'attn'])
        expect(PROFILE_ITEMS.map((i) => i.id)).toEqual(['t1', 't2', 't3', 't4', 't5'])
    })
    it('keeps the attention check among the evaluation items', () => {
        expect(EVALUATION_ITEMS.some((i) => i.id === 'attn')).toBe(true)
        expect(PROFILE_ITEMS.some((i) => i.id === 'attn')).toBe(false)
    })
    it('gives every item a five-point scale with distinct labels', () => {
        for (const item of ALL_ITEMS) {
            const labels = scaleFor(item)
            expect(labels).toHaveLength(5)
            expect(new Set(labels).size).toBe(5)
        }
        expect(Object.keys(SCALES)).toEqual(['agree', 'frequency', 'volume'])
    })
    it('uses the agree scale unless an item names another', () => {
        expect(scaleFor(EVALUATION_ITEMS[0])).toBe(SCALES.agree)
        expect(scaleFor(PROFILE_ITEMS[0])).toBe(SCALES.frequency)
        expect(scaleFor(PROFILE_ITEMS[1])).toBe(SCALES.volume)
    })
    it('the "Agree" option is the fourth label, which is what the attention check expects', () => {
        expect(SCALES.agree[3]).toBe('Agree')
    })
})