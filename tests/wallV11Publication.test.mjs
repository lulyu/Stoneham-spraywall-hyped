import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {validateHold} from '../src/wallReview.ts'
const read=p=>JSON.parse(readFileSync(p)),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
test('v11 correction preserves the original checkpoint, geometry and physical wall dates',()=>{
 const base='reviews/2026-12-v11-recheck/',m=read('src/data/walls/2026-12-v11/manifest.json'),holds=read('src/data/walls/2026-12-v11/holds.json'),snapshot=read(base+'publication-geometry.json')
 const record=m.correctionArchive+'/correction.json', correction=read(record)
 assert.equal(m.annotationRevision,3)
 assert.equal(m.wallVersionId,'2026-12-v11')
 assert.equal(m.correctionSha256,sha(record))
 assert.equal(correction.previousImageSha256,snapshot.session.registeredImageSha256)
 assert.equal(correction.previousImageSha256,sha('reviews/2026-12-v11-reviewed/wall_registered.jpg'))
 assert.equal(snapshot.holds.length,936)
 assert.deepEqual(holds,[...snapshot.holds,...correction.additions])
 holds.forEach(validateHold)
 assert.equal(new Set(holds.map(h=>h.id)).size,940)
 assert.equal(m.holdCount,holds.length);assert.deepEqual(holds.slice(0,885),read('reviews/2026-12-v11-reviewed/publication-geometry.json').holds)
 assert(!holds.some(h=>h.id==='scan-v11-check-054'))
 assert.equal(sha(base+'review-progress.json'),'bd67f3bec9c8c381c1d6d664ed9c9982b1b97936561062726eefdd44284dc296')
 assert.equal(m.imageSha256,sha('public/'+m.image));assert.equal(m.imageSha256,correction.registeredImageSha256)
 assert.equal(m.checkpointSha256,sha(base+'reconciled-progress.json'));assert.equal(m.sourceSessionId,snapshot.session.sessionId)
 assert.equal(m.updatedAt,'2026-12-13');assert.equal(m.publishedAt,'2026-12-14')
})
test('all five user-confirmed replacements retire old IDs while unchanged position five survives',()=>{
 const base='reviews/2026-12-v11-reviewed/',r=read(base+'identity-reconciliation.json'),holds=read('src/data/walls/2026-12-v11/holds.json'),old=read('src/data/walls/2026-11-v10/holds.json'),ids=new Set(holds.map(h=>h.id)),previous=new Set(old.map(h=>h.id))
 assert.equal(r.corrections.length,5);for(const c of r.corrections){assert(previous.has(c.previousId));assert(!ids.has(c.previousId));assert(ids.has(c.newId))}
 assert(ids.has('sam2-auto-0294'));assert.equal(holds.filter(h=>previous.has(h.id)).length,741);assert.equal(holds.filter(h=>!previous.has(h.id)).length,199);assert.equal(old.filter(h=>!ids.has(h.id)).length,121)
 assert.equal(r.unresolvedVisualChecks.length,0)
})
test('backend enables only v11 and retains the historical v10 map',()=>{
 const catalog=read('backend/walls.json');assert.deepEqual(catalog.filter(w=>w.active).map(w=>w.wallVersionId),['2026-12-v11']);assert(catalog.some(w=>w.wallVersionId==='2026-11-v10'&&!w.active))
})
