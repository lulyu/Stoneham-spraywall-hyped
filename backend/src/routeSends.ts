import { createHash } from 'node:crypto'
import { GetCommand, ScanCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { client, tableName } from './storage'
import { commit, isConflict } from './summaries'
import { getProfile } from './db'
import { ApiError } from './walls'
import type { Problem } from './model'

type Row = Record<string, any>
const sendKey = (userId: string, problemId: string) => ({ pk: 'USER#' + userId, sk: 'SEND#' + problemId })
const read = async (Key: { pk: string; sk: string }) => (await client.send(new GetCommand({ TableName: tableName, Key, ConsistentRead: true }))).Item
const senderId = (userId: string) => createHash('sha256').update(userId).digest('hex')
const valid = (row: Row) => row.entityType === 'send' && typeof row.userId === 'string' && row.userId.length > 0 && row.userId.length <= 128 && typeof row.problemId === 'string' && row.problemId.length > 0 && row.problemId.length <= 128 && typeof row.sentAt === 'string' && row.pk === 'USER#' + row.userId && row.sk === 'SEND#' + row.problemId
const pointer = (row: Row) => ({ pk: 'PROBLEM#' + row.problemId, sk: 'SEND#' + senderId(row.userId), entityType: 'route-send', userId: row.userId, problemId: row.problemId, sentAt: row.sentAt, gsi1pk: 'PROBLEM#' + row.problemId + '#SENDS', gsi1sk: row.sentAt + '#' + senderId(row.userId) })
const write = (Item: Row) => ({ Put: { TableName: tableName, Item, ConditionExpression: 'attribute_not_exists(pk)' } })
async function samePointer(row: Row) {
  const expected = pointer(row), current = await read({ pk: expected.pk, sk: expected.sk })
  if (!current) return false
  if (Object.keys(expected).some(key => current[key] !== expected[key as keyof typeof expected])) throw new ApiError(409, 'Send directory conflict; stop backfill and inspect this record.')
  return true
}
async function ensurePointer(row: Row) {
  if (await samePointer(row)) return
  try { await commit([write(pointer(row))]) }
  catch (error) { if (!isConflict(error) || !await samePointer(row)) throw error }
}
async function sender(row: Row) {
  const profile = await read({ pk: 'USER#' + row.userId, sk: 'PROFILE' })
  return { id: senderId(row.userId), name: profile?.displayName || row.displayName || 'Climber' }
}
const sendView = (row: Row) => ({ problemId: row.problemId, name: row.name, grade: row.grade, setter: row.setter, sentAt: row.sentAt })

export async function logSend(userId: string, problem: Problem) {
  let row = await read(sendKey(userId, problem.id))
  if (!row) {
    const profile = await getProfile(userId), sentAt = new Date().toISOString()
    const next = { ...sendKey(userId, problem.id), entityType: 'send', userId, problemId: problem.id, name: problem.name, grade: problem.grade, setter: problem.setter, sentAt, displayName: profile.displayName || 'Climber', gsi1pk: 'USER#' + userId + '#SENDS', gsi1sk: sentAt + '#' + problem.id }
    try { await commit([write(next), write(pointer(next))]); row = next }
    catch (error) {
      if (!isConflict(error)) throw error
      row = await read(sendKey(userId, problem.id))
      if (!row) throw new ApiError(409, 'Send changed; please retry.')
    }
  }
  if (!valid(row)) throw new ApiError(409, 'Invalid saved send record')
  await ensurePointer(row)
  return { ...sendView(row), sender: await sender(row) }
}

export async function listRouteSends(problemId: string, after?: string) {
  const partition = 'PROBLEM#' + problemId + '#SENDS', pk = 'PROBLEM#' + problemId
  let start
  if (after) try {
    if (after.length > 4096) throw Error()
    const key = JSON.parse(Buffer.from(after, 'base64url').toString('utf8'))
    if (Object.keys(key).length !== 4 || !['pk', 'sk', 'gsi1pk', 'gsi1sk'].every(k => typeof key[k] === 'string') || key.pk !== pk || !key.sk.startsWith('SEND#') || key.gsi1pk !== partition) throw Error()
    start = key
  } catch { throw new ApiError(400, 'Invalid route send cursor') }
  const page = await client.send(new QueryCommand({ TableName: tableName, IndexName: 'gsi1', KeyConditionExpression: 'gsi1pk = :pk', ExpressionAttributeValues: { ':pk': partition }, Limit: 20, ScanIndexForward: false, ExclusiveStartKey: start }))
  const hydrated = await Promise.all((page.Items ?? []).map(async row => {
    if (row.entityType !== 'route-send' || row.pk !== pk || row.problemId !== problemId || typeof row.userId !== 'string' || row.sk !== 'SEND#' + senderId(row.userId)) return undefined
    const canonical = await read(sendKey(row.userId, problemId))
    if (!canonical || !valid(canonical) || canonical.sentAt !== row.sentAt) return undefined
    return sender(canonical)
  }))
  return { items: hydrated.filter(item => item !== undefined), ...(page.LastEvaluatedKey ? { nextCursor: Buffer.from(JSON.stringify(page.LastEvaluatedKey)).toString('base64url') } : {}) }
}

export async function backfillRouteSends(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApiError(400, 'Invalid send backfill options')
  const body = input as Record<string, unknown>
  if (Object.keys(body).some(k => !['kind', 'dryRun', 'cursor'].includes(k)) || body.kind !== 'route-sends' || body.dryRun !== undefined && typeof body.dryRun !== 'boolean') throw new ApiError(400, 'Invalid send backfill options')
  let start
  if (body.cursor !== undefined) try {
    if (typeof body.cursor !== 'string' || body.cursor.length > 4096) throw Error()
    const key = JSON.parse(Buffer.from(body.cursor, 'base64url').toString('utf8'))
    if (key.kind !== 'route-sends' || !key.key || Object.keys(key.key).length !== 2 || !['pk', 'sk'].every(k => typeof key.key[k] === 'string')) throw Error()
    start = key.key
  } catch { throw new ApiError(400, 'Invalid send backfill cursor') }
  const dryRun = body.dryRun !== false
  const page = await client.send(new ScanCommand({ TableName: tableName, Limit: 50, ConsistentRead: true, ExclusiveStartKey: start, FilterExpression: 'entityType = :type', ExpressionAttributeValues: { ':type': 'send' } }))
  let processed = 0, changed = 0
  for (const scanned of page.Items ?? []) {
    const row = await read({ pk: scanned.pk, sk: scanned.sk })
    if (!row || !valid(row)) throw new ApiError(409, 'Invalid send record; stop backfill and inspect.')
    processed++
    if (await samePointer(row)) continue
    changed++
    if (!dryRun) await ensurePointer(row)
  }
  return { dryRun, scanned: page.ScannedCount ?? 0, processed, changed, ...(page.LastEvaluatedKey ? { nextCursor: Buffer.from(JSON.stringify({ kind: 'route-sends', key: page.LastEvaluatedKey })).toString('base64url') } : {}) }
}
