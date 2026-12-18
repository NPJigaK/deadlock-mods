// SPDX-License-Identifier: MPL-2.0
// The model and its verification marker share one expiring OPFS bucket.
export const modelBucket = 'build-translator-model';
export const inactivityMs = 30 * 24 * 60 * 60 * 1000;

const missing = error => error.name === 'NotFoundError';
async function read(root, name) {
    try { return await (await root.getFileHandle(name)).getFile(); }
    catch (error) { if (!missing(error)) throw error; return null; }
}

async function remove(root, name) {
    try { await root.removeEntry(name); }
    catch (error) { if (!missing(error)) throw error; }
}

async function streamToFile(root, name, stream, signal) {
    signal.throwIfAborted();
    const handle = await root.getFileHandle(name,{create:true});
    const writer = await handle.createWritable();
    await stream.pipeTo(writer,{signal});
    return handle.getFile();
}

// Yield during hashing so permission revocation can be processed even when
// OPFS reads resolve entirely in microtasks in the embedded browser.
async function modelDigest(file, newHasher, signal, permitted) {
    const sha = await newHasher();
    sha.init();
    const reader = file.stream().getReader();
    const {port1,port2} = new MessageChannel();
    let until = performance.now() + 16;
    try {
        for (;;) {
            const {done,value} = await reader.read();
            signal.throwIfAborted();
            if (done) break;
            const chunk = 1024 * 1024;
            for (let i = 0; i < value.length; i += chunk) {
                sha.update(value.subarray(i,i+chunk));
                if (performance.now() < until) continue;
                await new Promise(resolve => {
                    port1.onmessage = resolve;
                    port2.postMessage(0);
                });
                permitted();
                until = performance.now() + 16;
            }
        }
        permitted();
        return sha.digest();
    } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
    } finally {
        port1.close();
        port2.close();
        reader.releaseLock();
    }
}

export async function openModelStorage(buckets = navigator.storageBuckets, now = Date.now) {
    if (!buckets) throw Error('Model storage unavailable');
    const bucket = await buckets.open(modelBucket);
    async function renew() {
        const expires = now() + inactivityMs;
        await bucket.setExpires(expires);
        if (await bucket.expires() !== expires) throw Error('Model storage expiration unavailable');
    }
    await renew();
    return {bucket,root:await bucket.getDirectory(),renew};
}

export async function verifiedModel(storage, spec, url, {signal,permitted,phase,retainedOnly = false,
    fetchModel = fetch,newHasher = () => globalThis.hashwasm.createSHA256()} ) {
    const {root,bucket} = storage;
    const name = spec.sha256 + '.gguf';
    const marker = spec.sha256 + '.verified';
    permitted();
    let existing = await read(root,name);
    const proof = await read(root,marker);
    permitted();
    if (existing?.size === spec.bytes && existing.lastModified && proof?.size <= 128 &&
            await proof.text() === String(existing.lastModified)) {
        permitted();
        return existing;
    }
    // Recovery after a failed worker may only reuse the same verified model.
    if (retainedOnly) throw Error('Verified model no longer available');
    if (existing?.size === spec.bytes) {
        phase('verify');
        if (await modelDigest(existing,newHasher,signal,permitted) === spec.sha256) {
            await streamToFile(root,marker,new Blob([String(existing.lastModified)]).stream(),signal);
            permitted();
            return existing;
        }
    }
    permitted();
    await remove(root,marker);
    await remove(root,name);
    const {quota,usage} = await bucket.estimate();
    permitted();
    if (!Number.isFinite(quota-usage) || quota-usage < spec.bytes) throw Error('Missing model space');
    phase('download',{done:0,total:spec.bytes});
    const response = await fetchModel(url,{signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    permitted();
    if (!response.ok || !response.body) throw Error('Model download');
    let bytes = 0, last = 0;
    const counted = response.body.pipeThrough(new TransformStream({
        transform(block,controller) {
            permitted();
            bytes += block.byteLength;
            if (bytes > spec.bytes) throw Error('Model oversize');
            if (bytes - last >= 128 * 1048576) {
                last = bytes;
                phase('download',{done:bytes,total:spec.bytes});
            }
            controller.enqueue(block);
        },
    }));
    existing = await streamToFile(root,name,counted,signal);
    permitted();
    phase('verify');
    if (bytes !== spec.bytes || existing.size !== spec.bytes ||
            await modelDigest(existing,newHasher,signal,permitted) !== spec.sha256) {
        await remove(root,name);
        throw Error('Model integrity');
    }
    await streamToFile(root,marker,new Blob([String(existing.lastModified)]).stream(),signal);
    permitted();
    return existing;
}
