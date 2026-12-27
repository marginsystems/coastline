export const PREPARATION = {
  uniformMs: 5,
  textureMs: 10,
  stallMs: 12_000,
  pendingPolls: 16,
  submitted: 0.08,
  linked: 0.83,
  uploaded: 0.87,
} as const;

interface Program {
  getUniforms(): unknown;
}

interface Work {
  prepareLights(uniforms: unknown): void;
  uploadUntil(deadline: number): void;
  report(share: number, done: number, total: number): void;
  yieldStep(): Promise<void>;
  now(): number;
}

export function programReady(program: Program): boolean {
  const check: unknown = Reflect.get(program, 'isReady');
  return typeof check === 'function' ? Boolean(check.call(program)) : true;
}

export async function preparePrograms(programs: readonly Program[], work: Work): Promise<void> {
  const pending = [...new Set(programs)];
  const total = pending.length;
  let lastProgress = work.now();
  let synchronous = false;
  while (pending.length > 0) {
    const start = work.now();
    synchronous ||= start - lastProgress >= PREPARATION.stallMs;
    let misses = 0;
    for (let remaining = pending.length; remaining > 0; remaining--) {
      const program = pending.shift();
      if (!program) break;
      if (synchronous || programReady(program)) {
        work.prepareLights(program.getUniforms());
        lastProgress = work.now();
      } else {
        pending.push(program);
        misses++;
      }
      if (misses >= PREPARATION.pendingPolls || work.now() - start >= PREPARATION.uniformMs) break;
    }
    const until = start + PREPARATION.textureMs;
    if (work.now() < until) work.uploadUntil(until);
    const done = total - pending.length;
    work.report(done / total, done, total);
    if (pending.length > 0) await work.yieldStep();
  }
}
