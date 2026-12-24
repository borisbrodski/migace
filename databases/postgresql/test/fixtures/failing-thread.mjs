// A thread that fails at the first thing it is asked, as a thread of databases would with a defect of its own.
import { parentPort } from 'node:worker_threads';

parentPort.on('message', () => {
    throw new Error('the thread has a defect');
});
