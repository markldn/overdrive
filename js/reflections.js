import * as THREE from 'three';

// Share the city's instance buffers. Only opaque silhouettes and emissive
// details enter this pass, so neither the car nor its reflection can recurse.
export function cityReflections(renderer, world, car, size) {
  if (!world || !car || !size) return;
  const {sky, batches} = world.probe;
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(sky.geometry,sky.material);
  dome.frustumCulled = false;
  scene.add(dome);
  for (const [sources, tint, windows] of batches) {
    const mat = new THREE.MeshBasicMaterial({color:new THREE.Color().setScalar(tint)});
    if (windows) {
      mat.onBeforeCompile = shader => {
        shader.vertexShader = 'varying vec3 cityP;\n'+shader.vertexShader.replace('#include <project_vertex>',
          'cityP=(instanceMatrix*vec4(position,1.)).xyz;\n#include <project_vertex>');
        shader.fragmentShader = 'varying vec3 cityP;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          vec2 uv=fract(vec2((cityP.x+cityP.z)/2.5,cityP.y/3.5));
          float pane=step(.24,uv.x)*step(.32,uv.y);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.11,.145,.18),pane*.8);`);
      };
    }
    for (const src of sources) {
      const m = new THREE.InstancedMesh(src.geometry,mat,0);
      m.count = src.count;
      m.instanceMatrix = src.instanceMatrix;
      m.instanceColor = src.instanceColor;
      m.boundingSphere = src.boundingSphere;
      scene.add(m);
    }
  }
  const road = new THREE.Mesh(new THREE.CircleGeometry(160,32),
    new THREE.MeshBasicMaterial({color:0x302e30}));
  scene.add(road);
  const target = new THREE.WebGLCubeRenderTarget(size,{type:THREE.HalfFloatType,
    generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
  const probe = new THREE.CubeCamera(.1,160,target);
  const strength = {value:0};
  car.v.reflective.forEach((mat,i)=>{
    const original = mat.onBeforeCompile;
    mat.customProgramCacheKey = ()=>'cityReflection'+i;
    mat.onBeforeCompile = function(sh,r) {
      original.call(this,sh,r);
      sh.uniforms.cityMap = {value:target.texture};
      sh.uniforms.cityWeight = strength;
      sh.fragmentShader = 'uniform samplerCube cityMap; uniform float cityWeight;\n'+
        sh.fragmentShader.replace('#include <opaque_fragment>',`
          vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
          float grazing=pow(1.-clamp(dot(normal,geometryViewDir),0.,1.),3.);
          ${i ? `if(gl_FrontFacing) outgoingLight+=textureLod(cityMap,ray,.65).rgb*cityWeight*(.09+.45*grazing);`
              : `vec3 city=textureLod(cityMap,ray,1.05+wear*2.).rgb;
                 outgoingLight=mix(outgoingLight,city*diffuseColor.rgb*.76+reflectedLight.directSpecular,
                   cityWeight*(.67+.19*grazing)*(1.-wear));`}
          #include <opaque_fragment>`);
    };
  });
  let last;
  return (time,camera)=>{
    const root=car.mesh;
    const distance=camera.position.distanceTo(root.position);
    strength.value=1-THREE.MathUtils.smoothstep(distance,35,65);
    if (!strength.value || last===time) return;
    road.position.copy(root.position);
    road.quaternion.copy(root.quaternion);
    road.rotateX(-Math.PI/2);
    probe.position.copy(root.position);
    probe.position.y+=.91;
    dome.position.copy(probe.position);
    probe.update(renderer,scene);
    last=time;
  };
}
