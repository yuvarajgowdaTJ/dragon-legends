import * as THREE from 'three';
export function createSky(scene){
  scene.fog=new THREE.Fog('#c9a3c4',105,640); // V7.1 distant scenery stays visible longer
  const time={value:0},sunDir=new THREE.Vector3(.45,.3,-.84).normalize();
  const dome=new THREE.Mesh(new THREE.SphereGeometry(800,32,24),new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{time,sunDir:{value:sunDir},horizon:{value:new THREE.Color('#f6c9a8')},zenith:{value:new THREE.Color('#4a7fd4')},cloudTint:{value:new THREE.Color('#ffffff')},starF:{value:0},glowF:{value:.25}},
    vertexShader:'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`uniform float time;uniform vec3 sunDir;uniform vec3 horizon;uniform vec3 zenith;uniform vec3 cloudTint;uniform float starF;uniform float glowF;varying vec3 d;
    float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
    void main(){vec3 v=normalize(d);float y=max(v.y,0.),s=max(dot(v,sunDir),0.);
      vec3 c=mix(horizon,zenith,smoothstep(0.,.55,y));
      float moon=max(dot(v,normalize(vec3(-sunDir.x,max(.35,-sunDir.y),.42))),0.);
      c+=vec3(1.,.42,.15)*(pow(s,6.)*.45*(1.-y))*(1.-starF)+vec3(1.,.8,.5)*(pow(s,900.)*4.+pow(s,60.)*.35)*(1.-starF*.9);
      c+=vec3(.75,.85,1.)*(pow(moon,700.)*2.2+pow(moon,40.)*.18)*starF;
      vec3 sp=floor(v*220.);float star=step(.9985,h(sp.xy+sp.z*17.))*starF*smoothstep(.03,.25,y);
      c+=vec3(.9,.95,1.)*star*(.6+.4*sin(time*2.+h(sp.xy)*40.));
      vec2 p=v.xz/(y+.18)*1.6+vec2(time*.008,0);float a=0.,w=.5;for(int i=0;i<5;i++){a+=w*n(p);p*=2.1;w*=.5;}
      float cl=smoothstep(.48,.78,a)*smoothstep(0.,.12,y);
      c=mix(c,cloudTint*(.55+.45*smoothstep(.55,.8,a)+s*.25),cl*.8);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`}));
  scene.add(dome,new THREE.HemisphereLight('#cfe0ff','#72854e',1.6));
  // Ambient floor: shadowed sides / tree undersides never go pure black,
  // even at dusk when atmosphere.js dims sun + hemisphere.
  scene.add(new THREE.AmbientLight('#ffe9d6',.5));
  // Cool fill from the opposite side so the hero and foliage stay readable
  // against the sunset key light. Atmosphere must not drive this light.
  const fill=new THREE.DirectionalLight('#bcd6ff',.72);fill.userData.noAtmosphere=true;scene.add(fill,fill.target);
  const sun=new THREE.DirectionalLight('#ffd09a',2.7);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.radius=4;
  Object.assign(sun.shadow.camera,{left:-58,right:58,top:58,bottom:-58,far:220});sun.shadow.bias=-.0004;sun.shadow.normalBias=.05;
  scene.add(sun,sun.target);
  // key light comes from the side so the views from spawn stay lit.
  // Stage 12: shadow anchor snaps to a 0.25 grid (sun + target move
  // together, direction unchanged) to stop shadow-edge shimmer, and
  // the sun is exposed so adaptive quality can resize the shadow map.
  const update=(t,p)=>{time.value=t;
    const sx=Math.round(p.x*4)/4,sz=Math.round(p.z*4)/4;
    sun.position.set(sx+40,p.y+42,sz+25);sun.target.position.set(sx,p.y,sz);
    fill.position.set(p.x-38,p.y+26,p.z-30);fill.target.position.copy(p)};
  update.sun=sun;
  return update;
}
