import { useMemo } from 'react'
import { ratingsFromProblems } from './exploreRoutes'
import type { Problem } from './types'

export function useRouteRatings(items: Problem[]) {
  const ratings = useMemo(() => ratingsFromProblems(items), [items])
  return { ratings }
}
