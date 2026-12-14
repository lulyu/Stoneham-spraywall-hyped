import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {validateHold} from '../src/wallReview.ts'
const read=p=>JSON.parse(readFileSync(p)),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
test('v11 publishes the exact reconciled human geometry and preserves the original checkpoint',()=>{
 const base='reviews/2026-12-v11-reviewed/',m=read('src/data/walls/2026-12-v11/manifest.json'),holds=read('src/data/walls/2026-12-v11/holds.json'),snapshot=read(base+'publication-geometry.json')
 assert.deepEqual(holds,snapshot.holds);holds.forEach(validateHold);assert.equal(new Set(holds.map(h=>h.id)).size,885)
 assert.equal(sha(base+'review-progress.json'),'32c22a9e648df23ad09632c82a63e8361f68196a4a89f8a8fda012664f73370a')
 assert.equal(m.imageSha256,sha('public/'+m.image));assert.equal(m.imageSha256,snapshot.session.registeredImageSha256)
 assert.equal(m.checkpointSha256,sha(base+'identity-reconciled-progress.json'));assert.equal(m.sourceSessionId,snapshot.session.sessionId)
 assert.equal(m.updatedAt,'2026-12-13');assert.equal(m.publishedAt,'2026-12-14')
})
test('all five user-confirmed replacements retire old IDs while unchanged position five survives',()=>{
 const base='reviews/2026-12-v11-reviewed/',r=read(base+'identity-reconciliation.json'),holds=read('src/data/walls/2026-12-v11/holds.json'),old=read('src/data/walls/2026-11-v10/holds.json'),ids=new Set(holds.map(h=>h.id)),previous=new Set(old.map(h=>h.id))
 assert.equal(r.corrections.length,5);for(const c of r.corrections){assert(previous.has(c.previousId));assert(!ids.has(c.previousId));assert(ids.has(c.newId))}
 assert(ids.has('sam2-auto-0294'));assert.equal(holds.filter(h=>previous.has(h.id)).length,741);assert.equal(holds.filter(h=>!previous.has(h.id)).length,144);assert.equal(old.filter(h=>!ids.has(h.id)).length,121)
 assert.equal(r.unresolvedVisualChecks.length,0)
})
test('backend enables only v11 and retains the historical v10 map',()=>{
 const catalog=read('backend/walls.json');assert.deepEqual(catalog.filter(w=>w.active).map(w=>w.wallVersionId),['2026-12-v11']);assert(catalog.some(w=>w.wallVersionId==='2026-11-v10'&&!w.active))
})
