# CLAUDE.md

Guidance for Claude when working in this repo. Read this at the start of every session.

## Project overview

A personal tech portfolio website with four pages: **Home**, **About**, **Tech Portfolio**, and **Graphic Designs**. It is hosted for free on GitHub Pages. Project content is managed in a Google Sheet, so the owner can add projects without touching code.

- Repo: `jessicaoyep/jessicaoyep.github.io` (a GitHub "user site" repo)
- Live URL: `https://jessicaoyep.github.io/` (served from the root, so no `base` path is needed)

## Working agreement

The owner knows React and reviews all code, but does not hand-write most of it. So:

- **Make small, reviewable changes.** One concern per change. Do not combine layout, data, and deployment work.
- **Explain each change briefly:** what changed, which files, and why.
- **Ask before** adding dependencies, changing the folder structure, or making architectural decisions not covered here.
- **Do not invent content.** Use obvious placeholder text (e.g. "TODO: write bio") for anything the owner has not provided.
- Prefer simple, conventional code over clever code. It needs to be easy to review.
- Do not make unrequested "improvements" to files outside the task.

## Tech stack

- **Astro** (static output) with **React** components used only as islands where interactivity is needed. Anything that is just markup should be an `.astro` component, not React.
- **TypeScript** throughout. Avoid `any`.
- Plain CSS with CSS variables (see Styling). No CSS framework unless the owner approves it.
- Node and npm. Commit `package-lock.json`.
- Deployed with **GitHub Actions** to **GitHub Pages**. No server code. The site must be fully static.

## Hosting and paths

- The repo is named `your-username.github.io`, so the site is served from the domain root. In `astro.config.mjs`, set `site: 'https://your-username.github.io'` and **do not set `base`**.
- Root-relative paths like `/about` and `/images/x.png` are therefore fine. If the repo is ever renamed or moved to a project site (a subpath), `base` will need to be added and links updated to use `import.meta.env.BASE_URL`.
- Pages use clean URLs: `/`, `/about`, `/portfolio`, `/designs`.

## Pages

| Page | Route | Purpose |
|---|---|---|
| Home | `/` | Intro and a short highlights section (featured projects, links) |
| About | `/about` | Bio, skills, contact/social links |
| Tech Portfolio | `/portfolio` | Project cards where `category = tech` |
| Graphic Designs | `/designs` | Project cards where `category = design` |

All pages share one layout (`src/layouts/`) with the nav and footer. Each page sets its own `<title>`, meta description, and Open Graph tags so shared links show a good preview.

## Project data (Google Sheet)

Projects come from a Google Sheet published to the web as CSV. The CSV URL is stored in `TODO: env var name, e.g. SHEET_CSV_URL` (never hardcode it in components). If the sheet is public by design, it can live in config or a GitHub Actions variable.

### Sheet columns

The header row is exactly:

```
category,title,description,date,tech_stack,link_1,link_2,image,visible
```

| Column | Meaning | Notes |
|---|---|---|
| `category` | Which page the project appears on | `tech` or `design`. `design` is the value for graphic design rows. Rows with any other value are skipped with a build warning. |
| `title` | Project name | Required. Skip the row with a warning if empty. |
| `description` | Short description | Optional. May contain commas and quotes (the CSV quotes these fields). |
| `date` | When the project was made | Free text such as `Apr 2026`. Displayed as written. Also parsed for sorting (see below). |
| `tech_stack` | Technologies used | Comma-separated in one cell (e.g. `C++` or `React, TypeScript`). Split on commas and trim whitespace. |
| `link_1`, `link_2` | Project links | Optional URLs. Show only the ones that are non-empty. |
| `image` | Project picture | Optional. A Google Drive link, a full URL, or a filename in the repo. See Images. |
| `visible` | Show on the site? | `TRUE` / `FALSE` (Google Sheets checkbox). Anything other than `TRUE` hides the row. |

### Normalized shape

The data module converts each row into this type, and **components only ever see this type**, never raw CSV:

```ts
type Project = {
  category: 'tech' | 'design';
  title: string;
  description: string;       // '' if empty
  date: string;              // display string, as written in the sheet
  sortDate: Date | null;     // parsed from `date`, used for ordering
  techStack: string[];       // [] if empty
  links: { url: string; label: string }[]; // only non-empty links
  image: string | null;      // resolved local path/URL, or null for placeholder
};
```

### Parsing rules

