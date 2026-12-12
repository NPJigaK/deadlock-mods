import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [decoderPath, kind, countArg, strideArg] = process.argv.slice(2);
const { MeshoptDecoder } = await import(pathToFileURL(decoderPath).href);
const count = Number(countArg);
const stride = Number(strideArg);
const source = readFileSync(0);
const result = Buffer.alloc(count * stride);
await MeshoptDecoder.ready;
if (kind === 'vertex') {
  MeshoptDecoder.decodeVertexBuffer(result, count, stride, source);
} else if (kind === 'index') {
  MeshoptDecoder.decodeIndexBuffer(result, count, stride, source);
} else {
  throw new Error(`Unexpected mesh buffer type: ${kind}`);
}
process.stdout.write(result);
