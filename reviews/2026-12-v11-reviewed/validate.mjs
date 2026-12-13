import fs from 'node:fs';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {initializeReview,validateProgress,confirmed} from '../../src/wallReview.ts';
const base=fileURLToPath(new URL('.',import.meta.url));
const read=name=>JSON.parse(fs.readFileSync(base+name));
const sha=name=>crypto.createHash('sha256').update(fs.readFileSync(base+name)).digest('hex');
const manifest=read('manifest.json'),session=manifest.session;
for(const [name,hash] of [['wall_registered.jpg',session.registeredImageSha256],['reference.jpg',session.referenceImageSha256],['reference-holds.json',session.referenceHoldsSha256],['coverage.png',session.coverageSha256],['uncertainty.png',session.uncertaintySha256],['sam2-proposals.json',session.proposalsSha256]])if(sha(name)!==hash)throw new Error('Evidence changed: '+name);
if(sha('review-progress.json')!=='32c22a9e648df23ad09632c82a63e8361f68196a4a89f8a8fda012664f73370a')throw new Error('Original export changed');
const baseline=initializeReview(manifest,read('holds_prelabels.json'),read('review_queue.json'),read('reference-holds.json'));
for(const [checkpoint,snapshot] of [['review-progress.json','confirmed-geometry.json'],['identity-reconciled-progress.json','publication-geometry.json']]){const reviewed=validateProgress(read(checkpoint),baseline),holds=reviewed.entries.filter(confirmed).map(e=>e.hold);if(reviewed.entries.some(e=>e.status==='inherited-unreviewed'))throw new Error('Pending entries');if(JSON.stringify(holds)!==JSON.stringify(read(snapshot).holds))throw new Error('Snapshot differs from replay');console.log(checkpoint,holds.length,'active holds; complete history replay verified');}
