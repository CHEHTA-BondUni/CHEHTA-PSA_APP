/** Minimal PNG IHDR reader for asset tests (width, height, has alpha channel). */
export const PNG = {
  size(buf: Buffer): { width: number; height: number; alpha: boolean } {
    if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
    const colorType = buf[25];
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), alpha: colorType === 6 || colorType === 4 };
  },
};
