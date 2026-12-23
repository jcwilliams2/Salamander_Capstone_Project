const KEY = (userId) => `salamander.survey.v1.${userId}`

function defaultStorage() {
    try { return globalThis.localStorage ?? null } catch { return null }
}

export function loadDraft(userId, validIds, storage = defaultStorage()) {
    try {
        const raw = storage?.getItem(KEY(userId))
        if (!raw) return null
        const draft = JSON.parse(raw)
        const order = Array.isArray(draft?.order) ? draft.order : null
        if (!order || order.length !== validIds.length || !validIds.every((id) => order.includes(id))) return null
        const answers = {}
        for (const [id, value] of Object.entries(draft.answers ?? {})) {
            if (validIds.includes(id) && Number.isInteger(value) && value >= 1 && value <= 5) answers[id] = value
        }
        return { order, answers }
    } catch {
        return null
    }
}

export function saveDraft(userId, order, answers, storage = defaultStorage()) {
    try { storage?.setItem(KEY(userId), JSON.stringify({ order, answers })) } catch { /* storage full or blocked */ }
}

export function clearDraft(userId, storage = defaultStorage()) {
    try { storage?.removeItem(KEY(userId)) } catch { /* ignore */ }
}