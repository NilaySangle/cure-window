import { sourceSpans } from '../src/grounding.ts';
const fixtureRef=sourceSpans({account:'local-notice',caseId:'local-notice',id:'local-notice',revision:'notice-v1',kind:'notice',text:'Missed cleaning.'})[0].ref;
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {investigateClaude} from '../src/agent.ts';
const rule='00000000-0000-4000-8000-000000000001';
const proposal={facts:[{sourceRef:fixtureRef,classification:'failure'}],conflict:'',missing:'',ruleId:rule,next:'confirm_notice'};
const tool=(id,name)=>({id:'msg-'+id,stop_reason:'tool_use',usage:{input_tokens:100,output_tokens:20},content:[{type:'tool_use',id,name,input:{}}]});
const final=value=>({id:'final',stop_reason:'end_turn',usage:{input_tokens:200,output_tokens:100},content:[{type:'text',text:JSON.stringify(value)}]});
test('multiple turns preserve assistant blocks and correlated results',async t=>{
 const responses=[tool('one','rules'),final(proposal)];
 let count=0;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const request=JSON.parse(options.body);
  assert.equal(request.output_config.format.type,'json_schema');
  assert.equal(request.tools[0].strict,true);
  if(count===1) assert.equal(request.tool_choice.type,'none');
  if(count){
   const prev=responses[count-1];
   assert.deepEqual(request.messages.at(-2).content,prev.content);
   assert.equal(request.messages.at(-1).content[0].tool_use_id,prev.content[0].id);
  }
  return Response.json(responses[count++],{headers:{'request-id':'request-'+count}});
 });
 const result=await investigateClaude('Missed cleaning.',async name=>name==='rules'?[{id:rule}]:[],'fixture','fixture');
 assert.equal(result.mode,'live');assert.equal(result.turns.length,2);assert.equal(result.usage.length,2);
 assert.equal(result.proposal.ruleId,rule);
});
for(const [name,response,detail] of [
 ['tool-only final',{...final(proposal),content:[]},'empty_final_response'],
 ['invalid schema',final({...proposal,next:'approve_payment'}),'schema_validation'],
 ['unsupported quote',final({...proposal,facts:[{sourceRef:'span_'+ 'f'.repeat(64),classification:'failure'}]}),'nonexistent_reference'],
 ['unsupported rule',final({...proposal,ruleId:'00000000-0000-4000-8000-000000000002'}),'unsupported_rule'],
 ['truncated',{...final(proposal),stop_reason:'max_tokens'},'output_limit'],
]){
 test(name,async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>Response.json(calls++===0?tool('one','rules'):response));
  const result=await investigateClaude('Missed cleaning.',async()=>[{id:rule}],'fixture','fixture');
  assert.equal(result.mode,'manual');assert.equal(result.detail,detail);
  if(detail==='schema_validation')assert.ok(result.schemaErrors.some(x=>x.path==='next'));
 });
}
test('investigation budget stops further requests',async t=>{
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{
  calls++;return Response.json({...tool('one','rules'),usage:{input_tokens:60000,output_tokens:20}});
 });
 const result=await investigateClaude('Missed cleaning.',async()=>[{id:rule}],'fixture','fixture');
 assert.equal(calls,1);assert.equal(result.detail,'investigation_budget');
});
test('repeated tool-only turns stop at the turn budget',async t=>{
 let count=0;
 t.mock.method(globalThis,'fetch',async()=>Response.json(tool('id-'+count++,'rules')));
 const result=await investigateClaude('Missed cleaning.',async()=>[{id:rule}],'fixture','fixture');
 assert.equal(count,2);assert.equal(result.detail,'turn_budget');
});
