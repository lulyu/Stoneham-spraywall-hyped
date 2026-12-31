import { createHash } from 'node:crypto'
import type { PreSignUpTriggerEvent } from 'aws-lambda'
import { CognitoIdentityProviderClient, paginateListUsers } from '@aws-sdk/client-cognito-identity-provider'
import { PutCommand } from '@aws-sdk/lib-dynamodb'
import { client, tableName } from './storage'

const accounts = new CognitoIdentityProviderClient({ maxAttempts: 2 })
const duplicate = 'This email is already registered. Sign in using your original method (Google or email and password).'
const unavailable = 'Unable to check registration. Please try again later.'
const normalize = (address: string) => address.trim().normalize('NFC').toLowerCase()

async function inDirectory(pool: string, email: string) {
  // Cognito's email filter can miss mixed-case records in the existing pool.
  for await (const page of paginateListUsers({ client: accounts, pageSize: 60 }, { UserPoolId: pool })) {
    for (const user of page.Users ?? []) {
      const address = user.Attributes?.find(a => a.Name === 'email')?.Value
      if (address && normalize(address) === email) return true
    }
  }
  return false
}

export async function preSignup(event: PreSignUpTriggerEvent) {
  if (!['PreSignUp_SignUp', 'PreSignUp_ExternalProvider'].includes(event.triggerSource)) return event
  const email = normalize(event.request.userAttributes.email ?? '')
  if (!email) throw new Error('An email address is required to register.')
  const exists = await inDirectory(event.userPoolId, email).catch(() => { throw new Error(unavailable) })
  if (exists) throw new Error(duplicate)

  // Serialize simultaneous first registrations while the directory catches up.
  // A failed signup must not reserve the address permanently.
  const now = Math.floor(Date.now() / 1000)
  const digest = createHash('sha256').update(email).digest('hex')
  try {
    await client.send(new PutCommand({
      TableName: tableName,
      Item: { pk: 'SIGNUP#' + digest, sk: 'RESERVATION', expiresAt: now + 120 },
      ConditionExpression: 'attribute_not_exists(pk) OR expiresAt <= :now',
      ExpressionAttributeValues: { ':now': now },
    }))
  } catch (error) {
    if ((error as Error)?.name === 'ConditionalCheckFailedException') {
      throw new Error('Registration in progress. Try your original sign-in method or wait two minutes.')
    }
    throw new Error(unavailable)
  }
  return event
}
