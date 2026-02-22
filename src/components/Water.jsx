import { useControls } from "leva";
import { Color, FloatType, MeshDepthMaterial, NoBlending, RGBADepthPacking } from "three";
import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { useFBO } from "@react-three/drei";
import { useRef } from "react";

const depthMaterial = new MeshDepthMaterial()
depthMaterial.depthPacking = RGBADepthPacking
depthMaterial.blending = NoBlending

// Classic Perlin-style "improved" noise implementation
// Credit: https://github.com/ashima/webgl-noise
const pnoise2GLSL = `
vec4 permute(vec4 x) {
  return mod(((x*34.0)+1.0)*x, 289.0);
}
vec2 fade(vec2 t) {
  return t*t*t*(t*(t*6.0-15.0)+10.0);
}

// 2D Perlin noise
float pnoise(vec2 P, vec2 rep) {
  vec2 Pi = mod(floor(P), rep); // Integer part, modulated by period
  vec2 Pf = fract(P); // Fractional part
  vec4 ix = vec4(Pi.x, Pi.x+1.0, Pi.x, Pi.x+1.0);
  vec4 iy = vec4(Pi.y, Pi.y, Pi.y+1.0, Pi.y+1.0);
  vec4 fx = vec4(Pf.x, Pf.x-1.0, Pf.x, Pf.x-1.0);
  vec4 fy = vec4(Pf.y, Pf.y, Pf.y-1.0, Pf.y-1.0);

  vec4 i = permute(permute(ix) + iy);

  vec4 gx = fract(i/41.0) * 2.0 - 1.0;
  vec4 gy = abs(gx) - 0.5;
  vec4 tx = floor(gx + 0.5);
  gx = gx - tx;

  vec2 g00 = vec2(gx.x,gy.x);
  vec2 g10 = vec2(gx.y,gy.y);
  vec2 g01 = vec2(gx.z,gy.z);
  vec2 g11 = vec2(gx.w,gy.w);

  vec4 norm = 1.79284291400159 - 0.85373472095314 * 
    vec4(dot(g00,g00), dot(g01,g01), dot(g10,g10), dot(g11,g11));
  g00 *= norm.x;
  g01 *= norm.y;
  g10 *= norm.z;
  g11 *= norm.w;

  float n00 = dot(g00, vec2(fx.x, fy.x));
  float n10 = dot(g10, vec2(fx.y, fy.y));
  float n01 = dot(g01, vec2(fx.z, fy.z));
  float n11 = dot(g11, vec2(fx.w, fy.w));

  vec2 fade_xy = fade(Pf);
  vec2 n_x = mix(vec2(n00, n01), vec2(n10, n11), fade_xy.x);
  float n_xy = mix(n_x.x, n_x.y, fade_xy.y);
  return 2.3 * n_xy;
}
`;

export const Water = ({ ...props }) => {
  const { waterColor, waterOpacity } = useControls({
    waterOpacity: { value: 0.8, min: 0.0, max: 1.0 },
    waterColor: "#87CEEB",
  });

  const uniforms = useMemo(() => ({
    uColor: { value: new Color(waterColor) },
    uOpacity: { value: waterOpacity },
    uTime: { value: 0.0 },
    uSpeed: { value: 0.5 },
    uFoamTop: { value: 0.7 },
    uFoam: { value: 0.4 },
    uRes: { value: [0.0, 0.0] },
    uNear: { value: 0.0 },
    uFar: { value: 0.0 },
    uDepth: { value: null },
    uMaxDepth: { value: 1.0 },
  }), []);

  const renderTarget = useFBO({
    type: FloatType,
    depth: true
  })

  const waterRef = useRef()

  useFrame(({ clock, gl, scene, camera }) => {

    waterRef.current.visible = false;
    gl.setRenderTarget(renderTarget)
    scene.overrideMaterial = depthMaterial;
    gl.render(scene, camera);


    scene.overrideMaterial = null;
    waterRef.current.visible = true;
    gl.setRenderTarget(null)

    uniforms.uColor.value.set(waterColor);
    uniforms.uOpacity.value = waterOpacity;
    uniforms.uTime.value = clock.getElapsedTime();

    uniforms.uDepth.value = renderTarget.texture;
    const pixelRatio = gl.pixelRatio;
    uniforms.uRes.value = [window.innerWidth * pixelRatio, window.innerHeight * pixelRatio];
    uniforms.uNear.value = camera.near;
    uniforms.uFar.value = camera.far;
  })

  const vertex = `
    varying vec2 vUv;
    void main() {
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      vUv = uv;
    }
  `
  const fragment = `
    uniform vec3 uColor;
    uniform float uOpacity;
    uniform float uTime;
    uniform float uSpeed;
    uniform float uFoamTop;
    uniform float uFoam;
    uniform vec2 uRes;
    uniform float uNear;
    uniform float uFar;
    uniform sampler2D uDepth;
    uniform float uMaxDepth;
    varying vec2 vUv;

    ${pnoise2GLSL}

    #include <packing>

    float getViewZ(const in float depth){
    return perspectiveDepthToViewZ(depth, uNear, uFar);
    }

    float getDepth(const in vec2 screenPosition){
    return unpackRGBAToDepth(texture2D(uDepth, screenPosition));
    }

    void main() {
      float speed = uTime * uSpeed;

      vec2 screenUV = gl_FragCoord.xy / uRes;
      float fragLinearEyeDepth = getViewZ(gl_FragCoord.z);
      float LinearEyeDepth = getViewZ(getDepth(screenUV));

      float depth  = fragLinearEyeDepth - LinearEyeDepth;

      float noise = pnoise(vUv * 10.0, vec2(0.0));
      noise += smoothstep(uMaxDepth,0.0,depth); 

      float foamControl = 0.5 + 0.5 * sin(uTime * 0.5);

      float foamEdgeLow = mix(0.00, uFoam, foamControl); 
      float foamEdgeHigh = mix(uFoamTop, 1.0, foamControl); 

      float foam = smoothstep(foamEdgeLow, foamEdgeHigh, noise);

      vec3 iColor = uColor * 1.8;
      vec3 topColor = iColor * 2.0;

      vec3 finalColor = uColor;
      finalColor = mix(uColor, iColor, step(0.01, foam));
      finalColor = mix(finalColor, topColor, step(1.0, foam));

      gl_FragColor = vec4(finalColor, uOpacity);

      #include <tonemapping_fragment>
      #include <encodings_fragment>
    }
  `;

  return (
    <mesh {...props} ref={waterRef}>
      <planeGeometry args={[15, 32, 22, 22]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={vertex}
        fragmentShader={fragment}
        transparent
      />
    </mesh>
  );
};
