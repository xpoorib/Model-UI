import { Injectable, PayloadTooLargeException, UnsupportedMediaTypeException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  ALLOWED_ATTACHMENT_MIME,
  LIMITS,
} from '@model-ui/shared';
import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';

@Injectable()
export class FilesService {
  constructor(
    private readonly storage: StorageService,
    private readonly prisma: PrismaService,
  ) {}

  async upload(
    userId: string,
    file: { originalname: string; buffer: Buffer; mimetype: string; size: number },
  ) {
    if (file.size > LIMITS.maxFileSizeBytes) {
      throw new PayloadTooLargeException({
        code: 'FILE_TOO_LARGE',
        message: `Files must be ${Math.floor(LIMITS.maxFileSizeBytes / 1024 / 1024)} MB or smaller`,
      });
    }
    const mime = normalizeMime(file.mimetype, file.originalname);
    if (!(ALLOWED_ATTACHMENT_MIME as readonly string[]).includes(mime)) {
      throw new UnsupportedMediaTypeException({
        code: 'UNSUPPORTED_TYPE',
        message: 'Supported types: images (png/jpeg/gif/webp), PDF, text, markdown, CSV, JSON, code files',
      });
    }

    const checksum = createHash('sha256').update(file.buffer).digest('hex');
    const id = undefined; // cuid assigned by DB layer below
    const fileName = sanitizeFileName(file.originalname);
    const storageKey = `uploads/${userId}/${Date.now()}-${randomId()}-${fileName}`;

    const stored = await this.storage.put(storageKey, file.buffer);
    const record = await this.prisma.uploadedFile.create({
      data: {
        uploaderId: userId,
        storageKey: stored.storageKey,
        fileName,
        fileSize: stored.size,
        mimeType: mime,
        checksum,
      },
    });
    void id;
    return {
      id: record.id,
      fileName: record.fileName,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
      fileUrl: `/api/files/${record.id}`,
    };
  }

  /** Streams a stored file after verifying the requester owns it. */
  async getForUser(userId: string, fileId: string) {
    const record = await this.prisma.uploadedFile.findUnique({ where: { id: fileId } });
    if (!record) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'File not found' });
    }
    if (record.uploaderId !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You do not have access to this file' });
    }
    const obj = await this.storage.get(record.storageKey);
    return { record, stream: obj.stream };
  }

  async deleteForUser(userId: string, fileId: string): Promise<void> {
    const record = await this.prisma.uploadedFile.findUnique({ where: { id: fileId } });
    if (!record) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'File not found' });
    }
    if (record.uploaderId !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You do not have access to this file' });
    }
    const attached = await this.prisma.messageAttachment.count({ where: { fileId } });
    if (attached > 0) {
      throw new NotFoundException({
        code: 'FILE_IN_USE',
        message: 'This file is attached to a message and cannot be deleted',
      });
    }
    await this.storage.delete(record.storageKey);
    await this.prisma.uploadedFile.delete({ where: { id: fileId } });
  }
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 180) || 'file';
}

function randomId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** Sniff text-ish uploads that arrive as application/octet-stream. */
function normalizeMime(mime: string, fileName: string): string {
  if (mime !== 'application/octet-stream') return mime;
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    txt: 'text/plain',
    md: 'text/markdown',
    markdown: 'text/markdown',
    csv: 'text/csv',
    json: 'application/json',
    py: 'text/x-python',
    ts: 'application/typescript',
    tsx: 'application/typescript',
    js: 'text/javascript',
    mjs: 'text/javascript',
    yml: 'application/x-yaml',
    yaml: 'application/x-yaml',
    xml: 'application/xml',
    html: 'text/html',
    htm: 'text/html',
  };
  return map[ext] ?? mime;
}