- Use a real CSV parser. **Do not split lines on commas by hand.** Descriptions contain commas and quoted text, and the file uses Windows line endings (`\r\n`). (A small library such as `csv-parse` or `papaparse` is expected here. Ask first per the working agreement.)
- Trim whitespace on every field.
- `visible` is compared case-insensitively to `"true"`.
- `sortDate`: parse `Mon YYYY` (e.g. `Apr 2026`). If `date` is a range such as `Feb 2026 - Apr 2026`, sort by the end date. If it cannot be parsed, set `sortDate` to `null` and sort that project last, with a build warning.
- Sort projects **newest first** within each page.
- Link labels: derive a friendly label from the hostname when possible (`devpost.com` -> "Devpost", `vimeo.com` -> "Vimeo", `github.com` -> "GitHub"), otherwise use "Link". Do not hardcode labels per project.
- Links may include query strings (e.g. Vimeo share URLs). Keep the URL exactly as given.
- Fetching happens **at build time** in one module (e.g. `src/data/projects.ts`). If the fetch fails, **fail the build with a clear error** rather than deploying an empty site.

### Empty and missing values

- No `image`: show a styled placeholder, not a broken image.
- No `link_1` or `link_2`: hide that link. If both are empty, hide the links row entirely.
- No `tech_stack`: hide the stack row.
- No rows for a category: show a friendly "Projects coming soon" message.

## Project card

Each project card on the Tech Portfolio and Graphic Designs pages shows:

1. Picture (with placeholder fallback)
2. Title
3. Date
4. Tech stack (as small tags/chips)
5. Link(s)
6. Description

It is one reusable component (`ProjectCard`) used by both pages. Cards must work at mobile widths and be keyboard accessible.

## Images

- The sheet may contain Google Drive links. Hotlinking Drive images is unreliable, so the **build step should download each image and bundle it into the site** (Astro image optimization) instead of linking to Google at runtime.
- Drive images must be shared as "Anyone with the link".
- If a download fails, log a warning and use the placeholder. Do not fail the whole build for one image.
- `TODO: decide final approach (Drive download at build time vs. images committed to the repo) and update this section.`

## Styling

- All colors, fonts, font sizes, spacing, and border radii come from **CSS variables** defined in one global stylesheet (`src/styles/tokens.css`). No hardcoded hex colors or magic spacing numbers in components.
- Design tokens (**TODO: fill in from mockups**):
  - Colors: `--color-bg`, `--color-text`, `--color-accent`, ...
  - Fonts: `--font-heading`, `--font-body`
  - Spacing scale: `--space-1` ... `--space-8`
- Mobile-first, responsive. Mockups are the source of truth for layout (`TODO: location of mockups, e.g. /design/ or a Figma link`).

## Accessibility and quality

- Semantic HTML (`nav`, `main`, `section`, headings in order).
- Every image has meaningful `alt` text (use the project title for project images).
- Sufficient color contrast and visible focus states.
- External links use `rel="noopener noreferrer"`.

## Deployment

- A GitHub Actions workflow builds and deploys on: push to `main`, a **daily schedule**, and manual trigger (`workflow_dispatch`). The schedule and manual trigger are how sheet edits reach the live site.
- Pages source in repo settings is **GitHub Actions**.
- A change to the sheet appears on the live site after the next workflow run, not instantly.

## Suggested folder structure

```
src/
  components/    # ProjectCard, Nav, Footer, ...
  data/          # projects.ts (sheet fetch + parsing)
  layouts/       # BaseLayout.astro
  pages/         # index, about, portfolio, designs, 404
  styles/        # tokens.css, global.css
public/          # favicon and other static files
.github/workflows/
CLAUDE.md
```

## Commands

```
npm install        # install dependencies
npm run dev        # local dev server
npm run build      # production build (must pass before merging)
npm run preview    # preview the production build
```

## Build order

Work through these one at a time and stop for review after each:

1. Scaffold Astro + React, shared layout, nav, and four empty pages, deployed to a live link
2. `ProjectCard` with hardcoded sample data, styled to the mockups
3. Replace hardcoded data with the Google Sheet fetch and parsing
4. Image handling
5. Scheduled rebuild, empty states, 404 page, mobile polish, accessibility, link preview tags

## Open questions (resolve as we go)

- [ ] Fill in the GitHub username in the repo name and URL
- [ ] Final image approach
- [ ] Design tokens from mockups
- [ ] Content for Home and About pages
