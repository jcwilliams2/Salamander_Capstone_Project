function StagingBanner() {
    if (!import.meta.env.VITE_APP_ENV !== 'staging') return null
    return (
        <div role="status" className="staging-banner">
            Staging site. It shares production data, so don't sign up, vote, or edit anything here.
        </div>
    )
}

export default StagingBanner