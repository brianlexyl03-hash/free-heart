import { PassThrough } from 'node:stream';

const DEFAULT_STARTUP_TIMEOUT_MS = 15_000;

export function guardStreamStartup(source, timeoutMs = DEFAULT_STARTUP_TIMEOUT_MS) {
  const requestedTimeout = Number(timeoutMs);
  const waitMs = Number.isFinite(requestedTimeout)
    ? Math.max(1_000, Math.min(60_000, requestedTimeout))
    : DEFAULT_STARTUP_TIMEOUT_MS;

  return new Promise((resolve) => {
    let settled = false;
    const output = new PassThrough();

    const cleanup = () => {
      clearTimeout(timer);
      source.off('data', onData);
      source.off('end', onEnd);
      source.off('close', onClose);
      source.off('error', onError);
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const onPipeError = (error) => output.destroy(error);
    const onData = (chunk) => {
      if (!chunk?.length) return;
      source.pause?.();
      cleanup();
      output.write(Buffer.from(chunk));
      source.once('error', onPipeError);
      source.pipe(output);
      finish({ ok: true, stream: output });
    };
    const onEnd = () => finish({ ok: false, reason: 'empty' });
    const onClose = () => finish({ ok: false, reason: 'empty' });
    const onError = () => finish({ ok: false, reason: 'upstream_error' });
    const timer = setTimeout(() => {
      finish({ ok: false, reason: 'timeout' });
      source.destroy?.();
    }, waitMs);

    source.on('data', onData);
    source.once('end', onEnd);
    source.once('close', onClose);
    source.once('error', onError);
  });
}
