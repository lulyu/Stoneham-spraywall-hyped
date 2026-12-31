const {test} = require('node:test')
const assert = require('node:assert/strict')
const db = require('@aws-sdk/lib-dynamodb')
const ses = require('@aws-sdk/client-sesv2')
process.env.DYNAMODB_TABLE = 'test'
process.env.SITE_EMAIL_SENDER = 'test@example.org'
test('direct SES delivery retains the shared UTC cap, including ambiguous failures', async t => {
  let sends = 0, offline = true
  const totals = new Map()
  t.mock.method(Date, 'now', () => Date.UTC(2026,0,1,23,59,59))
  db.DynamoDBDocumentClient.from = () => ({send: async cmd => {
    if (offline) throw Error('offline')
    const [{Update:q}] = cmd.input.TransactItems
    const n = totals.get(q.Key.sk) || 0
    assert.equal(q.Key.pk,'QUOTA#SES')
    assert.equal(q.ConditionExpression,'attribute_not_exists(#count) OR #count < :limit')
    if (n >= q.ExpressionAttributeValues[':limit']) throw Object.assign(Error(), {
      name:'TransactionCanceledException', CancellationReasons:[{Code:'ConditionalCheckFailed'}],
    })
    totals.set(q.Key.sk, n + q.ExpressionAttributeValues[':one'])
  }})
  ses.SESv2Client.prototype.send = async cmd => {
    assert.equal(cmd.input.Destination.ToAddresses.length, 1)
    if (++sends === 1) throw Error('timeout')
  }
  const {sendSiteEmail} = require('../dist/test-email.cjs')
  const send = () => sendSiteEmail('user@example.org','test','test')
  await assert.rejects(send(), /offline/)
  assert.equal(sends,0)
  offline = false
  await assert.rejects(send(), /timeout/)
  const results = await Promise.allSettled(Array.from({length:200},send))
  assert.equal(sends,200)
  assert.match(results.find(r => r.status==='rejected').reason.message,/midnight UTC/)
  Date.now.mock.mockImplementation(() => Date.UTC(2026,0,2))
  await send()
  assert.equal(sends,201)
})
