const crypto = require('crypto');
const {
  S3Client, HeadBucketCommand, CreateBucketCommand,
  PutObjectCommand, GetObjectCommand, DeleteObjectCommand,
  ListObjectsV2Command, DeleteObjectsCommand,
} = require('@aws-sdk/client-s3');

const BUCKET = process.env.S3_BUCKET || 'posters';

const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT || 'http://localhost:9100',
  region: process.env.S3_REGION || 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY || 'lumi',
    secretAccessKey: process.env.S3_SECRET_KEY || 'lumi-minio-secret',
  },
});

const IMAGE_TYPES = [
  { ext: 'jpg', mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', mime: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', mime: 'image/webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
];

function detectImage(buffer) {
  return buffer && buffer.length > 12 ? IMAGE_TYPES.find((t) => t.test(buffer)) ?? null : null;
}

const KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,100}\.(jpg|png|webp)$/;

function isValidKey(key) {
  return typeof key === 'string' && KEY_PATTERN.test(key);
}

async function ensureBucket() {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: BUCKET }));
  } catch (err) {
    if (err.$metadata?.httpStatusCode !== 404) throw err;
    await s3.send(new CreateBucketCommand({ Bucket: BUCKET }));
  }
}

async function putImage(buffer, prefix, { fixedKey = false } = {}) {
  const type = detectImage(buffer);
  if (!type) throw new Error('Непідтримуваний формат зображення');
  const safePrefix = String(prefix).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 60);
  const suffix = fixedKey ? '' : `-${crypto.randomBytes(4).toString('hex')}`;
  const key = `${safePrefix}${suffix}.${type.ext}`;
  await s3.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: buffer,
    ContentType: type.mime,
    CacheControl: 'public, max-age=31536000, immutable',
  }));
  return key;
}

async function getObject(key, ifNoneMatch) {
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key, IfNoneMatch: ifNoneMatch }));
    return {
      body: res.Body,
      contentType: res.ContentType,
      contentLength: res.ContentLength,
      etag: res.ETag,
      cacheControl: res.CacheControl,
    };
  } catch (err) {
    const status = err.$metadata?.httpStatusCode;
    if (status === 304) return { notModified: true };
    if (status === 404 || err.name === 'NoSuchKey') return null;
    throw err;
  }
}

async function deleteObject(key) {
  if (!isValidKey(key)) return;
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
  } catch (err) {
    console.warn(`Не вдалося видалити ${key} з MinIO:`, err.message);
  }
}

async function clearBucket() {
  let token;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, ContinuationToken: token }));
    const objects = (page.Contents ?? []).map((o) => ({ Key: o.Key }));
    if (objects.length) await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: objects } }));
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
}

module.exports = { ensureBucket, putImage, getObject, deleteObject, clearBucket, detectImage, isValidKey, BUCKET };
