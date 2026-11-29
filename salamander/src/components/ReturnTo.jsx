import { Navigate, useLocation } from 'react-router-dom'
import { nextFromSearch } from '../lib/returnTo'

function ReturnTo() {
    const { search } = useLocation()
    return <Navigate to={nextFromSearch(search) || '/'} replace />
}

export default ReturnTo