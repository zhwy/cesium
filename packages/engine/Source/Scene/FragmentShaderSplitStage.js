/**
 * Screen-space clipping runs before material evaluation. Shadow maps use
 * a different camera and must not follow the screen divider.
 * @private
 */
const FragmentShaderSplitStage = {
  id: "split",
  declarations: "uniform float czm_splitDirection;",
  beforeMain: `#ifndef SHADOW_MAP
    if (czm_splitDirection < 0.0 && gl_FragCoord.x > czm_splitPosition) discard;
    if (czm_splitDirection > 0.0 && gl_FragCoord.x < czm_splitPosition) discard;
#endif`,
  uniforms: {
    czm_splitDirection: (owner) => owner.splitDirection,
  },
};

export default FragmentShaderSplitStage;
