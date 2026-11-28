/** Image upload storage. Local disk for now; swap for object storage (S3 etc.) later. */
import type { MultipartFile } from '@fastify/multipart';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config';
import { badRequest } from './errors';

const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  webp: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
};

export async function saveImage(file: MultipartFile | undefined): Promise<string> {
  if (!file) throw badRequest('Choose an image to upload.');
  const ext = TYPES[file.mimetype];
  if (!ext) throw badRequest('Use a PNG, JPG or WebP image.');
  const buf = await file.toBuffer();
  if (file.file.truncated) throw badRequest('The image must be 2 MB or smaller.');
  if (!SIGNATURES[ext](buf)) throw badRequest('The file is not a valid image.');
  const name = `${crypto.randomUUID()}.${ext}`;
  const dir = path.resolve(config.STORAGE_DIR, 'uploads');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), buf);
  return `/uploads/${name}`;
}
