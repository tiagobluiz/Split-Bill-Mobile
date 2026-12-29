// Photo paths are immutable. Let edits commit, but keep the old files until
// every backup that could have captured them has finished reading its photos.
const readers = new Set<Promise<void>>();

export async function protectBackupPhotos<T>(capture: () => Promise<T>) {
  let release!: () => void;
  const done = new Promise<void>((resolve) => { release = resolve; });
  readers.add(done);
  try {
    return await capture();
  } finally {
    readers.delete(done);
    release();
  }
}

export async function waitForBackupPhotos() {
  await Promise.all(readers);
}
