import{C as e,S as t}from"./mat4-BL30OFHW.js";import{t as n}from"./mat4f64-E_FXCKxO.js";import{P as r}from"./TriangleTechniqueConfiguration-DQ0g0orW.js";import{k as i}from"./oitResolution.glsl-BfAZg4-3.js";import{c as a,l as o}from"./BooleanBindUniform-ChvdQsj7.js";import{l as s}from"./SnowCover.glsl-CWl-E1ZG.js";function c(e){e.fragment.include(s),l(e)}function l(n){n.fragment.include(o),n.include(a),n.fragment.uniforms.add(new r(`inverseViewMatrix`,({camera:n})=>t(u,e(u,n.viewMatrix,n.center)))).code.add(i`vec3 calculateUVZShadowAndPixelPosFromDepth(
in vec2 _uv,
ivec2 shadowMapSize,
in sampler2D _depthMap,
out vec4 currentPixelPos
) {
float depth = depthFromTexture(_depthMap, _uv);
if (depth >= 1.0 || depth <= 0.0) {
return invalidShadowmapUVZ;
}
float currentPixelDepth = linearizeDepth(depth);
currentPixelPos = vec4(reconstructPosition(gl_FragCoord.xy, currentPixelDepth), 1.0);
vec4 worldSpacePos = inverseViewMatrix * currentPixelPos;
float linearDepth = -currentPixelDepth;
return calculateUVZShadow(worldSpacePos.xyz, linearDepth, shadowMapSize);
}
vec3 calculateUVZShadowFromDepth(
in vec2 _uv,
ivec2 shadowMapSize,
in sampler2D _depthMap
) {
vec4 currentPixelPos;
return calculateUVZShadowAndPixelPosFromDepth(_uv, shadowMapSize, _depthMap, currentPixelPos);
}`)}var u=n();export{c as t};