let next = 0;
globalThis.fetch = async (url, options) => {
  const request = ++next;
  return new Promise(resolve => {
    const receive = reply => {
      if (reply.request !== request) return;
      process.off('message', receive);
      resolve(Response.json(reply.result));
    };
    process.on('message', receive);
    process.send({request, rpc: new URL(url).pathname.split('/').at(-1), body:JSON.parse(options.body)});
  });
};
await import('../src/worker.ts');
process.disconnect();
