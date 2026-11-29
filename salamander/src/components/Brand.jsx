import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import LogoMark from './LogoMark'

let hasTyped = false

export function Wordmark({ animate = false }) {
    const [typing] = useState(() => animate && !hasTyped)

    useEffect(() => {
        if (animate) hasTyped = true
    }, [animate])

    return (
        <span className="wordmark">
            <span className="sr-only">Salamander</span>
            <span className={typing ? 'wordmark-type typing' : 'wordmark-type'} aria-hidden="true">
                Salamander
            </span>
            <span
                className={animate ? (typing ? 'wordmark-cursor blink after-type' : 'wordmark-cursor blink') : 'wordmark-cursor'}
                aria-hidden="true"
            >
                _
            </span>
        </span>
    )
}

function Brand({ to = '/' }) {
    return (
        <Link to={to} className="brand">
            <LogoMark size={28} />
            <Wordmark />
        </Link>
    )
}

export function LandingBrand() {
    return (
        <div className="landing-brand">
            <LogoMark size={132} variant="seal" />
            <Wordmark animate />
            <p className="landing-tagline">find your next book</p>
        </div>
    )
}

export default Brand