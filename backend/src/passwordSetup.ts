import type { APIGatewayProxyEventV2, PreSignUpTriggerEvent } from 'aws-lambda'
import { createHmac, randomBytes, randomInt } from 'node:crypto'
import {
  AdminGetUserCommand, AdminSetUserPasswordCommand, AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient, ListUsersCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2'
import { UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { requireIdentity } from './auth'
import { guardWrite } from './guardrails'
import { client, tableName } from './storage'
import { ApiError } from './walls'

const accounts = new CognitoIdentityProviderClient({ maxAttempts: 2 })
const mail = new SESv2Client({ maxAttempts: 2 })
const options = { 'content-type': 'application/json', 'cache-control': 'no-store' }
const reply = (statusCode: number, data: object) => ({ statusCode, headers: options, body: JSON.stringify(data) })

async function byEmail(pool: string, email: string) {
  const escaped = email.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const found = await accounts.send(new ListUsersCommand({
    UserPoolId: pool, Filter: `email = "${escaped}"`, Limit: 2,
  }))
  if (found.PaginationToken) throw new Error('Ambiguous email')
  return found.Users ?? []
}

// This trigger can reject a registration. It never confirms or links an account.
export async function preSignup(event: PreSignUpTriggerEvent) {
  if (event.triggerSource !== 'PreSignUp_SignUp') return event
  const email = event.request.userAttributes.email?.trim()
  const message = 'Unable to sign up. If you use Google, sign in with Google and open Profile to set a password.'
  if (!email) throw new Error(message)
  try {
    for (const address of new Set([email.toLowerCase(), email])) {
      if ((await byEmail(event.userPoolId, address)).length) throw new Error(message)
    }
  } catch { throw new Error(message) }
  return event
}

const expired = () => new ApiError(400, 'Invalid or expired code. Request a new one if needed.')
const unavailable = () => new ApiError(409, 'Password setup is only available for Google-only accounts. For an existing password, use Forgot your password?')

async function setup(event: APIGatewayProxyEventV2) {
  const path = event.rawPath
  const start = path === '/v1/me/password/code'
  if (event.requestContext.http.method !== 'POST' || (!start && path !== '/v1/me/password/confirm')) {
    throw new ApiError(404, 'Not found')
  }
  const identity = requireIdentity(event)
  const { userId } = identity
  const jwt = (event.requestContext as {authorizer?: {jwt?: {claims: Record<string, unknown>}}}).authorizer?.jwt
  const now = Math.floor(Date.now() / 1000)
  const authTime = Number(jwt?.claims.auth_time)
  if (!Number.isInteger(authTime) || authTime > now || now - authTime > 900) {
    throw new ApiError(401, 'Sign in again with Google before setting a password.')
  }
  const username = jwt?.claims.username
  if (typeof username !== 'string' || !/^google_/i.test(username)) throw unavailable()
  await guardWrite(identity, 'POST', path)
  const pool = process.env.COGNITO_USER_POOL_ID!
  const target = { UserPoolId: pool, Username: username }
  const user = await accounts.send(new AdminGetUserCommand(target))
  const attr = (name: string) => user.UserAttributes?.find(a => a.Name === name)?.Value
  const email = attr('email')
  if (!email || user.Username !== username || !user.Enabled || user.UserStatus !== 'EXTERNAL_PROVIDER' || attr('sub') !== userId ||
      !JSON.parse(attr('identities') ?? '[]').some((i: {providerName:string}) => i.providerName === 'Google')) throw unavailable()
  const matches = await byEmail(pool, email)
  if (matches.length !== 1 || matches[0].Username !== user.Username) throw unavailable()
  const row = { TableName: tableName, Key: { pk: 'PASSWORD#' + userId, sk: 'SETUP' } }
  // The random challenge stays in browser memory. The table stores only the verifier.
  const verifier = (challenge: string, code: string) => createHmac('sha256', challenge)
    .update(JSON.stringify([userId, username, email, authTime, code])).digest('hex')
  if (start) {
    const challenge = randomBytes(32).toString('hex')
    const code = String(randomInt(10000000, 100000000))
    await client.send(new UpdateCommand({
      ...row,
      ConditionExpression: 'attribute_not_exists(sentAt) OR sentAt <= :cutoff',
      UpdateExpression: 'SET sentAt=:now, expiresAt=:end, attempts=:zero, verifier=:hash',
      ExpressionAttributeValues: { ':cutoff': now - 60, ':now': now, ':end': now + 600, ':zero': 0, ':hash': verifier(challenge, code) },
    }))
    await mail.send(new SendEmailCommand({
      FromEmailAddress: process.env.SETUP_SENDER,
      Destination: { ToAddresses: [email] },
      Content: { Simple: { Subject: { Data: 'Hyped password setup' }, Body: { Text: {
        Data: `Your Hyped password setup code is ${code}. It expires in 10 minutes. Never share this code. If you did not request it, ignore this message.`,
      } } } },
    }))
    return { challenge }
  }
  let input
  try { input = JSON.parse(event.body ?? '') } catch { throw expired() }
  const { challenge, code, password } = input ?? {}
  if (typeof challenge !== 'string' || !/^[a-f0-9]{64}$/.test(challenge) ||
      typeof code !== 'string' || !/^\d{8}$/.test(code)) throw expired()
  if (typeof password !== 'string' || password.length < 12 || password.length > 256 ||
      !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) ||
      !/[^a-zA-Z0-9\s]/.test(password) || /\s/.test(password)) {
    throw new ApiError(400, 'Use 12–256 characters with uppercase, lowercase, a number, a symbol and no spaces.')
  }
  // Reserve an attempt, then consume the matching verifier exactly once before changing Cognito.
  const attempt = await client.send(new UpdateCommand({
    ...row, ConditionExpression: 'expiresAt > :now AND attempts < :max AND attribute_exists(verifier)',
    UpdateExpression: 'ADD attempts :one', ReturnValues: 'UPDATED_NEW',
    ExpressionAttributeValues: { ':now': now, ':max': 5, ':one': 1 },
  }))
  await client.send(new UpdateCommand({
    ...row, ConditionExpression: 'expiresAt > :now AND verifier=:hash AND attempts >= :attempt',
    UpdateExpression: 'REMOVE verifier',
    ExpressionAttributeValues: { ':now': Math.floor(Date.now()/1000), ':hash': verifier(challenge, code), ':attempt': attempt.Attributes?.attempts },
  }))
  if (attr('email_verified') !== 'true') {
    await accounts.send(new AdminUpdateUserAttributesCommand({
      ...target, UserAttributes: [{ Name: 'email_verified', Value: 'true' }],
    }))
  }
  await accounts.send(new AdminSetUserPasswordCommand({ ...target, Password: password, Permanent: true }))
  return { success: true }
}

export async function passwordHandler(event: APIGatewayProxyEventV2) {
  try { return reply(200, await setup(event)) }
  catch (error) {
    if (error instanceof ApiError) return reply(error.statusCode, {error: error.message})
    // SDK exceptions and request bodies can contain credentials. Never log or echo them.
    const name = (error as Error)?.name
    if (name === 'ConditionalCheckFailedException') {
      return event.rawPath.endsWith('/code') ? reply(429, {error:'Wait a minute before requesting another code.'}) : reply(400, {error:expired().message})
    }
    if (name === 'InvalidPasswordException') return reply(400, {error:'Choose another password and request a new code.'})
    return reply(503, {error:'Could not complete password setup. Please request a fresh code later.'})
  }
}
