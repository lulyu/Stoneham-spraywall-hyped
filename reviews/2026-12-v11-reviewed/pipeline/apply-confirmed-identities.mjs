import fs from 'node:fs';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {initializeReview,applyReview,validateProgress,confirmed} from '../../../src/wallReview.ts';
const base=fileURLToPath(new URL('../',import.meta.url)),read=name=>JSON.parse(fs.readFileSync(base+name));
const baseline=initializeReview(read('manifest.json'),read('holds_prelabels.json'),read('review_queue.json'),read('reference-holds.json'));
let state=read('identity-reconciled-progress.json');const original=read('review-progress.json'),report=read('identity-reconciliation.json');
const fixes=[
 [4,'manual-a783c4e9db80','Purple hold replaced or rotated.'],
 [6,'scan-ec341f94-207a-49b5-bd52-eeff7660b543','Purple hold replaced or rotated.'],
 [8,'scan-055a9324-21c8-4a71-ba70-a0c18996d557','Green hold replaced or rotated.'],
];
for(const [comparisonIndex,id,reason] of fixes){
 if(report.corrections.some(c=>c.previousId===id))continue;
 const entry=state.entries.find(e=>e.hold.id===id);if(!entry||!confirmed(entry))throw new Error('Expected an active inherited hold: '+id);
 const newId='new-v11-'+crypto.createHash('sha256').update(state.session.registeredImageSha256+id).digest('hex').slice(0,14);
 state=applyReview(state,{type:'add',hold:{...entry.hold,id:newId},replaces:id,coverageFraction:entry.coverageFraction},'Codex (applying user-confirmed identity changes)',new Date().toISOString(),'assistant');
 report.corrections.push({comparisonIndex,previousId:id,newId,reason,confirmation:'User confirmed comparison positions 1, 2, 4, 6 and 8 were replaced or rotated on 2026-12-14.',evidence:'retained-suspects.jpg'});
}
validateProgress(state,baseline);
if(JSON.stringify(state.history.slice(0,original.history.length))!==JSON.stringify(original.history))throw new Error('Original human history changed');
const holds=state.entries.filter(confirmed).map(e=>e.hold),oldIds=new Set(baseline.entries.map(e=>e.hold.id)),activeIds=new Set(holds.map(h=>h.id));
if(holds.length!==885||activeIds.size!==885||state.entries.some(e=>e.status==='inherited-unreviewed'))throw new Error('Unexpected geometry or pending entries');
const originalHolds=original.entries.filter(confirmed).map(e=>e.hold);for(const h of holds){const correction=report.corrections.find(c=>c.newId===h.id),originalId=correction?.previousId??h.id,source=originalHolds.find(s=>s.id===originalId);if(!source||JSON.stringify({...h,id:source.id})!==JSON.stringify(source))throw new Error('Contour changed during identity correction');}
Object.assign(report,{assistantHistoryEvents:state.history.length-original.history.length,retainedPreviousIds:[...activeIds].filter(id=>oldIds.has(id)).length,freshIds:[...activeIds].filter(id=>!oldIds.has(id)).length,removedPreviousIds:[...oldIds].filter(id=>!activeIds.has(id)).length,userConfirmation:{date:'2026-12-14',changedComparisonIndices:[1,2,4,6,8],text:'1 2 4 6 8确实是替换了或者转动了'},resolvedVisualChecks:[...(report.resolvedVisualChecks??[]),...report.unresolvedVisualChecks.map(e=>({...e,resolution:e.id==='sam2-auto-0294'?'Retain ID: position 5 was not identified as changed in the user\'s enumerated changes.':'Assign fresh ID following user confirmation.'}))],unresolvedVisualChecks:[],publicationReady:true,publicationApplied:false});
const write=(name,value)=>fs.writeFileSync(base+name,JSON.stringify(value,null,2)+'\n');
write('identity-reconciled-progress.json',state);write('publication-geometry.json',{format:'stoneham-wall-reviewed-geometry-v1',publishable:false,session:state.session,holds});write('identity-reconciliation.json',report);
console.log({activeHoldCount:holds.length,retained:report.retainedPreviousIds,fresh:report.freshIds,removed:report.removedPreviousIds,pending:0,identityChecksResolved:true,sourceCheckpointUnchanged:true});
