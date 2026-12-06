import {redirect} from 'next/navigation';
import {sessionToken} from '../../../src/session.ts';
import {RpcError} from '../../../src/rpc.ts';
import Studio from '../../../src/ui/Studio';
export default async function Page({params}:{params:Promise<{screen?:string[]}>}){
 const {screen=[]}=await params;const route=screen[0]??'overview';
 if(route!=='login'){try{await sessionToken();}catch(e){if(e instanceof RpcError&&e.status===401)redirect('/studio/login');return <Studio initialScreen={route} unavailable demoEnabled={process.env.DEMO_ENABLED==='true'} demoOnly={process.env.DEMO_ONLY==='true'}/>;}}
 return <Studio initialScreen={route} demoEnabled={process.env.DEMO_ENABLED==='true'} demoOnly={process.env.DEMO_ONLY==='true'}/>;
}
