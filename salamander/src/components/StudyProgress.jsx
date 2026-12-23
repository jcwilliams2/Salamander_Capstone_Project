import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { API } from '../lib/api'

function StudyProgress({ userId }) {
    const [progress, setProgress] = useState(null)

    useEffect(() => {
        const controller = new AbortController()
        let cancelled = false

        function load() {
            fetch(`${API}/study/progress/${userId}`, { signal: controller.signal })
                .then((res) => (res.ok ? res.json() : null))
                .then((data) => {
                    if (!cancelled && data && typeof data.rated === 'number') setProgress(data)
                })
                .catch(() => {})
        }

        load()
        const timer = setInterval(() => { if (!document.hidden) load() }, 5000)
        return () => {
            cancelled = true
            controller.abort()
            clearInterval(timer)
        }
    }, [userId])

    if (!progress || progress.survey_done) return null
    const left = Math.max(0, progress.required - progress.rated)

    return (
        <div className="study-progress" role="status" aria-live="polite">
            {left > 0
                ? `${Math.min(progress.rated, progress.required)} of ${progress.required} books rated. ${left} to go.`
                : <>You've rated enough books. <Link to="/survey">Finish & take survey</Link></>}
        </div>
    )
}

export default StudyProgress