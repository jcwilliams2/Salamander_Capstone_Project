import { useEffect } from 'react'
import { API } from '../lib/api'
import { applyTheme, cacheTheme, getCachedTheme } from '../theme/themes'

export default function SavedTheme({ userId }) {
    useEffect(() => {
        const controller = new AbortController()
        const before = getCachedTheme()
        fetch(`${API}/user-settings/${userId}`, { signal: controller.signal })
            .then((res) => {
                if (!res.ok) throw new Error(`Unexpected response (${res.status})`)
                return res.json()
            })
            .then((data) => {
                if (getCachedTheme() !== before) return
                cacheTheme(applyTheme(data.theme))
            })
            .catch((err) => {
                if (err.name === 'AbortError') return
                console.error('Failed to load saved theme', err)
            })
        return () => controller.abort()
    }, [userId])

    return null
}