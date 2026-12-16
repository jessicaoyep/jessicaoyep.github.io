/**
 * Project data from the Google Sheet.
 *
 * This is the ONLY file that knows about the sheet's columns and CSV format.
 * Pages and components should import `getProjects` and use the `Project` type;
 * they never see raw CSV.
 *
 * Runs at build time only (Astro frontmatter), so visitors never contact Google.
 * Requires: npm install csv-parse
 */
import { parse } from 'csv-parse/sync';
import { resolveImage } from './images';

// ---------- Types (the contract with the rest of the site) ----------

export type Category = 'tech' | 'design';

export type ProjectLink = {
  url: string;
  label: string;
};

export type Project = {
  category: Category;
  title: string;
  description: string; // '' if empty
  date: string; // display string, exactly as written in the sheet
  sortDate: Date | null; // parsed from `date`, used only for ordering
  techStack: string[]; // [] if empty
  links: ProjectLink[]; // only non-empty, valid links
  image: string | null; // local site path like "/project-images/abc.jpg"; null shows the placeholder
  // (parseProjects returns the raw sheet value here; getProjects swaps in the local path)
};

// ---------- Config ----------

// The published-CSV URL is public by design. Override with the SHEET_CSV_URL
// env var (e.g. a GitHub Actions variable) if the sheet ever changes.
const DEFAULT_SHEET_CSV_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vT_TTpp9z8aW6hkwPXehEMryJP-8IFevscOX8WknIUpkveZyHZYUdm5H5DC5IrTQXgluvI6CpbkAy-8/pub?output=csv';

const FETCH_TIMEOUT_MS = 15_000;

const EXPECTED_COLUMNS = [
  'category',
  'title',
  'description',
  'date',
  'tech_stack',
  'link_1',
  'link_2',
  'image',
  'visible',
] as const;

const CATEGORIES: readonly Category[] = ['tech', 'design'];

// Friendly link labels by hostname. Anything not listed is labeled "Link".
const LINK_LABELS: Record<string, string> = {
  'devpost.com': 'Devpost',
  'vimeo.com': 'Vimeo',
  'github.com': 'GitHub',
  'youtube.com': 'YouTube',
  'youtu.be': 'YouTube',
  'figma.com': 'Figma',
  'behance.net': 'Behance',
  'dribbble.com': 'Dribbble',
  'linkedin.com': 'LinkedIn',
};

// ---------- Helpers ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Parses "Apr 2026", "April 2026", or "2026" into a Date (first of the month, UTC).
 * Ranges like "Feb 2026 - Apr 2026" use the END of the range; "Present" means now.
 * Returns null if the text can't be understood.
 */
export function parseSortDate(text: string): Date | null {
  const parts = text.trim().split(/\s+[-–—]\s+|\s*[–—]\s*|\s+to\s+/i);
  const last = parts[parts.length - 1].trim();
  if (!last) return null;

  if (/^(present|current|ongoing|now)$/i.test(last)) return new Date();

  const monthYear = last.match(/^([A-Za-z]{3,9})\.?\s+(\d{4})$/);
  if (monthYear) {
    const month = MONTHS.indexOf(monthYear[1].slice(0, 3).toLowerCase());
    if (month === -1) return null;
    return new Date(Date.UTC(Number(monthYear[2]), month, 1));
  }

  if (/^\d{4}$/.test(last)) return new Date(Date.UTC(Number(last), 0, 1));

  return null;
}

function labelForUrl(url: URL): string {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  return LINK_LABELS[host] ?? 'Link';
}

/** Returns a link object, or null if the value is empty or not a valid http(s) URL. */
function toLink(raw: string, warn: (msg: string) => void): ProjectLink | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('not http(s)');
    return { url: raw, label: labelForUrl(url) }; // keep the URL exactly as written
  } catch {
    warn(`ignoring invalid link "${raw}"`);
    return null;
  }
}

