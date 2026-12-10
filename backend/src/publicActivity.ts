import { createHash } from 'node:crypto'
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { client, tableName } from './storage'
import { ApiError } from './walls'

const read = async (pk: string, sk: string) => (await client.send(new GetCommand({ TableName: tableName, Key: { pk, sk }, ConsistentRead: true }))).Item

export async function publicActivity(userId: string, section: string, anchor: string, after?: string) {
  if (!['sends', 'routes'].includes(section)) throw new ApiError(400, 'Choose sends or routes')
  const scope = createHash('sha256').update(JSON.stringify([userId, section, anchor])).digest('hex')
  const partition = 'USER#' + userId + (section === 'sends' ? '#SENDS' : '#ROUTES')
  let start
  if (after) try {
    if (after.length > 4096) throw Error()
    const value = JSON.parse(Buffer.from(after, 'base64url').toString('utf8'))
    if (!value || Object.keys(value).length !== 3 || value.scope !== scope || typeof value.id !== 'string' || !value.id || value.id.length > 128 || typeof value.sort !== 'string' || value.sort.length > 512) throw Error()
    start = { pk: section === 'sends' ? 'USER#' + userId : 'PROBLEM#' + value.id, sk: section === 'sends' ? 'SEND#' + value.id : 'OWNER', gsi1pk: partition, gsi1sk: value.sort }
  } catch { throw new ApiError(400, 'Invalid public activity cursor') }
  const page = await client.send(new QueryCommand({ TableName: tableName, IndexName: 'gsi1', KeyConditionExpression: 'gsi1pk = :pk', ExpressionAttributeValues: { ':pk': partition }, Limit: 20, ScanIndexForward: false, ExclusiveStartKey: start }))
  const rows = await Promise.all((page.Items ?? []).map(async pointer => {
    const id = pointer.problemId
    if (typeof id !== 'string' || !id || id.length > 128) return undefined
    if (section === 'sends') {
      if (pointer.pk !== 'USER#' + userId || pointer.sk !== 'SEND#' + id) return undefined
      const canonical = await read('USER#' + userId, 'SEND#' + id)
      if (!canonical || canonical.entityType !== 'send' || canonical.userId !== userId || canonical.problemId !== id || canonical.deleted) return undefined
    } else if (pointer.pk !== 'PROBLEM#' + id || pointer.sk !== 'OWNER') return undefined
    const route = await read('PROBLEM#' + id, 'META')
    if (!route || route.entityType !== 'problem' || route.hidden || route.deleted || route.id !== id || section === 'routes' && route.ownerId !== userId) return undefined
    return { id, name: route.name, grade: route.grade, ...(section === 'routes' ? { familyId: route.upgradeRootId || id, version: route.upgradeNumber || 1 } : {}) }
  }))
  const last = page.LastEvaluatedKey
  const id = last && (section === 'sends' ? String(last.sk).slice(5) : String(last.pk).slice(8))
  return { items: rows.filter(row => row !== undefined), ...(last ? { nextCursor: Buffer.from(JSON.stringify({ scope, id, sort: last.gsi1sk })).toString('base64url') } : {}) }
}
