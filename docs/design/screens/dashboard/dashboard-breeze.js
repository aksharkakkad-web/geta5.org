/* Finite scroll-driven quadratic bend of the approved raster; the base stays fixed. */
(() => {
  'use strict';
  const wide = matchMedia('(min-width:1301px)');
  const reduced = matchMedia('(prefers-reduced-motion:reduce)');
  const clamp = (value,limit) => Math.max(-limit,Math.min(limit,value));
  let host = null, entries = [], observer = null, frame = 0;
  let previousY = scrollY, previousFrame = 0, impulse = 0, generation = 0;
  const allowed = () => wide.matches && !reduced.matches && !document.hidden;
  const visible = element => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
  };
  // One shared-vertex mesh per visible stem; no color-map quantization or strip overlaps.
  function createRenderer(element) {
    const image = element.querySelector('img');
    const canvas = element.querySelector('canvas');
    if (!image || !canvas) return null;
    let gl = null, program = null, vertices = null, indices = null, texture = null;
    let bendUniform = null, failed = false, lost = false;
    function reset() { canvas.hidden = true; image.style.removeProperty('visibility'); }
    function release() {
      if (gl && !lost) {
        gl.deleteBuffer(vertices); gl.deleteBuffer(indices);
        gl.deleteTexture(texture); gl.deleteProgram(program);
      }
      program = vertices = indices = texture = bendUniform = null;
    }
    function shader(type,source) {
      const result = gl.createShader(type);
      gl.shaderSource(result,source); gl.compileShader(result);
      if (!gl.getShaderParameter(result,gl.COMPILE_STATUS)) {
        gl.deleteShader(result); throw new Error('Bamboo shader unavailable');
      }
      return result;
    }
    function initialize() {
      gl = canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true,depth:false,stencil:false});
      if (!gl) throw new Error('WebGL unavailable');
      const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER,gl.HIGH_FLOAT).precision ? 'highp' : 'mediump';
      const vertex = shader(gl.VERTEX_SHADER,`
        attribute vec2 a_uv;
        uniform float u_bend;
        varying ${precision} vec2 v_uv;
        void main() {
          v_uv = a_uv;
          float height = 1.0 - a_uv.y;
          float x = (a_uv.x + 0.25 - u_bend * 0.1125 * height * height) / 1.5;
          gl_Position = vec4(x * 2.0 - 1.0,1.0 - a_uv.y * 2.0,0.0,1.0);
        }`);
      let fragment;
      try {
        fragment = shader(gl.FRAGMENT_SHADER,`
          precision ${precision} float;
          varying ${precision} vec2 v_uv;
          uniform sampler2D u_texture;
          void main() { gl_FragColor = texture2D(u_texture,v_uv); }`);
        program = gl.createProgram(); gl.attachShader(program,vertex); gl.attachShader(program,fragment); gl.linkProgram(program);
      } finally { gl.deleteShader(vertex); if (fragment) gl.deleteShader(fragment); }
      if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error('Bamboo program unavailable');
      gl.useProgram(program);
      const points = [], triangles = [], segments = 64;
      for (let row = 0; row <= segments; row++) points.push(0,row / segments,1,row / segments);
      for (let row = 0; row < segments; row++) {
        const first = row * 2;
        triangles.push(first,first + 1,first + 2,first + 1,first + 3,first + 2);
      }
      vertices = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(points),gl.STATIC_DRAW);
      indices = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(triangles),gl.STATIC_DRAW);
      const uv = gl.getAttribLocation(program,'a_uv');
      gl.enableVertexAttribArray(uv); gl.vertexAttribPointer(uv,2,gl.FLOAT,false,0,0);
      bendUniform = gl.getUniformLocation(program,'u_bend');
      texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
      gl.uniform1i(gl.getUniformLocation(program,'u_texture'),0);
      gl.clearColor(0,0,0,0);
    }
    function draw(bend) {
      if (!bend) { reset(); return; }
      if (failed || lost || !image.complete || !image.naturalWidth) return;
      try {
        if (!program) initialize();
        const dpr = Math.min(devicePixelRatio || 1,2);
        const width = Math.max(1,Math.round(element.clientWidth * 1.5 * dpr));
        const height = Math.max(1,Math.round(element.clientHeight * dpr));
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        gl.viewport(0,0,width,height); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(bendUniform,bend); gl.drawElements(gl.TRIANGLES,64 * 6,gl.UNSIGNED_SHORT,0);
        canvas.hidden = false; image.style.visibility = 'hidden';
      } catch { failed = true; reset(); release(); }
    }
    const contextLost = event => { event.preventDefault(); lost = true; reset(); release(); };
    const contextRestored = () => { lost = false; failed = false; gl = null; };
    canvas.addEventListener('webglcontextlost',contextLost);
    canvas.addEventListener('webglcontextrestored',contextRestored);
    return {draw,reset,dispose() {
      reset(); release();
      canvas.removeEventListener('webglcontextlost',contextLost);
      canvas.removeEventListener('webglcontextrestored',contextRestored);
    }};
  }
  function clearEntry(entry) {
    entry.stems.forEach(stem => { stem.bend = 0; stem.velocity = 0; stem.renderer.reset(); });
  }
  function stop() {
    cancelAnimationFrame(frame); frame = 0; previousFrame = 0; impulse = 0; previousY = scrollY;
    entries.forEach(clearEntry);
  }
  function tick(time) {
    frame = 0;
    if (!allowed()) { stop(); return; }
    const dt = previousFrame ? Math.min((time - previousFrame) / 1000,.032) : 1 / 60;
    previousFrame = time;
    const kick = impulse; impulse = 0;
    let moving = false;
    entries.forEach(entry => {
      if (!entry.visible || !entry.element.isConnected) { clearEntry(entry); return; }
      entry.stems.forEach(stem => {
        stem.velocity = clamp(stem.velocity + kick * stem.gain,26);
        stem.velocity += (-stem.spring * stem.bend - stem.damping * stem.velocity) * dt;
        stem.bend = clamp(stem.bend + stem.velocity * dt,1);
        if (Math.abs(stem.bend) < .001 && Math.abs(stem.velocity) < .01) {
          stem.bend = 0; stem.velocity = 0; stem.renderer.reset();
        } else {
          stem.renderer.draw(stem.bend);
          moving = true;
        }
      });
    });
    if (moving || impulse) frame = requestAnimationFrame(tick);
    else previousFrame = 0;
  }
  function refresh(root) {
    stop(); observer?.disconnect(); observer = null;
    entries.forEach(entry => entry.stems.forEach(stem => stem.renderer.dispose()));
    entries = []; generation++;
    host = root && typeof root.querySelectorAll === 'function' ? root : null;
    if (!host || host.isConnected === false || !allowed()) return;
    const clusters = [...(host.matches?.('.dashboard-bamboo') ? [host] : []),...host.querySelectorAll('.dashboard-bamboo')];
    entries = clusters.map((element,clusterIndex) => ({
      element, visible:visible(element),
      stems:[...element.querySelectorAll('.dashboard-bamboo-stem')].map((stem,index) => ({
        element:stem, renderer:createRenderer(stem), bend:0, velocity:0,
        gain:.75 + ((index * 3 + clusterIndex) % 5) * .08,
        spring:36 + index * 7 + clusterIndex * 3, damping:8 + index * .8
      })).filter(stem => stem.renderer)
    })).filter(entry => entry.stems.length);
    if (typeof IntersectionObserver === 'function' && entries.length) {
      const current = generation;
      const byElement = new Map(entries.map(entry => [entry.element,entry]));
      observer = new IntersectionObserver(changes => {
        if (generation !== current) return;
        changes.forEach(change => {
          const entry = byElement.get(change.target);
          if (!entry) return;
          entry.visible = change.isIntersecting;
          if (!entry.visible) clearEntry(entry);
        });
      });
      entries.forEach(entry => observer.observe(entry.element));
    }
  }
  addEventListener('scroll',() => {
    const delta = clamp(scrollY - previousY,140); previousY = scrollY;
    if (!delta || !allowed()) return;
    entries.forEach(entry => { entry.visible = entry.element.isConnected && visible(entry.element); if (!entry.visible) clearEntry(entry); });
    if (!entries.some(entry => entry.visible)) return;
    impulse = clamp(impulse + clamp(delta * .16,18),24);
    if (!frame) frame = requestAnimationFrame(tick);
  },{passive:true});
  wide.addEventListener('change',() => refresh(host));
  reduced.addEventListener('change',() => refresh(host));
  document.addEventListener('visibilitychange',() => refresh(host));
  addEventListener('pagehide',() => {
    stop(); observer?.disconnect(); observer = null;
    entries.forEach(entry => entry.stems.forEach(stem => stem.renderer.dispose()));
    entries = []; generation++;
  });
  addEventListener('pageshow',() => refresh(host));
  window.GetA5BambooBreeze = Object.freeze({refresh});
  refresh(document.getElementById('dashboard-backdrop'));
})();
