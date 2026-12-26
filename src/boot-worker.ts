export const BOOT_WORKER = { timeoutMs: 12000 } as const;

export async function runBootWorker<T>(
  worker: Pick<Worker, 'onmessage' | 'onerror' | 'onmessageerror' | 'postMessage' | 'terminate'>,
  request: unknown,
  transfer: Transferable[] = [],
  timeoutMs: number = BOOT_WORKER.timeoutMs,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Startup worker timed out')), timeoutMs);
      worker.onerror = (event) => {
        event.preventDefault();
        reject(new Error(event.message || 'Startup worker failed'));
      };
      worker.onmessageerror = () => reject(new Error('Startup transfer failed'));
      worker.onmessage = (event: MessageEvent<T>) => resolve(event.data);
      worker.postMessage(request, transfer);
    });
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}
