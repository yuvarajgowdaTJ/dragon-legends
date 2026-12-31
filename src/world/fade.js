import * as THREE from 'three';
// player position in view space; anything between it and the camera is dithered away
export const fadeFocus={value:new THREE.Vector3()};
export function fadeable(m){
  const prev=m.onBeforeCompile,key=m.customProgramCacheKey();
  m.onBeforeCompile=(s,r)=>{prev.call(m,s,r);s.uniforms.fadeFocus=fadeFocus;
    // Own varying: MeshBasicMaterial (Zephyra's glow/eye group) has no
    // vViewPosition, so referencing it broke that material's shader
    // compile and the whole glow group — eyes included — never rendered.
    s.vertexShader='varying vec3 vFadeViewPos;\n'+s.vertexShader.replace(
      '#include <project_vertex>','#include <project_vertex>\n vFadeViewPos=mvPosition.xyz;');
    s.fragmentShader='uniform vec3 fadeFocus;\nvarying vec3 vFadeViewPos;\n'+s.fragmentShader.replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
    if(fadeFocus.z<-.5){vec3 fp=vFadeViewPos;float ft=dot(fp,fadeFocus)/dot(fadeFocus,fadeFocus);
      if(ft>0.&&ft<.86){float keep=smoothstep(1.1,2.3,length(fp-fadeFocus*ft));
        if(fract(52.983*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))>=keep*.92+.08)discard;}}`)};
  m.customProgramCacheKey=()=>key+'fade';return m;
}
