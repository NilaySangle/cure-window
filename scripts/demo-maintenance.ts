import {cleanupDemo} from '../src/demo-admin.ts';
import {workerRpc} from '../src/rpc.ts';
if(process.argv.includes('--revoke-all')){const count=await workerRpc<number>('cw_demo_revoke_all',{});console.log(JSON.stringify({revoked:count}));}
console.log(JSON.stringify(await cleanupDemo()));
