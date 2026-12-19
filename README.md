# Convertly — Image & PDF Converter

A minimal, privacy-friendly website that converts images and PDFs entirely in
your browser. Files are never uploaded to a server.

## Features

- **Image converter** — JPEG ⇄ PNG, plus WebP. Batch convert, resize
  (25%–200%), adjust quality, choose a background colour for JPEG output,
  and download results individually or as a ZIP.
- **Images to PDF** — combine multiple images into one PDF, reorder pages,
  choose Fit / A4 / Letter page size and margins.
- **PDF to images** — render every PDF page as PNG or JPEG at 1×, 2× or 3×
  resolution, then download pages individually or as a ZIP.
- **PDF tools** — merge multiple PDFs into one, or extract selected pages
  (for example `1-3, 5, 8`) into a new PDF.

## Run it locally

No build step is needed. Either open `index.html` in a browser, or serve the
folder:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

> An internet connection is required the first time so the browser can load
> PDF.js, pdf-lib and JSZip from their CDNs.

## Host it on GitHub Pages

1. Push this repository to GitHub.
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select
   the `main` branch and the `/ (root)` folder, then save.
4. Your site will be available at
   `https://<your-username>.github.io/<repository-name>/`.

## Tech

Plain HTML, CSS and JavaScript — no framework and no build tools.

- [PDF.js](https://mozilla.github.io/pdf.js/) renders PDF pages to images.
- [pdf-lib](https://pdf-lib.js.org/) creates, merges and splits PDFs.
- [JSZip](https://stuk.github.io/jszip/) bundles batch downloads.
- The Canvas API converts between image formats.

## Privacy

All conversion happens locally in the visitor's browser. No file ever leaves
their device, and there is no tracking or sign-up.
