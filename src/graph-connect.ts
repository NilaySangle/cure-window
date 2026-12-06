import { createServer } from 'node:http';
import { begin, complete, config } from './graph-auth.ts';

const c=config();
const request=begin(c);
const redirect=new URL(c.redirect);
const server=createServer((req,res)=>{
  if (req.method!=='GET' || !req.url?.startsWith(redirect.pathname+'?')) {
    res.writeHead(404).end();
    return;
  }
  server.close();
  complete(c,request,redirect.origin+req.url).then(()=>{
    res.writeHead(200,{'content-type':'text/plain'}).end('Synthetic mailbox connection saved. Close this page.');
  },()=>{
    process.exitCode=1;
    res.writeHead(400,{'content-type':'text/plain'}).end('Connection failed. Restart the local connector.');
  });
});
server.listen(Number(redirect.port||80),redirect.hostname,()=>console.log(request.url));
setTimeout(()=>server.close(),300_000).unref();
