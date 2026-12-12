import {createServer} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';

const server=createServer((_req,res)=>res.writeHead(426).end('WebSocket required'));
const sockets=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:1024*1024});
server.on('upgrade',(req,socket,head)=>{
 // Only proxy our game's endpoint. Never forward preview cookies or arbitrary headers.
 if(req.headers.origin!==`https://${req.headers.host}`){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
 const query=new URL(req.url,'http://localhost').searchParams;
 const target=new URL('wss://kirby-game-server.kirby-game-server.workers.dev/ws');
 for(const key of ['build','variant','name','device'])if(query.has(key))target.searchParams.set(key,query.get(key));
 sockets.handleUpgrade(req,socket,head,client=>{
  const room=new WebSocket(target,{handshakeTimeout:6500,perMessageDeflate:false,maxPayload:4*1024*1024});
  // Give the browser time to rejoin before Vercel terminates the invocation.
  const renew=setTimeout(()=>{room.close();client.close(1012,'Relay renewal');},285000);
  client.on('close',()=>{clearTimeout(renew);room.close();});
  room.on('close',(code,reason)=>{
   clearTimeout(renew);
   if(client.readyState===WebSocket.OPEN)client.close(code===1000?1000:1011,reason);
  });
  client.on('error',()=>room.terminate());
  room.on('error',()=>client.close(1011,'Room unavailable'));
  const forward=(from,to)=>from.on('message',(data,binary)=>{
   if(to.readyState!==WebSocket.OPEN)return;
   if(to.bufferedAmount>4*1024*1024){from.close(1013,'Slow connection');return;}
   to.send(data,{binary});
  });
  forward(client,room);forward(room,client);
 });
});
export default server;
