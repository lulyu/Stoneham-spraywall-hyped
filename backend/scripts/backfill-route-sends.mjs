import {LambdaClient,InvokeCommand} from '@aws-sdk/client-lambda'
import {parseArgs} from 'node:util'
const {values}=parseArgs({options:{function:{type:'string'},region:{type:'string',default:'us-east-1'},apply:{type:'boolean',default:false}}})
if(!values.function)throw new Error('Usage: node backend/scripts/backfill-route-sends.mjs --function API_FUNCTION [--apply] [--region REGION]. Default: dry run.')
const client=new LambdaClient({region:values.region}),path='/v1/admin/community/backfill'
const totals={pages:0,scanned:0,processed:0,changed:0},seen=new Set();let cursor
// This trusted admin context is usable only through IAM-authorized Lambda invoke.
// HTTP callers must supply API Gateway's independently verified administrator JWT.
do {
 const event={rawPath:path,body:JSON.stringify({kind:'route-sends',dryRun:!values.apply,...(cursor?{cursor}:{})}),requestContext:{requestId:'route-send-backfill',http:{method:'POST',path},authorizer:{jwt:{claims:{sub:'route-send-backfill','cognito:groups':'["admins"]'}}}}}
 const reply=await client.send(new InvokeCommand({FunctionName:values.function,InvocationType:'RequestResponse',Payload:Buffer.from(JSON.stringify(event))}))
 if(reply.FunctionError)throw Error('Backfill Lambda failed: '+reply.FunctionError)
 const response=JSON.parse(Buffer.from(reply.Payload).toString()),page=JSON.parse(response.body)
 if(response.statusCode!==200)throw Error('Backfill rejected: '+(page.error??response.statusCode))
 totals.pages++;for(const k of ['scanned','processed','changed'])totals[k]+=page[k]
 cursor=page.nextCursor
 if(cursor&&seen.has(cursor))throw Error('Repeated backfill cursor; stop and inspect')
 if(cursor)seen.add(cursor)
}while(cursor)
console.log(JSON.stringify({complete:true,dryRun:!values.apply,...totals},null,2))
