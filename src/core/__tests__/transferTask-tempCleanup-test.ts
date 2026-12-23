import { Readable } from 'stream';
import TransferTask, { TransferDirection } from '../transferTask';
import { FileType } from '../fs';

function makeTask(targetFs: any, transferOption: Record<string, any>) {
  const srcFs = {
    get: async () => {
      const stream = Readable.from([Buffer.from('hello')]);
      stream.on('error', () => undefined);
      return stream;
    },
    supportsParallelTransfer: () => false,
    getToFile: async () => undefined,
  };
  return new TransferTask(
    { fsPath: '/local/a.txt', fileSystem: srcFs as any },
    { fsPath: '/remote/a.txt', fileSystem: targetFs as any },
    {
      fileType: FileType.File,
      transferDirection: TransferDirection.LOCAL_TO_REMOTE,
      transferOption: { size: 5, ...transferOption } as any,
    }
  );
}

describe('TransferTask temp file cleanup', () => {
  it('removes the .new temp file when the stream upload fails', async () => {
    const unlinked: string[] = [];
    const targetFs = {
      open: async () => ({}),
      close: async () => undefined,
      put: async () => {
        throw new Error('connection reset');
      },
      unlink: async (p: string) => {
        unlinked.push(p);
      },
      supportsParallelTransfer: () => false,
    };

    await expect(
      makeTask(targetFs, { useTempFile: true, transferMode: 'stream' }).run()
    ).rejects.toThrow('connection reset');
    expect(unlinked).toHaveLength(1);
    expect(unlinked[0]).toMatch(/^\/remote\/a\.txt\.\d+\.new$/);
  });

  it('removes the .new temp file when the parallel upload fails', async () => {
    const unlinked: string[] = [];
    const targetFs = {
      open: async () => ({}),
      close: async () => undefined,
      supportsParallelTransfer: () => true,
      putFromFile: async () => {
        throw new Error('connection reset');
      },
      put: async () => {
        throw new Error('connection reset');
      },
      unlink: async (p: string) => {
        unlinked.push(p);
      },
    };

    // First attempt fails on the parallel path and falls back to stream, which
    // also fails; both attempts must clean up their .new temp file.
    await expect(
      makeTask(targetFs, { useTempFile: true, transferMode: 'parallel' }).run()
    ).rejects.toThrow('connection reset');
    expect(unlinked).toHaveLength(2);
    expect(unlinked[0]).toBe(unlinked[1]);
    expect(unlinked[0]).toMatch(/^\/remote\/a\.txt\.\d+\.new$/);
  });

  it('uses distinct temp names for different tasks targeting the same file', async () => {
    const unlinked: string[] = [];
    const targetFs = {
      open: async () => ({}),
      close: async () => undefined,
      put: async () => {
        throw new Error('connection reset');
      },
      unlink: async (p: string) => {
        unlinked.push(p);
      },
      supportsParallelTransfer: () => false,
    };

    await expect(
      makeTask(targetFs, { useTempFile: true, transferMode: 'stream' }).run()
    ).rejects.toThrow('connection reset');
    await expect(
      makeTask(targetFs, { useTempFile: true, transferMode: 'stream' }).run()
    ).rejects.toThrow('connection reset');

    expect(unlinked).toHaveLength(2);
    expect(unlinked[0]).not.toBe(unlinked[1]);
  });
});
