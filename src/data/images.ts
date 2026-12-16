/**
 * Build-time image handling.
 *
 * Turns the `image` cell from the sheet into a local path that the site serves
 * itself, so visitors never load images from Google.
 *
 * Accepted values in the sheet:
 *  - A Google Drive share link, e.g. https://drive.google.com/file/d/FILE_ID/view?usp=sharing
 *    (also open?id=FILE_ID links, or a bare file ID)
 *  - Any other http(s) image URL
 *  - A filename that exists in public/images/ (committed to the repo)
 *
 * Downloads are saved to public/project-images/ (gitignored) and reused if present,
 * so local dev doesn't re-download every time. Delete that folder to refresh.
 *
 * A failed image never fails the build: it logs a warning and returns null,
 * and the card shows its placeholder.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const OUTPUT_DIR = path.resolve(process.cwd(), 'public', 'project-images');
const OUTPUT_URL_PREFIX = '/project-images/';
const LOCAL_IMAGES_DIR = path.resolve(process.cwd(), 'public', 'images');
const LOCAL_IMAGES_URL_PREFIX = '/images/';

const TIMEOUT_MS = 20_000;
const MAX_BYTES = 15 * 1024 * 1024;
const THUMBNAIL_WIDTH = 1600; // Drive resizes for us, which keeps the site light

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
};

// ---------- Helpers ----------

/** Pulls the file ID out of a Drive link (or accepts a bare ID). Returns null if it isn't Drive. */
export function extractDriveFileId(raw: string): string | null {
  const value = raw.trim();
  if (/^[A-Za-z0-9_-]{25,}$/.test(value)) return value;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.hostname !== 'drive.google.com' && url.hostname !== 'docs.google.com') return null;

  const fromPath = url.pathname.match(/\/d\/([A-Za-z0-9_-]+)/);
  if (fromPath) return fromPath[1];
  return url.searchParams.get('id');
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function hashOf(value: string): string {
  return createHash('sha1').update(value).digest('hex').slice(0, 12);
}

/** Finds a previously downloaded file for this key, whatever its extension. */
async function findCached(key: string): Promise<string | null> {
  if (!existsSync(OUTPUT_DIR)) return null;
  const files = await readdir(OUTPUT_DIR);
  return files.find((file) => file.startsWith(`${key}.`) && !file.endsWith('.tmp')) ?? null;
}

async function download(url: string): Promise<{ data: Buffer; ext: string }> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const type = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const ext = EXTENSIONS[type];
  if (!ext) {
    throw new Error(
      type.startsWith('text/html')
        ? 'got a web page instead of an image (is the file shared as "Anyone with the link"?)'
        : `unsupported content type "${type || 'unknown'}"`,
    );
  }

  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > MAX_BYTES) {
    throw new Error(`file is larger than ${MAX_BYTES / 1024 / 1024} MB`);
  }
  return { data, ext };
}

async function save(key: string, data: Buffer, ext: string): Promise<string> {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const fileName = `${key}.${ext}`;
  const finalPath = path.join(OUTPUT_DIR, fileName);
  const tempPath = `${finalPath}.tmp`;
  await writeFile(tempPath, data);
  await rename(tempPath, finalPath); // no half-written files if the build is interrupted
  return `${OUTPUT_URL_PREFIX}${fileName}`;
}

// ---------- Resolving ----------

async function resolveUncached(raw: string, label: string): Promise<string | null> {
  const warn = (message: string) => console.warn(`[images] "${label}": ${message}`);

  const driveId = extractDriveFileId(raw);
  let key: string;
  let sources: string[];

  if (driveId) {
    key = driveId;
    // Thumbnail first (resized, most reliable for images), original download as a fallback.
    sources = [
      `https://drive.google.com/thumbnail?id=${driveId}&sz=w${THUMBNAIL_WIDTH}`,
      `https://drive.google.com/uc?export=download&id=${driveId}`,
    ];
  } else if (isHttpUrl(raw)) {
    if (/^https?:\/\/(drive|docs)\.google\.com\//i.test(raw)) {
      warn('could not find a file ID in this Drive link (folder links do not work, use a file link)');
      return null;
    }
    key = hashOf(raw);
    sources = [raw];
  } else {
    // A filename committed to the repo in public/images/
    const name = path.basename(raw);
    if (existsSync(path.join(LOCAL_IMAGES_DIR, name))) {
      return `${LOCAL_IMAGES_URL_PREFIX}${encodeURIComponent(name)}`;
    }
    warn(`"${raw}" is not a link and was not found in public/images/`);
    return null;
  }

  const cached = await findCached(key);
  if (cached) return `${OUTPUT_URL_PREFIX}${cached}`;

  const errors: string[] = [];
  for (const source of sources) {
    try {
      const { data, ext } = await download(source);
      return await save(key, data, ext);
    } catch (error) {
      errors.push((error as Error).message);
    }
  }

  warn(`download failed, using the placeholder (${errors.join('; ')})`);
  return null;
}

// Same image used by two rows is downloaded once.
const inflight = new Map<string, Promise<string | null>>();

/**
 * Resolves a sheet `image` value to a local site path like "/project-images/abc.jpg",
 * or null if there is no image or it couldn't be fetched. Never throws.
 */
export function resolveImage(raw: string | null, label: string): Promise<string | null> {
  if (!raw) return Promise.resolve(null);
  const value = raw.trim();
  if (!value) return Promise.resolve(null);

  let pending = inflight.get(value);
  if (!pending) {
    pending = resolveUncached(value, label).catch((error: Error) => {
      console.warn(`[images] "${label}": unexpected error, using the placeholder (${error.message})`);
      return null;
    });
    inflight.set(value, pending);
  }
  return pending;
}
