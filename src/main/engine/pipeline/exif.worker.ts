import { parentPort } from 'node:worker_threads';
import { writeExifDescription, type ExifPayload } from './exif.js';

type WorkerMessage = { filePath: string; payload: ExifPayload };

parentPort?.on('message', (msg: WorkerMessage) => {
  try {
    writeExifDescription(msg.filePath, msg.payload);
    parentPort?.postMessage({ ok: true });
  } catch (error) {
    parentPort?.postMessage({ ok: false, message: (error as Error).message });
  }
});
