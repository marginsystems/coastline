export function motionSpring(initial = 0) {
  let position = initial, velocity = 0;
  return {
    get value() { return position; },
    reset(value = initial) {
      position = value;
      velocity = 0;
    },
    kick(speed: number) {
      velocity += speed;
    },
    step(target: number, hz: number, damping: number, dt: number): number {
      const w = 2 * Math.PI * hz, decay = damping * w;
      const frequency = Math.sqrt(Math.max(0, w * w - decay * decay));
      const envelope = Math.exp(-decay * dt), cos = Math.cos(frequency * dt);
      const sinOverFrequency = frequency > 0 ? Math.sin(frequency * dt) / frequency : dt;
      const error = position - target;
      position = target + envelope * (error * cos + (velocity + decay * error) * sinOverFrequency);
      velocity = envelope * (velocity * cos - (decay * velocity + w * w * error) * sinOverFrequency);
      return position;
    },
  };
}
