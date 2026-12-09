export const PIXEL_STRIPE = `float stripeCoverage(float distanceToCentre, float halfWidth, float pixelWidth) {
  float footprint = max(pixelWidth, 0.00001);
  float low = max(distanceToCentre - footprint * 0.5, -halfWidth);
  float high = min(distanceToCentre + footprint * 0.5, halfWidth);
  return clamp((high - low) / footprint, 0.0, 1.0);
}`;
