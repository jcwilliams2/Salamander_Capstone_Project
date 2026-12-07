import { useEffect, useState } from 'react'
import { API } from './api'
import { fetchAdminMe } from './adminAccess'

export function useAdminMe(session) {
    const userId = session?.user?.id || null
    const token = session?.access_token || null
    const [result, setResult] = useState({ userId: null, state: 'loading', me: null })

    useEffect(() => {
        if (!userId || !token) return
        let cancelled = false
        fetchAdminMe(API, token).then((r) => {
            if (!cancelled) setResult({ userId, state: r.state, me: r.me })
        })
        return () => {
            cancelled = true
        }
    }, [userId, token])

    if (!userId || !token) return { state: 'signin', me: null }
    if (result.userId !== userId) return { state: 'loading', me: null }
    return { state: result.state, me: result.me }
}