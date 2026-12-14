import * as THREE from 'three';

const TRANSFER = {
  settle: 0.13, speedLimit: 6, carry: 0.48, posCarry: 0.88, posSpeedLimit: 4, maxGap: 0.11,
  joints: /^DEF-(hips|spine|thigh|shin|shoulder|upper_arm|forearm)/,
} as const;

export function createPoseInertia(model: THREE.Object3D) {
  const samples: { joint: THREE.Bone; prior: THREE.Quaternion; delta: THREE.Quaternion; correction: THREE.Quaternion }[] = [];
  let hips: THREE.Bone | null = null;
  model.traverse(joint => {
    if (joint instanceof THREE.Bone && TRANSFER.joints.test(joint.name)) {
      if (joint.name === 'DEF-hips') hips = joint;
      samples.push({ joint, prior: joint.quaternion.clone(), delta: new THREE.Quaternion(), correction: new THREE.Quaternion() });
    }
  });
  const target = new THREE.Quaternion(), speed = new THREE.Quaternion();
  const priorPos = new THREE.Vector3(), posDelta = new THREE.Vector3(), posCorrection = new THREE.Vector3();
  const posGoal = new THREE.Vector3(), posStep = new THREE.Vector3();
  let age: number = TRANSFER.settle, valid = false, step = 0, last = '';
  return (dt: number, key: string, reset: boolean) => {
    if (reset || dt > TRANSFER.maxGap || dt <= 0) {
      valid = false;
      age = TRANSFER.settle;
      return;
    }
    const switched = valid && key !== last;
    if (switched) age = 0;
    age = Math.min(TRANSFER.settle, age + dt);
    const u = age / TRANSFER.settle;
    const hermite = (1 - u) ** 2 * (1 + 2 * u);
    const retain = hermite * TRANSFER.carry;
    for (const { joint, prior, delta, correction } of samples) {
      if (switched) {
        speed.identity().slerp(delta, Math.min(1, dt / step));
        target.copy(prior).multiply(speed);
        correction.copy(joint.quaternion).invert().multiply(target);
      }
      if (retain > 0) joint.quaternion.multiply(target.identity().slerp(correction, retain));
      if (valid) {
        speed.copy(prior).invert().multiply(joint.quaternion);
        delta.identity().rotateTowards(speed, TRANSFER.speedLimit * dt);
      } else delta.identity();
      prior.copy(joint.quaternion);
    }
    if (hips) {
      const posRetain = hermite * TRANSFER.posCarry;
      if (switched) {
        posGoal.copy(priorPos).addScaledVector(posDelta, Math.min(1, dt / step));
        posCorrection.copy(posGoal).sub(hips.position);
      }
      if (posRetain > 0) hips.position.addScaledVector(posCorrection, posRetain);
      if (valid) {
        posStep.copy(hips.position).sub(priorPos);
        const maxMove = TRANSFER.posSpeedLimit * dt;
        const len = posStep.length();
        if (len > maxMove && len > 1e-6) posStep.multiplyScalar(maxMove / len);
        posDelta.copy(posStep);
      } else posDelta.set(0, 0, 0);
      priorPos.copy(hips.position);
    }
    last = key;
    step = dt;
    valid = true;
  };
}
