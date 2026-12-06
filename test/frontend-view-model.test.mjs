import {test} from 'node:test';import assert from 'node:assert/strict';
import {aiResult} from '../src/ui/data.ts';
test('frontend selects direct and approved historical Claude result without treating fallback as success',()=>{
 const live={mode:'live',provider:'anthropic',model:'fixture',proposal:{facts:[]},grounding:{facts:[],reviewStatus:'requires_human_review'},turns:[]};
 const diag=result=>({jobs:[{result}]});assert.equal(aiResult(diag(live)),live);assert.equal(aiResult(diag({previous:{mode:'manual'},approvedDiagnostic:live})),live);assert.equal(aiResult(diag({mode:'manual',previous:live})),null);assert.equal(aiResult(diag({mode:'manual'})),null);assert.equal(aiResult(null),null);
});
