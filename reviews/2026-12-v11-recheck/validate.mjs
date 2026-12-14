import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {initializeReview,validateProgress,applyReview,confirmed} from '../../src/wallReview.ts'
import {validateProposals} from '../../src/wallProposals.ts'
const base=new URL('./',import.meta.url)
const read=name=>JSON.parse(readFileSync(new URL(name+'.json',base)))
const parent=name=>read('../2026-12-v11-reviewed/'+name)
const sha=name=>createHash('sha256').update(readFileSync(new URL(name,base))).digest('hex')
const manifest=read('manifest'),session=manifest.session
assert.equal(session.parentSessionId,parent('manifest').session.sessionId)
assert.equal(session.registeredImageSha256,parent('manifest').session.registeredImageSha256)
assert.equal(sha('review-progress.json'),'bd67f3bec9c8c381c1d6d664ed9c9982b1b97936561062726eefdd44284dc296')
assert.equal(sha('sam2-proposals.json'),session.proposalsSha256)
const baseline=initializeReview(manifest,...['holds_prelabels','review_queue'].map(name=>({...parent(name),session})),parent('reference-holds'))
assert.equal(validateProposals(read('sam2-proposals'),baseline).proposals.length,59)
const human=validateProgress(read('review-progress'),baseline)
const prior=parent('identity-reconciled-progress')
assert.deepEqual(human.history.slice(0,prior.history.length),prior.history)
const decision=read('decision')
const final=applyReview(human,{type:'remove',id:decision.id},'assistant',decision.time,'assistant')
const holds=final.entries.filter(confirmed).map(e=>e.hold)
assert.equal(holds.length,936)
assert.deepEqual(holds.slice(0,885),parent('publication-geometry').holds)
assert.equal(new Set(holds.map(h=>h.id)).size,936)
assert(!holds.some(h=>h.id==='scan-v11-check-054'))
const snapshot={publishable:false,session,holds}
if(process.argv.includes('--generate')){
 for(const [name,value] of [['reconciled-progress',final],['publication-geometry',snapshot],['../../src/data/walls/2026-12-v11/holds',holds]]){
  writeFileSync(new URL(name+'.json',base),JSON.stringify(value,null,2)+'\n')
 }
}
assert.deepEqual(final,read('reconciled-progress'))
assert.deepEqual(snapshot,read('publication-geometry'))
assert.deepEqual(holds,read('../../src/data/walls/2026-12-v11/holds'))
console.log('v11 recheck replay verified',final.reviewRevision,holds.length)
