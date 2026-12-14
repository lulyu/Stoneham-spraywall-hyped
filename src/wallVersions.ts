import { polygonCandidates } from './data/polygons'
import reviewedHolds from './data/walls/2026-11-v7/holds.json'
import previous from './data/walls/2026-11-v7/manifest.json'
import v8Holds from './data/walls/2026-11-v8/holds.json'
import v8 from './data/walls/2026-11-v8/manifest.json'
import v9Holds from './data/walls/2026-11-v9/holds.json'
import v9 from './data/walls/2026-11-v9/manifest.json'
import v10Holds from './data/walls/2026-11-v10/holds.json'
import currentHolds from './data/walls/2026-12-v11/holds.json'
import v10 from './data/walls/2026-11-v10/manifest.json'
import current from './data/walls/2026-12-v11/manifest.json'
import type { PolygonHoldCandidate } from './types'

export const LEGACY_WALL_VERSION = '2026-10-v4'
export const DEFAULT_WALL_VERSION = '2026-12-v11'
export type WallVersion = {id:string;label:string;image:string;holds:PolygonHoldCandidate[];candidate:boolean;updatedAt?:string}
// History dates are first publication dates in America/New_York, verified from release records.
export const wallVersions:WallVersion[] = [
  {id:LEGACY_WALL_VERSION,label:'v4 · Nov 1, 2026',image:'wall/stoneham-spraywall-canonical.jpg',holds:polygonCandidates,candidate:false},
  {id:previous.wallVersionId,label:'v7 · Nov 7, 2026',image:previous.image,holds:reviewedHolds as PolygonHoldCandidate[],candidate:false},
  {id:v8.wallVersionId,label:'v8 · Nov 14, 2026',image:v8.image,holds:v8Holds as PolygonHoldCandidate[],candidate:false},
  {id:v9.wallVersionId,label:'v9 · Nov 22, 2026',image:v9.image,holds:v9Holds as PolygonHoldCandidate[],candidate:false},
  {id:v10.wallVersionId,label:'v10 · Nov 27, 2026',image:v10.image,holds:v10Holds as PolygonHoldCandidate[],candidate:false},
  {id:current.wallVersionId,label:'Current wall · v11',updatedAt:current.updatedAt,image:current.image,holds:currentHolds as PolygonHoldCandidate[],candidate:false},
]
export function findWallVersion(id:string) { return wallVersions.find(wall=>wall.id===id) }
export function wallVersionUrl(href:string,id:string,routeId?:string) {
  if(!findWallVersion(id))throw new Error('This route belongs to an unavailable wall version.')
  const url=new URL(href)
  if(id===DEFAULT_WALL_VERSION)url.searchParams.delete('wallVersion')
  else url.searchParams.set('wallVersion',id)
  if(routeId)url.searchParams.set('route',routeId)
  else url.searchParams.delete('route')
  url.hash=''
  return url
}
