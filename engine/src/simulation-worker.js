import {parentPort, workerData} from 'node:worker_threads';
import {renderSimulation} from './simulation.js';
try { parentPort.postMessage({result:renderSimulation(workerData.song,workerData.options,workerData.output)}); }
catch(error) { parentPort.postMessage({error:error.message}); }
