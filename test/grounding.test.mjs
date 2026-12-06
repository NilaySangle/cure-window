import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sourceSpans,resolveSpan} from '../src/grounding.ts';
const scope={account:'a',caseId:'case'};
const source={...scope,kind:'notice',id:'n',revision:'v1',text:'Customer states cleaning was missed.'};
test('stable source identity reconstructs exact quote and requires review',()=>{
 const spans=sourceSpans(source);
 assert.deepEqual(spans,sourceSpans({...source}));
 const result=resolveSpan(spans[0].ref,spans,[source],scope);
 assert.equal(result.quote,source.text);
 assert.equal(result.reviewStatus,'requires_human_review');
});
test('fabricated, stale, cross-account and unrelated sources rejected',()=>{
 const spans=sourceSpans(source),ref=spans[0].ref;
 assert.throws(()=>resolveSpan('span_fake',spans,[source],scope),/nonexistent/);
 assert.throws(()=>resolveSpan(ref,spans,[{...source,revision:'v2'}],scope),/stale/);
 assert.throws(()=>resolveSpan(ref,spans,[source],{...scope,account:'b'}),/cross_scope/);
 assert.throws(()=>resolveSpan(ref,spans,[{...source,caseId:'other'}],scope),/unrelated/);
 assert.throws(()=>resolveSpan(ref,spans,[{...source,text:'Changed'}],scope),/integrity/);
});
test('contradictions and misleading interpretations never become approved findings',()=>{
 const contrary={...source,id:'n2',text:'Supervisor claims cleaning was completed.'};
 const spans=[...sourceSpans(source),...sourceSpans(contrary)];
 const results=spans.map(s=>resolveSpan(s.ref,spans,[source,contrary],scope));
 assert.equal(results.length,2);
 assert.ok(results.every(r=>r.reviewStatus==='requires_human_review'));
 assert.notEqual(results[0].quote,results[1].quote);
 // A selected source cannot prove the interpretation or cure-time eligibility.
 assert.equal('approved' in results[0],false);
});
