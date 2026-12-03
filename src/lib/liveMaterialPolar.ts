
export const SEAMLESS_POLAR_GLSL = `
float seamlessAngularWave(float angle, float frequency, float phase, float minimumCycles) {
  float cycles = max(minimumCycles, floor(abs(frequency) + 0.5));
  return sin(angle * cycles + phase);
}

float seamlessAngularWarp(float angle, float phase) {
  return sin(angle + phase) * 0.34 + sin(angle * 2.0 - phase * 0.625) * 0.08;
}
`;
