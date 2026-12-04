/* Goldie reactive orb adaptation for GetA5's transparent Panda framing.
   Sources (read-only): Goldie gradient-orb.tsx, goldie-audio-level.ts, and
   applications/web-demo/src/orb.js. Original user-supplied simplex/rim shader
   provenance remains attachments/488cb61f-bacd-4f47-bed8-9b02c73fb991/Pasted text.txt.
   Native WebGL1; no package, microphone/audio acquisition, asset fetch or service.
   Retains GetA5's three-color palette, innerRadius .6, premultiplied transparency
   and lifecycle. Reversed source smoothstep fades use valid ascending edges.
   API: GetA5VoiceOrb.mount(root=document), destroyAll().

   Copyright (C) 2026 Goldie contributors.
   Copyright (c) 2020 Eclipse Theia IDE Authors.
   SPDX-License-Identifier: MIT

   Permission is hereby granted, free of charge, to any person obtaining a copy
   of this software and associated documentation files (the "Software"), to deal
   in the Software without restriction, including without limitation the rights
   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
   copies of the Software, and to permit persons to whom the Software is
   furnished to do so, subject to the following conditions:

   The above copyright notice and this permission notice shall be included in all
   copies or substantial portions of the Software.

   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
   SOFTWARE. */
(() => {
 'use strict';
 const selector='#voice-controls.voice-orb',mounted=new Map();
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const vertex=`
 precision highp float;
 attribute vec2 position;
 varying vec2 vUv;
 void main(){vUv=(position+1.0)*0.5;gl_Position=vec4(position,0.0,1.0);}
 `;
 const fragment=`
 #ifdef GL_FRAGMENT_PRECISION_HIGH
 precision highp float;
 #else
 precision mediump float;
 #endif
 uniform vec2 resolution;
 uniform float time;
 uniform float rotation;
 uniform float flowTime;
 uniform float audioLevel;
 uniform float ambientMotion;
 varying vec2 vUv;
 vec3 hash33(vec3 p){
  p=fract(p*vec3(.1031,.11369,.13787));p+=dot(p,p.yxz+19.19);
  return -1.0+2.0*fract(vec3(p.x+p.y,p.x+p.z,p.y+p.z)*p.zyx);
 }
 float snoise3(vec3 p){
  const float K1=.333333333;const float K2=.166666667;
  vec3 i=floor(p+(p.x+p.y+p.z)*K1);
  vec3 d0=p-(i-(i.x+i.y+i.z)*K2);
  vec3 e=step(vec3(0.0),d0-d0.yzx);
  vec3 i1=e*(1.0-e.zxy);vec3 i2=1.0-e.zxy*(1.0-e);
  vec3 d1=d0-(i1-K2),d2=d0-(i2-K1),d3=d0-.5;
  vec4 h=max(.6-vec4(dot(d0,d0),dot(d1,d1),dot(d2,d2),dot(d3,d3)),0.0);
  vec4 n=h*h*h*h*vec4(dot(d0,hash33(i)),dot(d1,hash33(i+i1)),dot(d2,hash33(i+i2)),dot(d3,hash33(i+1.0)));
  return dot(vec4(31.316),n);
 }
 vec4 extractAlpha(vec3 colorIn){
  float a=max(max(colorIn.r,colorIn.g),colorIn.b);
  return vec4(colorIn/(a+1e-5),a);
 }
 const vec3 baseColor1=vec3(.569,.898,.165);
 const vec3 baseColor2=vec3(.07,.58,.46);
 const vec3 baseColor3=vec3(.04,.26,.20);
 const float innerRadius=.6;
 const float noiseScale=.65;
 float light1(float intensity,float attenuation,float dist){
  return intensity/(1.0+dist*attenuation);
 }
 float light2(float intensity,float attenuation,float dist){
  return intensity/(1.0+dist*dist*attenuation);
 }
 vec4 draw(vec2 uv){
  float len=length(uv);
  float invLen=len>0.0?1.0/len:0.0;
  float pulse=sin(time*1.35)*.012*ambientMotion;
  float energy=pow(audioLevel,.78);
  float reactiveScale=1.0+energy*.14;
  uv/=reactiveScale;
  len=length(uv);invLen=len>0.0?1.0/len:0.0;
  float noiseFlow=mix(time*.35,flowTime,.78);
  float n0=snoise3(vec3(uv*(noiseScale+energy*.28),noiseFlow))*.5+.5;
  float deformation=(n0-.5)*energy*.16;
  float r0=mix(mix(innerRadius+pulse,1.0,.4),mix(innerRadius+pulse,1.0,.6),n0)+deformation;
  float d0=distance(uv,(r0*invLen)*uv);
  float v0=light1(1.0+energy*.8,mix(10.0,5.8,energy),d0);
  v0*=1.0-smoothstep(r0,r0*(1.05+energy*.035),len);
  float cl=cos(atan(uv.y,uv.x)+flowTime*1.7)*.5+.5;
  float a=flowTime*-.9;
  vec2 pos=vec2(cos(a),sin(a))*r0;
  float d=distance(uv,pos);
  float v1=light2(1.5+energy*1.1,5.0,d);
  v1*=light1(1.0,mix(50.0,25.0,energy),d0);
  float v2=1.0-smoothstep(mix(innerRadius,1.0,n0*.5),1.0,len);
  float v3=smoothstep(innerRadius,mix(innerRadius,1.0,.5),len);
  // The requested preforest three-stop palette replaces Goldie's hue palette.
  vec3 col=mix(baseColor1,baseColor2,cl);
  col=mix(baseColor3,col,v0);
  col=(col+v1)*v2*v3*(1.0+energy*.18);
  return extractAlpha(clamp(col,0.0,1.0));
 }
 void main(){
  vec2 uv=(vUv*resolution-resolution*.5)/min(resolution.x,resolution.y)*2.0;
  float c=cos(rotation),s=sin(rotation);
  uv=vec2(c*uv.x-s*uv.y,s*uv.x+c*uv.y);
  vec4 col=draw(uv);
  gl_FragColor=vec4(col.rgb*col.a,col.a);
 }
 `;
 let detachObserver=null;
 function attach(host){
  if(mounted.has(host)||!host.isConnected)return;
  const events=new AbortController(),options={signal:events.signal,passive:true};
  const canvas=document.createElement('canvas');canvas.className='g5-voice-orb-canvas';canvas.setAttribute('aria-hidden','true');canvas.setAttribute('role','presentation');
  const originalReady=host.getAttribute('data-g5-orb-ready');host.removeAttribute('data-g5-orb-ready');host.prepend(canvas);
  let gl=null,gpu=null,dead=false,lost=false,failed=false,suspended=false,onscreen=false,shown=false;
  let frame=0,last=0,lastDraw=0,width=0,height=0,clock=0,flow=0,rot=0,level=0;
  let ancestorNodes=[];
  function readLevel(){
   try{const signal=window.GetA5SpeechSignal?.read();const raw=Number(signal?.level);return signal&&signal.source!=='none'&&Number.isFinite(raw)?Math.max(0,Math.min(1,raw)):0;}catch{return 0;}
  }
  function stop(){if(frame)cancelAnimationFrame(frame);frame=0;last=0;lastDraw=0;level=0;}
  function available(){return !dead&&!lost&&!failed&&!suspended&&!!gpu&&onscreen&&shown&&!document.hidden&&host.isConnected&&width>0&&height>0;}
  function ready(value){if(value)host.dataset.g5OrbReady='true';else host.removeAttribute('data-g5-orb-ready');}
  function release(){if(!gl||!gpu){gpu=null;return;}gl.deleteBuffer(gpu.buffer);gl.deleteProgram(gpu.program);gpu=null;}
  function fail(){stop();ready(false);failed=true;release();}
  function compile(type,code){
   const shader=gl.createShader(type);if(!shader)throw new Error('Shader unavailable');
   gl.shaderSource(shader,code);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){gl.deleteShader(shader);throw new Error('Orb shader compilation failed');}
   return shader;
  }
  function initialize(){
   let vs=null,fs=null,program=null,buffer=null;
   try{
    gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false,powerPreference:'low-power'});
    if(!gl)throw new Error('WebGL unavailable');
    vs=compile(gl.VERTEX_SHADER,vertex);fs=compile(gl.FRAGMENT_SHADER,fragment);
    program=gl.createProgram();if(!program)throw new Error('Orb program unavailable');
    gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error('Orb program link failed');
    buffer=gl.createBuffer();if(!buffer)throw new Error('Orb buffer unavailable');
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    const uniforms=Object.fromEntries(['resolution','time','flowTime','rotation','audioLevel','ambientMotion'].map(name=>[name,gl.getUniformLocation(program,name)]));
    const position=gl.getAttribLocation(program,'position');if(position<0)throw new Error('Orb attribute unavailable');
    gpu={program,buffer,uniforms,position};failed=false;
    gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);
   }catch{
    if(buffer)gl?.deleteBuffer(buffer);if(program)gl?.deleteProgram(program);gpu=null;failed=true;ready(false);
   }finally{if(vs)gl?.deleteShader(vs);if(fs)gl?.deleteShader(fs);}
  }
  function measure(){
   const rect=host.getBoundingClientRect();
   if(rect.width<=0||rect.height<=0){width=0;height=0;return;}
   const dpr=Math.min(1.5,Math.max(1,window.devicePixelRatio||1));
   width=Math.max(1,Math.round(rect.width*dpr));height=Math.max(1,Math.round(rect.height*dpr));
   if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;
  }
  function draw(){if(!available())return;
   try{
    const u=gpu.uniforms;gl.viewport(0,0,width,height);gl.useProgram(gpu.program);gl.bindBuffer(gl.ARRAY_BUFFER,gpu.buffer);gl.enableVertexAttribArray(gpu.position);gl.vertexAttribPointer(gpu.position,2,gl.FLOAT,false,0,0);
    gl.uniform2f(u.resolution,width,height);gl.uniform1f(u.time,clock);gl.uniform1f(u.flowTime,flow);gl.uniform1f(u.rotation,rot);gl.uniform1f(u.audioLevel,level);gl.uniform1f(u.ambientMotion,reduce.matches?0:1);
    gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLES,0,3);
    if(host.dataset.g5OrbReady!=='true'&&gl.getError()!==gl.NO_ERROR)throw new Error('Orb draw failed');
    ready(true);
   }catch{fail();}
  }
  function schedule(){if(!frame&&available()&&!reduce.matches)frame=requestAnimationFrame(tick);}
  function tick(now){
   frame=0;if(!available()||reduce.matches)return;
   const dt=last?Math.min(.1,Math.max(0,(now-last)/1000)):1/60;last=now;
   const raw=readLevel(),duration = raw > level ? .035 : .26;
   level+=(raw-level)*(1-Math.exp(-dt/duration));
   const ambient=1;
   clock+=dt;
   rot+=dt*.23*(ambient+level*1.8);
   flow+=dt*(.42*ambient+level*2.4);
   if(!lastDraw||now-lastDraw>=32){draw();lastDraw=now;}
   schedule();
  }
  function readShown(){
   if(!host.isConnected)return false;
   for(const node of ancestorNodes){if(node.hidden||node.inert)return false;const css=getComputedStyle(node);if(css.display==='none'||css.visibility==='hidden'||css.contentVisibility==='hidden')return false;}
   return true;
  }
  function refresh(){
   if(dead)return;shown=readShown();measure();
   if(!available()){stop();return;}
   if(reduce.matches){stop();level=0;draw();}
   else schedule();
  }
  const ancestors=new MutationObserver(refresh);
  function watchAncestors(){
   ancestors.disconnect();ancestorNodes=[];
   for(let node=host;node&&node.nodeType===1;node=node.parentElement){ancestorNodes.push(node);ancestors.observe(node,{attributes:true,attributeFilter:['hidden','inert','style','class','data-state']});}
  }
  const resize=new ResizeObserver(refresh);resize.observe(host);
  const intersection=new IntersectionObserver(entries=>{onscreen=entries[0].isIntersecting;refresh();});intersection.observe(host);
  canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();lost=true;gpu=null;stop();ready(false);},{signal:events.signal});
  canvas.addEventListener('webglcontextrestored',()=>{if(dead)return;lost=false;failed=false;initialize();refresh();},options);
  document.addEventListener('visibilitychange',refresh,options);reduce.addEventListener('change',refresh,options);window.addEventListener('resize',refresh,options);window.addEventListener('hashchange',refresh,options);
  window.addEventListener('pagehide',event=>{if(event.persisted){suspended=true;stop();}else handle.destroy();},options);
  window.addEventListener('pageshow',()=>{suspended=false;refresh();},options);
  const handle={refresh,relocate(){watchAncestors();refresh();},destroy(){if(dead)return;dead=true;stop();events.abort();ancestors.disconnect();resize.disconnect();intersection.disconnect();release();canvas.remove();if(originalReady===null)host.removeAttribute('data-g5-orb-ready');else host.setAttribute('data-g5-orb-ready',originalReady);mounted.delete(host);if(!mounted.size){detachObserver?.disconnect();detachObserver=null;}}};
  mounted.set(host,handle);watchAncestors();initialize();refresh();
  if(!detachObserver){detachObserver=new MutationObserver(()=>{for(const [node,instance]of mounted){if(!node.isConnected)instance.destroy();else instance.relocate();}});detachObserver.observe(document.documentElement,{childList:true,subtree:true});}
 }
 function mount(root=document){if(root.matches?.(selector))attach(root);root.querySelectorAll(selector).forEach(attach);}
 function destroyAll(){for(const instance of [...mounted.values()])instance.destroy();}
 window.GetA5VoiceOrb=Object.freeze({mount,destroyAll});mount();
})();
