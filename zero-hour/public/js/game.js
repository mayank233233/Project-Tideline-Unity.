import { InputController } from './input.js';
import { createMaterialLibrary } from './materials.js';

const $ = id => document.getElementById(id);
const canvas = $('game-canvas');
const menu = $('menu');
const pausePanel = $('pause-panel');
const startButton = $('start-button');
const resumeButton = $('resume-button');
const toast = $('toast');
const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: true, powerPreference: 'low-power' });

if (!gl) {
  menu.innerHTML = '<div class="panel-eyebrow">GRAPHICS INITIALIZATION FAILED</div><h2>WEBGL 1 UNAVAILABLE</h2><p class="panel-copy">This browser or driver did not provide a WebGL 1 context. Enable hardware acceleration or try a WebGL-compatible browser.</p>';
} else {
  startGameClient();
}

function startGameClient() {
  const input = new InputController({ sensitivity: 0.0025 });
  const state = {
    player: { x: 0, y: 1.65, z: 8.5 },
    score: 0, playing: false, paused: false, lastShot: -1000,
    lastFrame: performance.now(), fpsStart: performance.now(), frameCount: 0,
    scale: 0.5, toastUntil: 0
  };
  const boxes = [
    [-4.2,-3.1,3.4,1.6,1.65], [3.9,-4.7,3.2,1.6,1.65],
    [-7.4,3.0,1.7,3.4,1.3], [7.4,2.0,1.7,3.6,1.3],
    [0,-1,2.2,1.25,1], [-9.8,-6,2.4,2.4,2.4], [9.8,-6,2.4,2.4,2.4]
  ];
  const targets = [
    [-5.7,1.55,-8.4], [0,1.9,-11], [5.7,1.55,-8.4],
    [-9,1.5,-1.2], [9,1.5,-1.2], [0,1.55,4]
  ].map((p,i)=>({x:p[0],y:p[1],z:p[2],active:true,respawn:0,phase:i*0.9}));

  // Fixed industrial dressing. These are static low-poly pieces with reused cube geometry.
  const sceneDetails = [
    {p:[-11,1.8,-13.38],s:[.24,3.6,.18],c:[.38,.43,.41],m:'metal',uv:[1,4]},
    {p:[11,1.8,-13.38],s:[.24,3.6,.18],c:[.38,.43,.41],m:'metal',uv:[1,4]},
    {p:[-13.38,1.8,-10.5],s:[.18,3.6,.24],c:[.38,.43,.41],m:'metal',uv:[1,4]},
    {p:[13.38,1.8,10.5],s:[.18,3.6,.24],c:[.38,.43,.41],m:'metal',uv:[1,4]},
    {p:[0,1.28,-13.34],s:[2.72,2.46,.10],c:[.21,.27,.27],m:'rubber',uv:[2,2]},
    {p:[-1.47,1.42,-13.25],s:[.14,2.9,.12],c:[.48,.53,.49],m:'metal',uv:[1,3]},
    {p:[1.47,1.42,-13.25],s:[.14,2.9,.12],c:[.48,.53,.49],m:'metal',uv:[1,3]},
    {p:[0,2.86,-13.25],s:[3.08,.15,.12],c:[.48,.53,.49],m:'metal',uv:[3,1]},
    {p:[0,2.57,-13.18],s:[1.26,.10,.035],c:[.78,.62,.34],m:'hazard',uv:[2,1]},
    {p:[0,3.05,-13.34],s:[21,.13,.13],c:[.40,.46,.43],m:'metal',uv:[12,1]},
    {p:[-13.34,3.02,0],s:[.13,.13,21],c:[.40,.46,.43],m:'metal',uv:[12,1]},
    {p:[13.34,3.02,0],s:[.13,.13,21],c:[.40,.46,.43],m:'metal',uv:[12,1]},
    {p:[0,3.83,-7],s:[25,.14,.18],c:[.35,.41,.39],m:'metal',uv:[12,1]},
    {p:[0,3.83,7],s:[25,.14,.18],c:[.35,.41,.39],m:'metal',uv:[12,1]},
    {p:[0,3.72,-7],s:[2.8,.055,.09],c:[.83,.75,.55],m:null,uv:[1,1]},
    {p:[0,3.72,7],s:[2.8,.055,.09],c:[.83,.75,.55],m:null,uv:[1,1]},
    {p:[-3.9,.018,0],s:[.09,.018,13],c:[.78,.61,.32],m:'hazard',uv:[1,8]},
    {p:[3.9,.018,0],s:[.09,.018,13],c:[.78,.61,.32],m:'hazard',uv:[1,8]}
  ];

  const vertexSource = [
    'attribute vec3 aPosition;',
    'attribute vec3 aNormal;',
    'attribute vec2 aUV;',
    'uniform mat4 uMVP;',
    'uniform vec3 uColor;',
    'uniform vec2 uUVScale;',
    'varying vec3 vColor;',
    'varying vec2 vUV;',
    'void main(){',
    'vec3 l=normalize(vec3(-0.35,0.82,0.44));',
    'float d=max(dot(normalize(aNormal),l),0.0);',
    'vColor=uColor*(0.43+0.57*d);',
    'vUV=aUV*uUVScale;',
    'gl_Position=uMVP*vec4(aPosition,1.0);',
    '}'
  ].join('\n');
  const fragmentSource = [
    'precision mediump float;',
    'uniform sampler2D uTexture;',
    'uniform float uUseTexture;',
    'varying vec3 vColor;',
    'varying vec2 vUV;',
    'void main(){',
    'vec3 texel=mix(vec3(1.0),texture2D(uTexture,vUV).rgb,uUseTexture);',
    'gl_FragColor=vec4(vColor*texel,1.0);',
    '}'
  ].join('\n');
  const legacyVertexSource = [
    'attribute vec3 aPosition;',
    'attribute vec3 aNormal;',
    'uniform mat4 uMVP;',
    'uniform vec3 uColor;',
    'varying vec3 vColor;',
    'void main(){',
    'vec3 l=normalize(vec3(-0.35,0.82,0.44));',
    'float d=max(dot(normalize(aNormal),l),0.0);',
    'vColor=uColor*(0.43+0.57*d);',
    'gl_Position=uMVP*vec4(aPosition,1.0);',
    '}'
  ].join('\n');
  const legacyFragmentSource = [
    'precision mediump float;',
    'varying vec3 vColor;',
    'void main(){gl_FragColor=vec4(vColor,1.0);}'
  ].join('\n');

  function shader(type,source) {
    const s=gl.createShader(type);
    gl.shaderSource(s,source);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) {
      const error=gl.getShaderInfoLog(s)||'Shader compilation failed';
      gl.deleteShader(s);
      throw new Error(error);
    }
    return s;
  }
  function linkProgram(vertexText,fragmentText) {
    let vs=null,fs=null,linked=null;
    try {
      vs=shader(gl.VERTEX_SHADER,vertexText);
      fs=shader(gl.FRAGMENT_SHADER,fragmentText);
      linked=gl.createProgram();
      gl.attachShader(linked,vs);
      gl.attachShader(linked,fs);
      gl.linkProgram(linked);
      if(!gl.getProgramParameter(linked,gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(linked)||'Shader link failed');
      }
      return linked;
    } catch(error) {
      if(linked) gl.deleteProgram(linked);
      throw error;
    } finally {
      if(vs) gl.deleteShader(vs);
      if(fs) gl.deleteShader(fs);
    }
  }
  let texturedPipeline=true;
  let program;
  try {
    program=linkProgram(vertexSource,fragmentSource);
  } catch(error) {
    texturedPipeline=false;
    console.warn('ZERO HOUR: textured shader unavailable; using flat-colour fallback.',error);
    program=linkProgram(legacyVertexSource,legacyFragmentSource);
  }
  gl.useProgram(program);
  const aPosition=gl.getAttribLocation(program,'aPosition');
  const aNormal=gl.getAttribLocation(program,'aNormal');
  const aUV=gl.getAttribLocation(program,'aUV');
  const uMVP=gl.getUniformLocation(program,'uMVP');
  const uColor=gl.getUniformLocation(program,'uColor');
  const uUVScale=gl.getUniformLocation(program,'uUVScale');
  const uTexture=gl.getUniformLocation(program,'uTexture');
  const uUseTexture=gl.getUniformLocation(program,'uUseTexture');
  let materialTextures=Object.create(null);
  if(texturedPipeline) {
    try {
      materialTextures=createMaterialLibrary(gl);
    } catch(error) {
      console.warn('ZERO HOUR: procedural materials unavailable; using flat colours.',error);
    }
  }
  if(uTexture!==null) gl.uniform1i(uTexture,0);

  function addFace(out,n,p) {
    const uv=[[0,0],[1,0],[1,1],[0,1]];
    for(const i of [0,1,2,0,2,3]) {
      out.push(p[i][0],p[i][1],p[i][2],n[0],n[1],n[2],uv[i][0],uv[i][1]);
    }
  }
  function cubeData() {
    const v=[];
    addFace(v,[0,0,1],[[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]]);
    addFace(v,[0,0,-1],[[.5,-.5,-.5],[-.5,-.5,-.5],[-.5,.5,-.5],[.5,.5,-.5]]);
    addFace(v,[1,0,0],[[.5,-.5,.5],[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5]]);
    addFace(v,[-1,0,0],[[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5]]);
    addFace(v,[0,1,0],[[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5],[-.5,.5,-.5]]);
    addFace(v,[0,-1,0],[[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5]]);
    return v;
  }
  function unit(v) { const n=Math.hypot(v[0],v[1],v[2])||1; return [v[0]/n,v[1]/n,v[2]/n]; }
  function cross(a,b) { return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]; }
  function octaData() {
    const p=[[0,.7,0],[0,-.7,0],[.7,0,0],[-.7,0,0],[0,0,.7],[0,0,-.7]];
    const f=[[0,2,4],[0,4,3],[0,3,5],[0,5,2],[1,4,2],[1,3,4],[1,5,3],[1,2,5]],out=[];
    for(const ix of f) {
      const a=p[ix[0]],b=p[ix[1]],c=p[ix[2]];
      const n=unit(cross([b[0]-a[0],b[1]-a[1],b[2]-a[2]],[c[0]-a[0],c[1]-a[1],c[2]-a[2]]));
      for(const j of ix) {
        const v=p[j];
        out.push(v[0],v[1],v[2],n[0],n[1],n[2],0.5+v[0]*0.7,0.5+v[2]*0.7);
      }
    }
    return out;
  }
  function mesh(data) {
    const buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
    return {buffer,count:data.length/8};
  }
  const cube=mesh(cubeData()), octa=mesh(octaData());
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
  gl.clearColor(.055,.085,.092,1);

  function norm(v) { const n=Math.hypot(v[0],v[1],v[2])||1; return [v[0]/n,v[1]/n,v[2]/n]; }
  function dot(a,b) { return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]; }
  function perspective(fov,aspect,near,far) {
    const f=1/Math.tan(fov/2),nf=1/(near-far);
    return [f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0];
  }
  function multiply(a,b) {
    const o=new Array(16);
    for(let c=0;c<4;c++) for(let r=0;r<4;r++) o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];
    return o;
  }
  function lookAt(eye,center,up) {
    const z=norm([eye[0]-center[0],eye[1]-center[1],eye[2]-center[2]]);
    const x=norm(cross(up,z)),y=cross(z,x);
    return [x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];
  }
  function model(x,y,z,sx,sy,sz) { return [sx,0,0,0,0,sy,0,0,0,0,sz,0,x,y,z,1]; }
  function draw(m,pv,pos,size,color,material=null,uvScale=[1,1]) {
    gl.uniformMatrix4fv(uMVP,false,new Float32Array(multiply(pv,model(pos[0],pos[1],pos[2],size[0],size[1],size[2]))));
    gl.uniform3fv(uColor,new Float32Array(color));
    if(uUVScale!==null) gl.uniform2fv(uUVScale,new Float32Array(uvScale));
    const texture=material?materialTextures[material]:null;
    if(uUseTexture!==null) gl.uniform1f(uUseTexture,texture?1:0);
    if(texture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,texture);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,m.buffer);
    gl.enableVertexAttribArray(aPosition);
    gl.enableVertexAttribArray(aNormal);
    gl.vertexAttribPointer(aPosition,3,gl.FLOAT,false,32,0);
    gl.vertexAttribPointer(aNormal,3,gl.FLOAT,false,32,12);
    if(aUV>=0) {
      gl.enableVertexAttribArray(aUV);
      gl.vertexAttribPointer(aUV,2,gl.FLOAT,false,32,24);
    }
    gl.drawArrays(gl.TRIANGLES,0,m.count);
  }
  function direction() {
    const cp=Math.cos(input.pitch);
    return norm([Math.sin(input.yaw)*cp,Math.sin(input.pitch),-Math.cos(input.yaw)*cp]);
  }
  function resize() {
    const r=canvas.getBoundingClientRect();
    const ow=Math.max(1,Math.round(r.width||innerWidth)),oh=Math.max(1,Math.round(r.height||innerHeight));
    const w=Math.max(320,Math.round(ow*state.scale)),h=Math.max(200,Math.round(oh*state.scale));
    if(canvas.width!==w||canvas.height!==h) { canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h); }
    $('resolution-readout').textContent='OUT '+ow+'×'+oh+' / GPU '+w+'×'+h;
  }
  function occupied(x,z) {
    if(x < -12.9 || x > 12.9 || z < -12.9 || z > 12.9) return false;
    for(const b of boxes) {
      const nx=Math.max(b[0]-b[2]/2,Math.min(x,b[0]+b[2]/2));
      const nz=Math.max(b[1]-b[3]/2,Math.min(z,b[1]+b[3]/2));
      if((x-nx)*(x-nx)+(z-nz)*(z-nz)<.3*.3) return false;
    }
    return true;
  }
  function move(dt) {
    const v=input.getMovement(),speed=4;
    const x=state.player.x+v.x*speed*dt,z=state.player.z+v.z*speed*dt;
    if(occupied(x,state.player.z)) state.player.x=x;
    if(occupied(state.player.x,z)) state.player.z=z;
  }
  function say(message,ms) { toast.textContent=message;state.toastUntil=performance.now()+(ms||850); }
  function targetCount() {
    const n=targets.filter(t=>t.active).length;
    $('targets-left').textContent=n+' TARGET'+(n===1?'':'S')+' ACTIVE';
  }
  function pulse(now) {
    if(!state.playing||state.paused||now-state.lastShot<260) return;
    state.lastShot=now;
    const origin=[state.player.x,state.player.y,state.player.z],dir=direction();
    let hit=null,best=Infinity;
    for(const t of targets) {
      if(!t.active) continue;
      const to=[t.x-origin[0],t.y-origin[1],t.z-origin[2]],along=dot(to,dir);
      if(along<=0||along>28) continue;
      const perp=Math.max(0,dot(to,to)-along*along);
      if(perp<=.68*.68&&along<best) { hit=t;best=along; }
    }
    $('charge-fill').style.transform='scaleX(.18)';
    if(hit) {
      hit.active=false;hit.respawn=now+2100;state.score+=100;
      $('score').textContent=String(state.score).padStart(4,'0');
      say('TARGET CONFIRMED  +100',650);
      $('hit-marker').classList.remove('show');void $('hit-marker').offsetWidth;$('hit-marker').classList.add('show');
    } else say('PULSE DISCHARGED',400);
    targetCount();
  }
  function render(now) {
    resize();
    const d=direction(),eye=[state.player.x,state.player.y,state.player.z];
    const center=[eye[0]+d[0],eye[1]+d[1],eye[2]+d[2]];
    const projection=perspective(Math.PI/2.7,canvas.width/canvas.height,.1,55);
    const pv=multiply(projection,lookAt(eye,center,[0,1,0]));
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    draw(cube,pv,[0,-.18,0],[28,.36,28],[.22,.27,.27],'floor',[12,12]);
    draw(cube,pv,[0,1.3,-13.7],[28,2.6,.5],[.18,.24,.25],'concrete',[10,2]);
    draw(cube,pv,[0,1.3,13.7],[28,2.6,.5],[.18,.24,.25],'concrete',[10,2]);
    draw(cube,pv,[-13.7,1.3,0],[.5,2.6,28],[.18,.24,.25],'concrete',[2,10]);
    draw(cube,pv,[13.7,1.3,0],[.5,2.6,28],[.18,.24,.25],'concrete',[2,10]);
    for(const item of sceneDetails) {
      draw(cube,pv,item.p,item.s,item.c,item.m,item.uv);
    }
    for(const b of boxes) {
      draw(cube,pv,[b[0],b[4]/2,b[1]],[b[2],b[4],b[3]],[.30,.35,.34],'paintedMetal',[2,2]);
      draw(cube,pv,[b[0],b[4]+.035,b[1]],[b[2]+.06,.07,b[3]+.06],[.46,.43,.34],'metal',[2,1]);
    }
    for(const t of targets) {
      if(!t.active) { if(now>=t.respawn) {t.active=true;targetCount();} else continue; }
      const pulseSize=1+Math.sin(now*.003+t.phase)*.07;
      draw(octa,pv,[t.x,t.y+Math.sin(now*.0017+t.phase)*.11,t.z],[pulseSize,pulseSize,pulseSize],[.75,.56,.24]);
    }
    for(const x of [-11,11]) for(const z of [-11,11])
      draw(cube,pv,[x,2.1,z],[.12,4.2,.12],[.42,.47,.43]);

    // Camera-space fictional Arc Pulse emitter; intentionally not a real-world weapon model.
    // Rendered after the arena with depth testing disabled so it remains fixed to the view.
    const bob=Math.sin(now*.008)*.012;
    gl.disable(gl.DEPTH_TEST);
    draw(cube,projection,[.38,-.31+bob,-.86],[.27,.17,.38],[.13,.18,.18],'rubber',[1,2]);
    draw(cube,projection,[.38,-.25+bob,-1.08],[.10,.09,.25],[.22,.27,.26],'paintedMetal',[1,2]);
    draw(cube,projection,[.38,-.205+bob,-.90],[.15,.035,.25],[.52,.39,.18],'hazard',[2,1]);
    draw(cube,projection,[.42,-.43+bob,-.79],[.13,.22,.16],[.10,.13,.14],'rubber',[1,1]);
    draw(cube,projection,[.55,-.28+bob,-.88],[.045,.14,.19],[.25,.43,.39],null,[1,1]);
    gl.enable(gl.DEPTH_TEST);
  }
  function updateInput() {
    $('input-readout').textContent='INPUT: '+(input.pointerLocked?'POINTER LOCK':input.rightMouseDown?'RMB FALLBACK':'RMB LOOK READY');
  }
  function requestLock() {
    if(!canvas.requestPointerLock) { say('HOLD RIGHT MOUSE AND MOVE TO LOOK',2200);return; }
    try {
      const result=canvas.requestPointerLock();
      if(result&&result.catch) result.catch(()=>say('POINTER LOCK BLOCKED · HOLD RIGHT MOUSE',2200));
      setTimeout(()=>{if(state.playing&&!state.paused&&document.pointerLockElement!==canvas)say('HOLD RIGHT MOUSE AND MOVE TO LOOK',2200);},700);
    } catch { say('HOLD RIGHT MOUSE AND MOVE TO LOOK',2200); }
  }
  function start() {
    state.playing=true;state.paused=false;menu.classList.add('hidden');pausePanel.classList.add('hidden');
    canvas.focus();requestLock();
  }
  function pause(message) {
    if(!state.playing||state.paused) { input.clear();return; }
    state.paused=true;input.clear();pausePanel.classList.remove('hidden');
    const p=pausePanel.querySelector('.panel-copy');
    if(p) p.textContent=message+'. Input has been cleared.';
    if(document.pointerLockElement===canvas&&document.exitPointerLock)document.exitPointerLock();
    updateInput();
  }
  function resume() {
    if(!state.playing)return;
    state.paused=false;pausePanel.classList.add('hidden');canvas.focus();requestLock();
  }
  startButton.addEventListener('click',start);
  resumeButton.addEventListener('click',resume);
  window.addEventListener('keydown',e=>{
    if(['KeyW','KeyA','KeyS','KeyD','Escape'].includes(e.code))e.preventDefault();
    if(e.code==='Escape'&&!e.repeat) { if(state.playing&&!state.paused)pause('SESSION PAUSED');else if(state.playing)resume();return; }
    if(state.playing&&!state.paused)input.setKey(e.code,true);
  },{passive:false});
  window.addEventListener('keyup',e=>input.setKey(e.code,false));
  window.addEventListener('blur',()=>pause('FOCUS LOST'));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause('TAB HIDDEN');});
  document.addEventListener('pointerlockchange',()=>{input.setPointerLock(document.pointerLockElement===canvas);updateInput();});
  document.addEventListener('mousemove',e=>{if(state.playing&&!state.paused)input.mouseMove(e);});
  canvas.addEventListener('pointerdown',e=>{
    if(e.button===2) {e.preventDefault();if(input.pointerDown(e))updateInput();}
  });
  window.addEventListener('pointerup',e=>{if(input.pointerUp(e))updateInput();});
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('mousedown',e=>{if(e.button===0)pulse(performance.now());});
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();pause('GRAPHICS CONTEXT LOST');say('WEBGL CONTEXT LOST · RELOAD THE PAGE',4000);});
  function frame(now) {
    const dt=Math.min(.05,Math.max(0,(now-state.lastFrame)/1000));state.lastFrame=now;
    if(state.playing&&!state.paused)move(dt);
    if(now-state.lastShot>260)$('charge-fill').style.transform='scaleX(1)';
    if(now>state.toastUntil)toast.textContent='';
    render(now);
    state.frameCount++;
    if(now-state.fpsStart>=700) {
      $('fps-readout').textContent='FPS '+Math.round(state.frameCount*1000/(now-state.fpsStart));
      state.frameCount=0;state.fpsStart=now;
    }
    requestAnimationFrame(frame);
  }
  targetCount();updateInput();resize();requestAnimationFrame(frame);
}
