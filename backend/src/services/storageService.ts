import fs from 'fs';
import path from 'path';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { v4 as uuidv4 } from 'uuid';
import { gravacaoPrivada, gravarPrivado } from './documentosPrivados';

const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || 'videos';
const R2_PUBLIC_URL = process.env.R2_PUBLIC_URL || '';

const r2Client = new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || ''
    }
});

function getExtensionFromMimetype(mimetype: string): string {
    const mimeMap: Record<string, string> = {
        'image/jpeg': '.jpg',
        'image/png': '.png',
        'image/gif': '.gif',
        'image/webp': '.webp',
        'image/heic': '.heic',
        'image/heif': '.heif',
        'video/mp4': '.mp4',
        'video/webm': '.webm',
        'video/quicktime': '.mov',
        'video/3gpp': '.3gp',
        'application/pdf': '.pdf'
    };
    // MediaRecorder manda sufixo de codec ("video/webm;codecs=vp9,opus")
    return mimeMap[mimetype.split(';')[0].trim().toLowerCase()] || '.bin';
}

function sanitizeFilename(filename: string): string {
    return filename
        .replace(/[^a-zA-Z0-9.-]/g, '_')
        .replace(/_{2,}/g, '_')
        .toLowerCase();
}

function withExtension(filename: string, mimetype: string): string {
    const safe = sanitizeFilename(filename || 'upload');
    return path.extname(safe) ? safe : `${safe}${getExtensionFromMimetype(mimetype)}`;
}

function hasR2Config(): boolean {
    return Boolean(
        process.env.R2_ACCOUNT_ID &&
        process.env.R2_ACCESS_KEY_ID &&
        process.env.R2_SECRET_ACCESS_KEY &&
        R2_PUBLIC_URL
    );
}

export async function saveBufferToStorage(
    buffer: Buffer,
    mimetype: string,
    folder = 'uploads',
    originalName?: string
): Promise<string> {
    const ext = getExtensionFromMimetype(mimetype);
    const filename = originalName
        ? `${Date.now()}-${uuidv4()}-${withExtension(originalName, mimetype)}`
        : `${Date.now()}-${uuidv4()}${ext}`;

    if (hasR2Config()) {
        const key = `${folder}/${filename}`;
        // Falhou, falhou: documento não vai para o armazenamento público como alternativa.
        if (folder !== 'status' && gravacaoPrivada()) {
            await gravarPrivado(key, buffer, mimetype);
            return `${R2_PUBLIC_URL.replace(/\/+$/, '')}/${key}`;
        }
        await r2Client.send(new PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: key,
            Body: buffer,
            ContentType: mimetype,
            // Documento de pessoa não fica guardado no navegador nem na CDN. Só a mídia de status é pública.
            CacheControl: folder === 'status' ? 'public, max-age=31536000' : 'private, no-store'
        }));
        return `${R2_PUBLIC_URL}/${key}`;
    }

    if (process.env.NODE_ENV === 'production') {
        throw new Error('Cloudflare R2 não configurado em produção');
    }

    const dateFolder = new Date().toISOString().slice(0, 10);
    const uploadDir = path.join(process.cwd(), 'uploads', dateFolder);
    fs.mkdirSync(uploadDir, { recursive: true });
    fs.writeFileSync(path.join(uploadDir, filename), buffer);
    return `/uploads/${dateFolder}/${filename}`;
}