function isCategory(value: string): value is Category {
  return (CATEGORIES as readonly string[]).includes(value);
}

// ---------- Parsing (pure: no network, easy to test) ----------

export function parseProjects(csvText: string): Project[] {
  let header: string[] = [];

  const rows = parse(csvText, {
    // Normalize header names so "Title " or "TITLE" still match.
    columns: (h: string[]) => {
      header = h.map((name) => name.trim().toLowerCase());
      return header;
    },
    bom: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  }) as Record<string, string | undefined>[];

  const missing = EXPECTED_COLUMNS.filter((col) => !header.includes(col));
  if (missing.length > 0) {
    throw new Error(
      `Sheet is missing expected column(s): ${missing.join(', ')}. ` +
        `Found: ${header.join(', ') || '(none)'}`,
    );
  }

  const projects: Project[] = [];

  rows.forEach((row, index) => {
    const sheetRow = index + 2; // +1 for the header row, +1 because sheets are 1-indexed
    const field = (name: string) => (row[name] ?? '').trim();
    const warn = (msg: string) => console.warn(`[projects] Sheet row ${sheetRow}: ${msg}`);

    if (field('visible').toLowerCase() !== 'true') return; // hidden rows are skipped silently

    const category = field('category').toLowerCase();
    if (!isCategory(category)) {
      warn(`skipped, unknown category "${field('category')}" (expected: ${CATEGORIES.join(', ')})`);
      return;
    }

    const title = field('title');
    if (!title) {
      warn('skipped, missing title');
      return;
    }

    const date = field('date');
    const sortDate = date ? parseSortDate(date) : null;
    if (date && !sortDate) warn(`could not parse date "${date}", it will sort last`);
    if (!date) warn('missing date, it will sort last');

    const links = [field('link_1'), field('link_2')]
      .map((raw) => toLink(raw, warn))
      .filter((link): link is ProjectLink => link !== null);

    projects.push({
      category,
      title,
      description: field('description'),
      date,
      sortDate,
      techStack: field('tech_stack')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
      links,
      image: field('image') || null,
    });
  });

  // Newest first; projects with no parseable date go last; ties sort by title.
  projects.sort((a, b) => {
    const aTime = a.sortDate?.getTime() ?? -Infinity;
    const bTime = b.sortDate?.getTime() ?? -Infinity;
    if (aTime !== bTime) return bTime - aTime;
    return a.title.localeCompare(b.title);
  });

  return projects;
}

// ---------- Fetching ----------

async function fetchProjects(): Promise<Project[]> {
  const url = import.meta.env.SHEET_CSV_URL || DEFAULT_SHEET_CSV_URL;

  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch (error) {
    throw new Error(`Could not fetch the project sheet: ${(error as Error).message}`);
  }

  if (!response.ok) {
    throw new Error(`Could not fetch the project sheet: HTTP ${response.status} ${response.statusText}`);
  }

  const text = await response.text();

  // An unpublished sheet returns a Google login/error HTML page instead of CSV.
  if (/^\s*<(!doctype|html)/i.test(text)) {
    throw new Error(
      'The sheet URL returned HTML, not CSV. Check that the sheet is still published to the web as CSV.',
    );
  }

  // Throwing here fails the build, so a Google problem can never replace
  // the live site with an empty one. The last good deploy stays up.
  const projects = parseProjects(text);

  // Download each project's image into the site (see images.ts). A failed image
  // becomes null (placeholder) and never fails the build.
  await Promise.all(
    projects.map(async (project) => {
      project.image = await resolveImage(project.image, project.title);
    }),
  );

  return projects;
}

// One fetch per build, shared by every page that asks for projects.
let cache: Promise<Project[]> | null = null;

/** All visible projects (or just one category), newest first. */
export async function getProjects(category?: Category): Promise<Project[]> {
  cache ??= fetchProjects();
  const all = await cache;
  return category ? all.filter((project) => project.category === category) : all;
}