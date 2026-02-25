import { PassThrough } from "stream";

export type Magic =
  | { ok: true; type: "jpeg" | "png"; ext: "jpg" | "png" }
  | { ok: false; reason: string };

export async function sniffMagic(
  stream: NodeJS.ReadableStream,
  peekBytes = 4100,
): Promise<{ magic: Magic; stream: NodeJS.ReadableStream }> {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  let total = 0;
  let decided = false;

  return new Promise((resolve, reject) => {
    const onErr = (e: any) => reject(e);

    const onData = (buf: Buffer) => {
      // mirror everything
      out.write(buf);

      // peek only until peekBytes
      if (!decided && total < peekBytes) {
        const need = Math.min(buf.length, peekBytes - total);
        chunks.push(buf.subarray(0, need));
        total += need;

        const head = Buffer.concat(chunks);

        const isJpeg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
        const isPng =
          head.length >= 8 &&
          head[0] === 0x89 &&
          head[1] === 0x50 &&
          head[2] === 0x4e &&
          head[3] === 0x47 &&
          head[4] === 0x0d &&
          head[5] === 0x0a &&
          head[6] === 0x1a &&
          head[7] === 0x0a;

        if (isJpeg || isPng) {
          decided = true;
          cleanup();
          // continue piping remaining bytes directly
          stream.pipe(out, { end: true });
          resolve({
            magic: isJpeg ? { ok: true, type: "jpeg", ext: "jpg" } : { ok: true, type: "png", ext: "png" },
            stream: out,
          });
          return;
        }

        if (total >= peekBytes) {
          decided = true;
          cleanup();
          out.end();
          resolve({ magic: { ok: false, reason: "UNKNOWN_SIGNATURE" }, stream: out });
          return;
        }
      }
    };

    const onEnd = () => out.end();

    const cleanup = () => {
      stream.off("data", onData);
      stream.off("error", onErr);
      stream.off("end", onEnd);
    };

    stream.on("data", onData);
    stream.on("error", onErr);
    stream.on("end", onEnd);
  });
}
