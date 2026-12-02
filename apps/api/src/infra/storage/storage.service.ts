import { createReadStream } from 'fs';
import { mkdir, stat, unlink, writeFile } from 'fs/promises';
import { dirname, join, resolve } from 'path';
import { Injectable, Logger } from '@nestjs/common';
import { buildConfig } from '../../config/configuration';
import { loadEnv } from '../../config/env';

export interface StoredObject {
  storageKey: string;
  size: number;
}

export interface ObjectStream {
  stream: NodeJS.ReadableStream;
  size: number;
}

/**
 * File storage abstraction. `local` writes to a data directory (development,
 * single-node deployments); `s3` targets any S3-compatible API — AWS S3,
 * Cloudflare R2, or MinIO — chosen by configuration.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly cfg = buildConfig(loadEnv());
  private s3: import('@aws-sdk/client-s3').S3Client | null = null;

  get driver(): 'local' | 's3' {
    return this.cfg.env.FILE_STORAGE_DRIVER;
  }

  private async getS3(): Promise<import('@aws-sdk/client-s3').S3Client> {
    if (this.s3) return this.s3;
    const { S3Client } = await import('@aws-sdk/client-s3');
    const env = this.cfg.env;
    this.s3 = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID ?? '',
        secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '',
      },
    });
    return this.s3;
  }

  async put(key: string, data: Buffer): Promise<StoredObject> {
    if (this.driver === 's3') {
      const client = await this.getS3();
      const { PutObjectCommand } = await import('@aws-sdk/client-s3');
      await client.send(
        new PutObjectCommand({
          Bucket: this.cfg.env.S3_BUCKET,
          Key: key,
          Body: data,
          ContentLength: data.length,
        }),
      );
      return { storageKey: key, size: data.length };
    }
    const path = this.localPath(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
    return { storageKey: key, size: data.length };
  }

  async get(key: string): Promise<ObjectStream> {
    if (this.driver === 's3') {
      const client = await this.getS3();
      const { GetObjectCommand } = await import('@aws-sdk/client-s3');
      const res = await client.send(
        new GetObjectCommand({ Bucket: this.cfg.env.S3_BUCKET, Key: key }),
      );
      const body = res.Body as unknown as NodeJS.ReadableStream;
      return { stream: body, size: res.ContentLength ?? 0 };
    }
    const path = this.localPath(key);
    const s = await stat(path);
    return { stream: createReadStream(path), size: s.size };
  }

  async delete(key: string): Promise<void> {
    if (this.driver === 's3') {
      const client = await this.getS3();
      const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
      await client.send(new DeleteObjectCommand({ Bucket: this.cfg.env.S3_BUCKET, Key: key }));
      return;
    }
    await unlink(this.localPath(key)).catch(() => undefined);
  }

  private localPath(key: string): string {
    const base = resolve(this.cfg.env.FILE_STORAGE_LOCAL_DIR);
    const path = resolve(base, key);
    // Prevent path traversal: resolved key must stay inside the base dir.
    if (!path.startsWith(base + '/') && path !== base) {
      throw new Error('Invalid storage key');
    }
    return join(path);
  }
}
