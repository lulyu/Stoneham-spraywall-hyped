import { CognitoIdentityProviderClient, paginateListUsers } from '@aws-sdk/client-cognito-identity-provider'
import { paginateScan, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { client, tableName } from './storage'
import { ApiError } from './walls'

const accounts = new CognitoIdentityProviderClient({})
const SEEN_INTERVAL = 15 * 60 * 1000

// Only a verified /me request can write this server-generated timestamp.
export async function recordSeen(userId: string, now = Date.now()) {
  try {
    await client.send(new UpdateCommand({
      TableName: tableName, Key: { pk: 'USER#' + userId, sk: 'SEEN' },
      UpdateExpression: 'SET lastSeenAt = :now, entityType = :type',
      ConditionExpression: 'attribute_not_exists(lastSeenAt) OR lastSeenAt < :cutoff',
      ExpressionAttributeValues: { ':now': new Date(now).toISOString(), ':cutoff': new Date(now - SEEN_INTERVAL).toISOString(), ':type': 'user-presence' },
    }))
  } catch (error) {
    if ((error as { name?: string }).name !== 'ConditionalCheckFailedException') {
      // Presence is best effort and must never prevent sign-in or browsing.
      console.error('Could not record account presence', (error as { name?: string }).name)
    }
  }
}

type Counts = { routes: number; comments: number; ratings: number; sends: number }
type User = Counts & { userId: string; displayName: string; registeredAt?: string; enabled: boolean; lastSeenAt?: string; lastActivityAt?: string }
type Overview = { items: User[]; registeredCount: number; accountsComplete: boolean; activityComplete: boolean; generatedAt: string }
let cached: { expiresAt: number; value: Overview } | undefined

export async function userOverview(): Promise<Overview> {
  if (!process.env.COGNITO_USER_POOL_ID) throw new ApiError(503, 'Account directory is unavailable')
  if (cached && cached.expiresAt > Date.now()) return cached.value
  const users = new Map<string, User>()
  let accountPages = 0, accountsComplete = false
  for await (const page of paginateListUsers({ client: accounts, pageSize: 60 }, { UserPoolId: process.env.COGNITO_USER_POOL_ID })) {
    for (const account of page.Users ?? []) {
      const attribute = (name: string) => account.Attributes?.find(a => a.Name === name)?.Value
      const userId = attribute('sub')
      if (!userId) continue
      users.set(userId, { userId, displayName: attribute('name') || attribute('preferred_username') || 'Climber', registeredAt: account.UserCreateDate?.toISOString(), enabled: Boolean(account.Enabled), routes: 0, comments: 0, ratings: 0, sends: 0 })
    }
    accountsComplete = !page.PaginationToken
    if (++accountPages >= 10) break
  }
  let activityPages = 0, activityComplete = false
  // Bounded, administrator-only snapshot for this small community. Never called
  // by public route reads. Project no comment text, bios, emails or tokens.
  for await (const page of paginateScan({ client, pageSize: 200 }, {
    TableName: tableName, ConsistentRead: true,
    ProjectionExpression: 'pk, sk, entityType, ownerId, userId, displayName, createdAt, updatedAt, sentAt, lastSeenAt, deleted',
  })) {
    for (const row of page.Items ?? []) {
      const id = row.ownerId ?? row.userId ?? (row.sk?.startsWith('RATING#') ? row.sk.slice(7) : row.pk?.startsWith('USER#') ? row.pk.slice(5) : undefined)
      const user = users.get(id)
      if (!user) continue
      if (row.sk === 'PROFILE' && row.displayName) user.displayName = row.displayName
      if (row.sk === 'SEEN') user.lastSeenAt = row.lastSeenAt
      const field: keyof Counts | undefined = row.sk === 'META' && row.entityType === 'problem' ? 'routes' : row.entityType === 'comment' && !row.deleted ? 'comments' : row.entityType === 'rating' ? 'ratings' : row.entityType === 'send' ? 'sends' : undefined
      if (field) {
        user[field]++
        const time = row.updatedAt ?? row.sentAt ?? row.createdAt
        if (typeof time === 'string' && (!user.lastActivityAt || time > user.lastActivityAt)) user.lastActivityAt = time
      }
    }
    activityComplete = !page.LastEvaluatedKey
    if (++activityPages >= 10) break
  }
  const value: Overview = { items: [...users.values()].sort((a, b) => (b.registeredAt ?? '').localeCompare(a.registeredAt ?? '')), registeredCount: users.size, accountsComplete, activityComplete, generatedAt: new Date().toISOString() }
  cached = { expiresAt: Date.now() + 60_000, value }
  return value
}
