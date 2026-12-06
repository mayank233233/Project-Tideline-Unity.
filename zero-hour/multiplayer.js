import { randomBytes } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { stepMovement } from './public/shared/movement.js';
const TICK_MS=50,MAX_PLAYERS=4,MAX_MESSAGE_BYTES=2048,MAX_MESSAGES_PER_SECOND=30,MAX_PENDING_INPUTS=128,INPUT_MAX_AGE_MS=250,HEARTBEAT_INTERVAL_MS=30000;
export const MAX_BUFFERED_BYTES=64*1024;
const sessions=new Map();
const TRACE_WS=process.env.ZERO_HOUR_TRACE_WS==='1';
function traceWebSocket(...parts){if(TRACE_WS)console.log('[ZERO HOUR WS]',...parts)}
function code(){return randomBytes(3).toString('hex').toUpperCase()}
function finiteAxis(v){return typeof v==='number'&&Number.isFinite(v)&&v>=-1&&v<=1}
function finiteYaw(v){return typeof v==='number'&&Number.isFinite(v)&&v>=-Math.PI&&v<=Math.PI}
export function isBackpressured(bufferedAmount){return typeof bufferedAmount!=='number'||!Number.isFinite(bufferedAmount)||bufferedAmount<0||bufferedAmount>MAX_BUFFERED_BYTES}
export function heartbeatAction(client){if(!client||client.readyState!==WebSocket.OPEN)return'skip';if(client.isAlive===false)return'terminate';client.isAlive=false;return'ping'}
export function isAllowedWebSocketOrigin(origin,host){
 if(origin===undefined||origin===null||origin==='')return true;
 if(typeof origin!=='string'||typeof host!=='string'||!host)return false;
 try{
  const parsed=new URL(origin);
  return (parsed.protocol==='http:'||parsed.protocol==='https:')&&
   parsed.username===''&&parsed.password===''&&
   parsed.pathname==='/'&&parsed.search===''&&parsed.hash===''&&
   parsed.host.toLowerCase()===host.toLowerCase();
 }catch{return false}
}
function send(ws,p){if(ws.readyState!==WebSocket.OPEN)return false;if(isBackpressured(ws.bufferedAmount)){ws.close(1013,'Slow client');return false}try{ws.send(JSON.stringify(p));return true}catch{ws.close(1011,'Send failed');return false}}
function removePlayer(p){const s=p.session;if(!s||!s.players.has(p.id))return;s.players.delete(p.id);p.session=null;if(!s.players.size)sessions.delete(s.code);else for(const peer of s.players.values())send(peer.socket,{type:'player-left',id:p.id})}
function snapshot(s){return{type:'snapshot',sessionId:s.code,sequence:s.sequence,serverTime:Date.now(),players:Array.from(s.players.values(),p=>({id:p.id,x:p.x,z:p.z,yaw:p.yaw,lastProcessedInputSequence:p.lastProcessedInputSequence}))}}
export function attachMultiplayer(server){
 const wss=new WebSocketServer({noServer:true,maxPayload:MAX_MESSAGE_BYTES,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{traceWebSocket('upgrade-request',req.url,'host='+req.headers.host,'origin='+(req.headers.origin||'<none>'));let pathname;try{pathname=new URL(req.url,'http://localhost').pathname}catch{traceWebSocket('reject-malformed-url');socket.destroy();return}if(pathname!=='/ws'){traceWebSocket('reject-path',pathname);socket.destroy();return}if(!isAllowedWebSocketOrigin(req.headers.origin,req.headers.host)){traceWebSocket('reject-origin');socket.end('HTTP/1.1 403 Forbidden\\r\\nConnection: close\\r\\nContent-Length: 0\\r\\n\\r\\n');return}traceWebSocket('upgrade-accepted');wss.handleUpgrade(req,socket,head,ws=>{traceWebSocket('connection-established');wss.emit('connection',ws,req)})});
 wss.on('connection',socket=>{
  traceWebSocket('connection-handler-started');
  socket.on('close',(code,reason)=>traceWebSocket('socket-closed','code='+code,'reason='+reason.toString()));
  socket.isAlive=true;
  socket.on('pong',()=>{socket.isAlive=true});
  const p={id:randomBytes(8).toString('hex'),socket,session:null,x:0,z:0,yaw:0,inputQueue:[],lastReceivedInputSequence:0,lastProcessedInputSequence:0,windowAt:performance.now(),count:0};
  socket.on('message',raw=>{
   if(raw.length>MAX_MESSAGE_BYTES){socket.close(1009,'Message too large');return}
   const now=performance.now();if(now-p.windowAt>=1000){p.windowAt=now;p.count=0}if(++p.count>MAX_MESSAGES_PER_SECOND){socket.close(1008,'Rate limit exceeded');return}
   let m;try{m=JSON.parse(raw.toString())}catch{traceWebSocket('invalid-json');socket.close(1007,'Invalid JSON');return}
   if(!m||typeof m!=='object'||Array.isArray(m)){traceWebSocket('invalid-message-shape');socket.close(1008,'Invalid message');return}
   traceWebSocket('message-received','type='+String(m.type||'<missing>'));
   if(m.type==='create'){if(p.session||Object.keys(m).length!==1){send(socket,{type:'error',code:'INVALID_CREATE'});return}let id;do{id=randomBytes(3).toString('hex').toUpperCase()}while(sessions.has(id));const s={code:id,players:new Map(),sequence:0};sessions.set(id,s);join(p,s);send(socket,{type:'created',sessionId:id,playerId:p.id});return}
   if(m.type==='join'){if(p.session||typeof m.sessionId!=='string'||!/^[A-F0-9]{6}$/.test(m.sessionId)||Object.keys(m).length!==2){send(socket,{type:'error',code:'INVALID_JOIN'});return}const s=sessions.get(m.sessionId);if(!s){send(socket,{type:'error',code:'SESSION_NOT_FOUND'});return}if(s.players.size>=MAX_PLAYERS){send(socket,{type:'error',code:'SESSION_FULL'});return}join(p,s);send(socket,{type:'joined',sessionId:s.code,playerId:p.id});return}
   if(m.type==='input'){if(!p.session||!Number.isSafeInteger(m.sequence)||!finiteAxis(m.forward)||!finiteAxis(m.strafe)||!finiteYaw(m.yaw)||Object.keys(m).length!==5){send(socket,{type:'error',code:'INVALID_INPUT'});return}if(m.sequence!==p.lastReceivedInputSequence+1){send(socket,{type:'error',code:'INVALID_INPUT_SEQUENCE'});return}if(p.inputQueue.length>=MAX_PENDING_INPUTS){send(socket,{type:'error',code:'INPUT_QUEUE_FULL'});socket.close(1008,'Input queue full');return}p.lastReceivedInputSequence=m.sequence;p.inputQueue.push({sequence:m.sequence,forward:m.forward,strafe:m.strafe,yaw:m.yaw,receivedAt:now});return}
   send(socket,{type:'error',code:'UNKNOWN_MESSAGE'});
  });
  socket.on('close',()=>removePlayer(p));socket.on('error',()=>removePlayer(p));
 });
 const heartbeat=setInterval(()=>{for(const client of wss.clients){const action=heartbeatAction(client);if(action==='terminate')client.terminate();else if(action==='ping')client.ping()}},HEARTBEAT_INTERVAL_MS);heartbeat.unref();
 function join(p,s){p.session=s;const n=s.players.size;p.x=(n-.5)*1.5;p.z=4;s.players.set(p.id,p);for(const peer of s.players.values())if(peer!==p)send(peer.socket,{type:'player-joined',id:p.id})}
 const timer=setInterval(()=>{const now=performance.now();for(const s of sessions.values()){for(const p of s.players.values()){const command=p.inputQueue.shift();if(command){p.lastProcessedInputSequence=command.sequence;if(now-command.receivedAt<=INPUT_MAX_AGE_MS){const next=stepMovement({x:p.x,z:p.z},command,command.yaw,TICK_MS/1000);p.x=next.x;p.z=next.z;p.yaw=command.yaw}}}s.sequence++;const data=snapshot(s);for(const p of s.players.values())send(p.socket,data)}},TICK_MS);timer.unref();
 return{close(){clearInterval(timer);clearInterval(heartbeat);for(const s of sessions.values())for(const p of s.players.values())p.socket.close(1001,'Server shutdown');sessions.clear();wss.close()},getSessionCount:()=>sessions.size}
}
