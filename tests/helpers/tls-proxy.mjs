import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
const dir=process.argv[2];
https.createServer({key:fs.readFileSync(`${dir}/key.pem`),cert:fs.readFileSync(`${dir}/cert.pem`)},(request,response)=>{
 const upstream=http.request({hostname:'127.0.0.1',port:3102,path:request.url,method:request.method,headers:request.headers},reply=>{response.writeHead(reply.statusCode,reply.headers);reply.pipe(response);});
 upstream.on('error',()=>{response.writeHead(503);response.end('Application is starting');});
 request.on('aborted',()=>upstream.destroy());request.pipe(upstream);
}).listen(3100,'127.0.0.1');
