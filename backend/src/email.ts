import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2'
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb'
import { client, tableName } from './storage'
import { ApiError } from './walls'

// A timeout can follow a successful delivery. Never retry a send on the same reservation.
const mail = new SESv2Client({ maxAttempts: 1 })
const dailyLimit = 200

export async function sendSiteEmail(to: string, subject: string, body: string) {
  const day = Math.floor(Date.now() / 86_400_000)
  const quota = {
    TableName: tableName, Key: { pk: 'QUOTA#SES', sk: 'DAY#' + day },
    ConditionExpression: 'attribute_not_exists(#count) OR #count < :limit',
    UpdateExpression: 'SET expiresAt = :ttl ADD #count :one',
    ExpressionAttributeNames: { '#count': 'count' },
    ExpressionAttributeValues: { ':ttl': (day + 2) * 86400, ':one': 1, ':limit': dailyLimit },
  }
  try {
    await client.send(new TransactWriteCommand({
      TransactItems: [{ Update: quota }],
    }))
  } catch (error) {
    const e = error as { name?: string; CancellationReasons?: { Code?: string }[] }
    if (e.name === 'TransactionCanceledException') {
      if (e.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed') {
        throw new ApiError(429, 'Daily email limit reached. Try again after midnight UTC.')
      }
    }
    throw error
  }
  await mail.send(new SendEmailCommand({
    FromEmailAddress: process.env.SITE_EMAIL_SENDER,
    Destination: { ToAddresses: [to] },
    Content: { Simple: { Subject: { Data: subject }, Body: { Text: { Data: body } } } },
  }))
}
