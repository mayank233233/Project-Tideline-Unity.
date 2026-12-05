import { randomBytes } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
const TICK_MS=50,MAX_PLAYERS=4,MAX_MESSAGE_BYTES=2048,MAX_MESSAGES_PER_SECOND=30,WORLD_LIMIT=12.9,MOVE_SPEED=4.2;
const sessions=new Map();
const OBSTACLES=[[-4.2,-3.1,3.4,1.6],[3.9,-4.7,3.2,1.6],[-7.4,3,1.7,3.4],[7.4,2,1.7,3.6],[0,-1,2.2,1.25],[-9.8,-6,2.4,2.4],[9.8,-6,2.4,2.4],[-7.9,-1.7,2.6,1.95],[7.9,-1.7,2.6,1.95],[-3.5,0,1.95,1.55],[3.5,0,1.4,1.35]];
function occupied(x,z){if(x < -WORLD_LIMIT||x>WORLD_LIMIT||z < -WORLD_LIMIT||z>WORLD_LIMIT)return false;for(const b of OBSTACLES){const nx=Math.max(b[0]-b[2]/2,Math.min(x,b[0]+b[2]/2)),nz=Math.max(b[1]-b[3]/2,Math.min(z,b[1]+b[3]/2));if((x-nx)**2+(z-nz)**2<0.3**2)return false}return true}
function code(){return randomBytes(3).toString('hex').toUpperCase()}
function finiteAxis(v){return typeof v==='number'&&Number.isFinite(v)&&v>=-1&&v<=1}
function finiteYaw(v){return typeof v==='number'&&Number.isFinite(v)&&v>=-Math.PI&&v<=Math.PI}
function send(ws,p){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(p))}
function removePlayer(p){const s=p.session;if(!s||!s.players.has(p.id))return;s.players.delete(p.id);p.session=null;if(!s.players.size)sessions.delete(s.code);else for(const peer of s.players.values())send(peer.socket,{type:'player-left',id:p.id})}
function snapshot(s){return{type:'snapshot',sessionId:s.code,sequence:s.sequence,serverTime:Date.now(),players:Array.from(s.players.values(),p=>({id:p.id,x:p.x,z:p.z,yaw:p.yaw}))}}
export function attachMultiplayer(server){
 const wss=new WebSocketServer({noServer:true,maxPayload:MAX_MESSAGE_BYTES,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{let pathname;try{pathname=new URL(req.url,'http://localhost').pathname}catch{socket.destroy();return}if(pathname!=='/ws'){socket.destroy();return}wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req))});
 wss.on('connection',socket=>{
  const p={id:randomBytes(8).toString('hex'),socket,session:null,x:0,z:0,yaw:0,input:{forward:0,strafe:0,yaw:0},inputAt:0,windowAt:Date.now(),count:0,lastSequence:-1};
  socket.on('message',raw=>{
   if(raw.length>MAX_MESSAGE_BYTES){socket.close(1009,'Message too large');return}
   const now=Date.now();if(now-p.windowAt>=1000){p.windowAt=now;p.count=0}if(++p.count>MAX_MESSAGES_PER_SECOND){socket.close(1008,'Rate limit exceeded');return}
   let m;try{m=JSON.parse(raw.toString())}catch{socket.close(1007,'Invalid JSON');return}
   if(!m||typeof m!=='object'||Array.isArray(m)){socket.close(1008,'Invalid message');return}
   if(m.type==='create'){if(p.session||Object.keys(m).length!==1){send(socket,{type:'error',code:'INVALID_CREATE'});return}let id;do{id=randomBytes(3).toString('hex').toUpperCase()}while(sessions.has(id));const s={code:id,players:new Map(),sequence:0};sessions.set(id,s);join(p,s);send(socket,{type:'created',sessionId:id,playerId:p.id});return}
   if(m.type==='join'){if(p.session||typeof m.sessionId!=='string'||!/^[A-F0-9]{6}$/.test(m.sessionId)||Object.keys(m).length!==2){send(socket,{type:'error',code:'INVALID_JOIN'});return}const s=sessions.get(m.sessionId);if(!s){send(socket,{type:'error',code:'SESSION_NOT_FOUND'});return}if(s.players.size>=MAX_PLAYERS){send(socket,{type:'error',code:'SESSION_FULL'});return}join(p,s);send(socket,{type:'joined',sessionId:s.code,playerId:p.id});return}
   if(m.type==='input'){if(!p.session||!Number.isSafeInteger(m.sequence)||m.sequence<=p.lastSequence||!finiteAxis(m.forward)||!finiteAxis(m.strafe)||!finiteYaw(m.yaw)||Object.keys(m).length!==5){send(socket,{type:'error',code:'INVALID_INPUT'});return}p.lastSequence=m.sequence;const magnitude=Math.hypot(m.forward,m.strafe)||1;p.input={forward:m.forward/magnitude,strafe:m.strafe/magnitude,yaw:m.yaw};p.inputAt=now;return}
   send(socket,{type:'error',code:'UNKNOWN_MESSAGE'});
  });
  socket.on('close',()=>removePlayer(p));socket.on('error',()=>removePlayer(p));
 });
 function join(p,s){p.session=s;const n=s.players.size;p.x=(n-.5)*1.5;p.z=4;s.players.set(p.id,p);for(const peer of s.players.values())if(peer!==p)send(peer.socket,{type:'player-joined',id:p.id})}
 const timer=setInterval(()=>{for(const s of sessions.values()){for(const p of s.players.values()){const active=Date.now()-p.inputAt<=250;const i=active?p.input:{forward:0,strafe:0,yaw:p.yaw};const c=Math.cos(i.yaw),sn=Math.sin(i.yaw),dx=(i.forward*sn+i.strafe*c)*MOVE_SPEED*TICK_MS/1000,dz=(-i.forward*c+i.strafe*sn)*MOVE_SPEED*TICK_MS/1000,nx=p.x+dx,nz=p.z+dz;if(occupied(nx,p.z))p.x=nx;if(occupied(p.x,nz))p.z=nz;p.yaw=i.yaw}s.sequence++;const data=snapshot(s);for(const p of s.players.values())send(p.socket,data)}},TICK_MS);timer.unref();
 return{close(){clearInterval(timer);for(const s of sessions.values())for(const p of s.players.values())p.socket.close(1001,'Server shutdown');sessions.clear();wss.close()},getSessionCount:()=>sessions.size}
}
