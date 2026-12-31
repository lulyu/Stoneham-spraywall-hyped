import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2'
import { TransactWriteCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb'
import { client, tableName } from './storage'
import { ApiError } from './walls'

// A timeout can follow a successful delivery. Never retry a send on the same reservation.
const mail = new SESv2Client({ maxAttempts: 1 })
const dailyLimit = 200
type Write = NonNullable<TransactWriteCommandInput['TransactItems']>[number]

export async function sendSiteEmail(to: string, subject: string, body: string, challenge?: Write) {
  const day = Math.floor(Date.now() / 86_400_000)
  const quota = {
    TableName: tableName, Key: { pk: 'QUOTA#SES', sk: 'DAY#' + day },
    ConditionExpression: 'attribute_not_exists(#count) OR #count < :limit',
    UpdateExpression: 'SET expiresAt = :ttl ADD #count :one',
    ExpressionAttributeNames: { '#count': 'count' },
    ExpressionAttributeValues: { ':ttl': (day + 2) * 86400, ':one': 1, ':limit': dailyLimit },
  }
  // A rejected resend must leave both the old verifier and the global budget intact.
  try {
    await client.send(new TransactWriteCommand({
      TransactItems: [{ Update: quota }, ...(challenge ? [challenge] : [])],
    }))
  } catch (error) {
    const e = error as { name?: string; CancellationReasons?: { Code?: string }[] }
    if (e.name === 'TransactionCanceledException') {
      if (e.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed') {
        throw new ApiError(429, 'Daily email limit reached. Try again after midnight UTC.')
      }
      if (e.CancellationReasons?.[1]?.Code === 'ConditionalCheckFailed') {
        throw new ApiError(429, 'Wait a minute before requesting another code.')
      }
    }
    throw error
  }
  await mail.send(new SendEmailCommand({
    FromEmailAddress: process.env.SETUP_SENDER,
    Destination: { ToAddresses: [to] },
    Content: { Simple: { Subject: { Data: subject }, Body: { Text: { Data: body } } } },
  }))
}
