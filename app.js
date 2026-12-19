"use strict";

/* Pure helpers (also testable in Node) */
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  return `${value >= 10 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

function baseName(fileName) {
  return String(fileName || "file").replace(/\.[^.]+$/, "") || "file";
}

function sanitizeFileName(name, fallback = "converted") {
  const cleaned = String(name || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

function extensionForMime(mime) {
  return { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[mime] || "png";
}

/**
 * Parse a 1-based page selection such as "1-3, 5, 8" into 0-based indices.
 * Order is preserved and duplicates are removed.
 */
function parsePageRange(input, totalPages) {
  const text = String(input || "").trim();
  if (!text) throw new Error("Enter the pages to extract, for example 1-3, 5.");
  if (!Number.isInteger(totalPages) || totalPages < 1) throw new Error("That PDF has no pages.");

  const pages = [];
  const seen = new Set();
  for (const rawPart of text.split(",")) {
    const part = rawPart.trim();
    if (!part) continue;
    const match = part.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!match) throw new Error(`“${part}” is not a valid page or range.`);
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end < start || end > totalPages) {
      throw new Error(`Pages must be between 1 and ${totalPages}.`);
    }
    for (let page = start; page <= end; page += 1) {
      if (!seen.has(page)) {
        seen.add(page);
        pages.push(page - 1);
      }
    }
  }
  if (!pages.length) throw new Error("Enter the pages to extract, for example 1-3, 5.");
  return pages;
}

function uniqueName(name, used) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let counter = 2;
  let candidate = `${stem}-${counter}${ext}`;
  while (used.has(candidate)) {
    counter += 1;
    candidate = `${stem}-${counter}${ext}`;
  }
  used.add(candidate);
  return candidate;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { formatBytes, baseName, sanitizeFileName, extensionForMime, parsePageRange, uniqueName };
}

/* Browser app */
if (typeof document !== "undefined") {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const statusEl = $("#status");

  const state = {
    images: [],        // {file, url}
    imagesPdf: [],     // {file, url}
    pdfImages: null,   // {file}
    pdfTools: [],      // {file}
    imageResults: [],  // {blob, name, url}
    pdfImageResults: [],
    pdfResultUrl: null,
    pdfToolResultUrl: null,
  };

  function setStatus(message = "", isError = false) {
    statusEl.textContent = message;
    statusEl.classList.toggle("error", isError);
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Your browser could not create that file."))),
        mime,
        quality
      );
    });
  }

  async function loadImage(file) {
    if ("createImageBitmap" in window) {
      try {
        return await createImageBitmap(file, { imageOrientation: "from-image" });
      } catch (_) {
        try { return await createImageBitmap(file); } catch (_) { /* fall through */ }
      }
    }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  async function imageFileToCanvas(file, scale = 1, background = null) {
    const image = await loadImage(file);
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    if (!sourceWidth || !sourceHeight) throw new Error(`Could not read “${file.name}”.`);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext("2d");
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (image.close) image.close();
    return canvas;
  }

  async function zipAndDownload(results, zipName) {
    if (!results.length) return;
    if (typeof JSZip === "undefined") throw new Error("The ZIP library could not load. Check your connection and refresh.");
    const zip = new JSZip();
    const used = new Set();
    for (const result of results) zip.file(uniqueName(result.name, used), result.blob);
    const blob = await zip.generateAsync({ type: "blob" });
    downloadBlob(blob, zipName);
  }

  function makeFileItem({ title, detail, thumbUrl, icon, onRemove, onMoveUp, onMoveDown }) {
    const item = document.createElement("li");
    item.className = "file-item";

    if (thumbUrl) {
      const img = document.createElement("img");
      img.src = thumbUrl;
      img.alt = "";
      item.appendChild(img);
    } else {
      const badge = document.createElement("span");
      badge.className = "file-icon";
      badge.textContent = icon || "📄";
      badge.setAttribute("aria-hidden", "true");
      item.appendChild(badge);
    }

    const meta = document.createElement("div");
    meta.className = "file-meta";
    const strong = document.createElement("strong");
    strong.textContent = title;
    const small = document.createElement("small");
    small.textContent = detail;
    meta.append(strong, small);
    item.appendChild(meta);

    const addButton = (label, text, handler) => {
      if (!handler) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "icon-button";
      button.textContent = text;
      button.title = label;
      button.setAttribute("aria-label", `${label}: ${title}`);
      button.addEventListener("click", handler);
      item.appendChild(button);
    };
    addButton("Move up", "↑", onMoveUp);
    addButton("Move down", "↓", onMoveDown);
    addButton("Remove", "✕", onRemove);
    return item;
  }

  function renderImageResults(container, results) {
    container.replaceChildren();
    for (const result of results) {
      const card = document.createElement("article");
      card.className = "result-card";
      if (result.url && result.blob.type.startsWith("image/")) {
        const img = document.createElement("img");
        img.src = result.url;
        img.alt = `Preview of ${result.name}`;
        card.appendChild(img);
      }
      const body = document.createElement("div");
      body.className = "result-body";
      const name = document.createElement("strong");
      name.textContent = result.name;
      const detail = document.createElement("small");
      detail.textContent = `Ready · ${formatBytes(result.blob.size)}`;
      const download = document.createElement("a");
      download.className = "button primary";
      download.href = result.url;
      download.download = result.name;
      download.textContent = "Download";
      body.append(name, detail, download);
      card.appendChild(body);
      container.appendChild(card);
    }
  }

  function clearResults(key, container) {
    for (const result of state[key]) if (result.url) URL.revokeObjectURL(result.url);
    state[key] = [];
    container.replaceChildren();
  }

  async function run(button, workingMessage, task) {
    const wasDisabled = button.disabled;
    button.disabled = true;
    setStatus(workingMessage);
    try {
      await task();
    } catch (error) {
      console.error(error);
      setStatus(error.message || "Something went wrong. Please try another file.", true);
    } finally {
      button.disabled = wasDisabled;
      updateButtons();
    }
  }

  /* Tool tabs */
  for (const tab of $$(".tool-tab")) {
    tab.addEventListener("click", () => {
      for (const other of $$(".tool-tab")) {
        const active = other === tab;
        other.classList.toggle("is-active", active);
        other.setAttribute("aria-pressed", String(active));
      }
      for (const panel of $$(".panel")) panel.classList.remove("is-active");
      $(`#panel-${tab.dataset.tool}`).classList.add("is-active");
      setStatus("");
    });
  }

  /* Drag and drop */
  const dropHandlers = {
    image: (files) => addImages(files),
    "images-pdf": (files) => addImagesPdf(files),
    "pdf-images": (files) => setPdfImages(files),
    "pdf-tools": (files) => addPdfTools(files),
  };
  for (const zone of $$("[data-dropzone]")) {
    for (const eventName of ["dragenter", "dragover"]) {
      zone.addEventListener(eventName, (event) => {
        event.preventDefault();
        zone.classList.add("is-dragging");
      });
    }
    for (const eventName of ["dragleave", "drop"]) {
      zone.addEventListener(eventName, (event) => {
        event.preventDefault();
        zone.classList.remove("is-dragging");
      });
    }
    zone.addEventListener("drop", (event) => {
      dropHandlers[zone.dataset.dropzone]([...event.dataTransfer.files]);
    });
  }

  function imageFilesOnly(files) {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (images.length !== files.length) setStatus("Some files were skipped because they are not images.", true);
    return images;
  }

  function pdfFilesOnly(files) {
    const pdfs = files.filter((file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name));
    if (pdfs.length !== files.length) setStatus("Some files were skipped because they are not PDFs.", true);
    return pdfs;
  }

  /* 1. Image converter */
  const imageList = $("#image-list");
  const imageResultsEl = $("#image-results");

  function renderImages() {
    imageList.replaceChildren();
    state.images.forEach((entry, index) => {
      imageList.appendChild(makeFileItem({
        title: entry.file.name,
        detail: `${entry.file.type.replace("image/", "").toUpperCase() || "Image"} · ${formatBytes(entry.file.size)}`,
        thumbUrl: entry.url,
        onRemove: () => {
          URL.revokeObjectURL(entry.url);
          state.images.splice(index, 1);
          renderImages();
          updateButtons();
        },
      }));
    });
  }

  function addImages(files) {
    for (const file of imageFilesOnly(files)) {
      state.images.push({ file, url: URL.createObjectURL(file) });
    }
    renderImages();
    updateButtons();
    if (state.images.length) setStatus(`${state.images.length} image${state.images.length === 1 ? "" : "s"} ready to convert.`);
  }

  $("#image-input").addEventListener("change", (event) => {
    addImages([...event.target.files]);
    event.target.value = "";
  });

  $("#image-quality").addEventListener("input", (event) => {
    $("#quality-value").textContent = `${event.target.value}%`;
  });

  $("#convert-images").addEventListener("click", (event) => run(event.currentTarget, "Converting images…", async () => {
    const mime = $("#image-format").value;
    const quality = Number($("#image-quality").value) / 100;
    const scale = Number($("#image-scale").value);
    const background = mime === "image/jpeg" ? $("#image-background").value : null;
    clearResults("imageResults", imageResultsEl);

    for (const { file } of state.images) {
      const canvas = await imageFileToCanvas(file, scale, background);
      const blob = await canvasToBlob(canvas, mime, quality);
      state.imageResults.push({
        blob,
        name: `${sanitizeFileName(baseName(file.name))}.${extensionForMime(mime)}`,
        url: URL.createObjectURL(blob),
      });
    }
    renderImageResults(imageResultsEl, state.imageResults);
    setStatus(`Done — converted ${state.imageResults.length} image${state.imageResults.length === 1 ? "" : "s"}.`);
  }));

  $("#download-images-zip").addEventListener("click", (event) => run(event.currentTarget, "Preparing ZIP…", async () => {
    await zipAndDownload(state.imageResults, "converted-images.zip");
    setStatus("ZIP download started.");
  }));

  $("#clear-images").addEventListener("click", () => {
    for (const entry of state.images) URL.revokeObjectURL(entry.url);
    state.images = [];
    clearResults("imageResults", imageResultsEl);
    renderImages();
    updateButtons();
    setStatus("");
  });

  /* 2. Images to PDF */
  const imagesPdfList = $("#images-pdf-list");
  const imagesPdfResultsEl = $("#images-pdf-results");

  function renderImagesPdf() {
    imagesPdfList.replaceChildren();
    state.imagesPdf.forEach((entry, index) => {
      const move = (offset) => () => {
        const target = index + offset;
        if (target < 0 || target >= state.imagesPdf.length) return;
        [state.imagesPdf[index], state.imagesPdf[target]] = [state.imagesPdf[target], state.imagesPdf[index]];
        renderImagesPdf();
      };
      imagesPdfList.appendChild(makeFileItem({
        title: `${index + 1}. ${entry.file.name}`,
        detail: formatBytes(entry.file.size),
        thumbUrl: entry.url,
        onMoveUp: index > 0 ? move(-1) : null,
        onMoveDown: index < state.imagesPdf.length - 1 ? move(1) : null,
        onRemove: () => {
          URL.revokeObjectURL(entry.url);
          state.imagesPdf.splice(index, 1);
          renderImagesPdf();
          updateButtons();
        },
      }));
    });
  }

  function addImagesPdf(files) {
    for (const file of imageFilesOnly(files)) {
      state.imagesPdf.push({ file, url: URL.createObjectURL(file) });
    }
    renderImagesPdf();
    updateButtons();
    if (state.imagesPdf.length) setStatus(`${state.imagesPdf.length} page${state.imagesPdf.length === 1 ? "" : "s"} ready for your PDF.`);
  }

  $("#images-pdf-input").addEventListener("change", (event) => {
    addImagesPdf([...event.target.files]);
    event.target.value = "";
  });

  $("#create-pdf").addEventListener("click", (event) => run(event.currentTarget, "Creating your PDF…", async () => {
    if (typeof PDFLib === "undefined") throw new Error("The PDF library could not load. Check your connection and refresh.");
    const { PDFDocument } = PDFLib;
    const pdf = await PDFDocument.create();
    const pageSize = $("#pdf-page-size").value;
    const margin = Number($("#pdf-margin").value);
    const sizes = { a4: [595.28, 841.89], letter: [612, 792] };

    for (const { file } of state.imagesPdf) {
      const usePng = file.type === "image/png";
      const canvas = await imageFileToCanvas(file, 1, usePng ? null : "#ffffff");
      const blob = await canvasToBlob(canvas, usePng ? "image/png" : "image/jpeg", 0.92);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const embedded = usePng ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);

      let pageWidth;
      let pageHeight;
      if (pageSize === "fit") {
        const longest = Math.max(embedded.width, embedded.height);
        const factor = longest > 1000 ? 1000 / longest : 1;
        pageWidth = embedded.width * factor + margin * 2;
        pageHeight = embedded.height * factor + margin * 2;
      } else {
        [pageWidth, pageHeight] = sizes[pageSize];
        if (embedded.width > embedded.height) [pageWidth, pageHeight] = [pageHeight, pageWidth];
      }

      const page = pdf.addPage([pageWidth, pageHeight]);
      const availableWidth = pageWidth - margin * 2;
      const availableHeight = pageHeight - margin * 2;
      const scale = Math.min(availableWidth / embedded.width, availableHeight / embedded.height);
      const width = embedded.width * scale;
      const height = embedded.height * scale;
      page.drawImage(embedded, {
        x: (pageWidth - width) / 2,
        y: (pageHeight - height) / 2,
        width,
        height,
      });
    }

    const pdfBytes = await pdf.save();
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    const name = `${sanitizeFileName($("#pdf-name").value, "images")}.pdf`;
    if (state.pdfResultUrl) URL.revokeObjectURL(state.pdfResultUrl);
    state.pdfResultUrl = URL.createObjectURL(blob);
    renderImageResults(imagesPdfResultsEl, [{ blob, name, url: state.pdfResultUrl }]);
    setStatus(`Done — created ${name} with ${state.imagesPdf.length} page${state.imagesPdf.length === 1 ? "" : "s"}.`);
  }));

  $("#clear-images-pdf").addEventListener("click", () => {
    for (const entry of state.imagesPdf) URL.revokeObjectURL(entry.url);
    state.imagesPdf = [];
    if (state.pdfResultUrl) URL.revokeObjectURL(state.pdfResultUrl);
    state.pdfResultUrl = null;
    imagesPdfResultsEl.replaceChildren();
    renderImagesPdf();
    updateButtons();
    setStatus("");
  });

  /* 3. PDF to images */
  const pdfImagesList = $("#pdf-images-list");
  const pdfImagesResultsEl = $("#pdf-images-results");

  function renderPdfImages() {
    pdfImagesList.replaceChildren();
    if (!state.pdfImages) return;
    pdfImagesList.appendChild(makeFileItem({
      title: state.pdfImages.file.name,
      detail: `PDF · ${formatBytes(state.pdfImages.file.size)}`,
      icon: "📑",
      onRemove: () => {
        state.pdfImages = null;
        renderPdfImages();
        updateButtons();
      },
    }));
  }

  function setPdfImages(files) {
    const [pdf] = pdfFilesOnly(files);
    if (!pdf) return;
    state.pdfImages = { file: pdf };
    clearResults("pdfImageResults", pdfImagesResultsEl);
    renderPdfImages();
    updateButtons();
    setStatus("PDF ready — choose a format and convert.");
  }

  $("#pdf-images-input").addEventListener("change", (event) => {
    setPdfImages([...event.target.files]);
    event.target.value = "";
  });

  $("#convert-pdf").addEventListener("click", (event) => run(event.currentTarget, "Rendering PDF pages…", async () => {
    if (typeof pdfjsLib === "undefined") throw new Error("The PDF renderer could not load. Check your connection and refresh.");
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

    const file = state.pdfImages.file;
    const mime = $("#pdf-image-format").value;
    const scale = Number($("#pdf-image-scale").value);
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data }).promise;
    clearResults("pdfImageResults", pdfImagesResultsEl);

    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        setStatus(`Rendering page ${pageNumber} of ${pdf.numPages}…`);
        const page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: context, viewport }).promise;
        const blob = await canvasToBlob(canvas, mime, 0.92);
        state.pdfImageResults.push({
          blob,
          name: `${sanitizeFileName(baseName(file.name))}-page-${pageNumber}.${extensionForMime(mime)}`,
          url: URL.createObjectURL(blob),
        });
        page.cleanup();
      }
    } finally {
      await pdf.destroy();
    }

    renderImageResults(pdfImagesResultsEl, state.pdfImageResults);
    setStatus(`Done — created ${state.pdfImageResults.length} image${state.pdfImageResults.length === 1 ? "" : "s"} from your PDF.`);
  }));

  $("#download-pdf-images-zip").addEventListener("click", (event) => run(event.currentTarget, "Preparing ZIP…", async () => {
    await zipAndDownload(state.pdfImageResults, "pdf-pages.zip");
    setStatus("ZIP download started.");
  }));

  $("#clear-pdf-images").addEventListener("click", () => {
    state.pdfImages = null;
    clearResults("pdfImageResults", pdfImagesResultsEl);
    renderPdfImages();
    updateButtons();
    setStatus("");
  });

  /* 4. PDF tools: merge + extract */
  const pdfToolsList = $("#pdf-tools-list");
  const pdfToolsResultsEl = $("#pdf-tools-results");

  function renderPdfTools() {
    pdfToolsList.replaceChildren();
    state.pdfTools.forEach((entry, index) => {
      const move = (offset) => () => {
        const target = index + offset;
        if (target < 0 || target >= state.pdfTools.length) return;
        [state.pdfTools[index], state.pdfTools[target]] = [state.pdfTools[target], state.pdfTools[index]];
        renderPdfTools();
      };
      pdfToolsList.appendChild(makeFileItem({
        title: `${index + 1}. ${entry.file.name}`,
        detail: `PDF · ${formatBytes(entry.file.size)}`,
        icon: "📄",
        onMoveUp: index > 0 ? move(-1) : null,
        onMoveDown: index < state.pdfTools.length - 1 ? move(1) : null,
        onRemove: () => {
          state.pdfTools.splice(index, 1);
          renderPdfTools();
          updateButtons();
        },
      }));
    });
  }

  function addPdfTools(files) {
    for (const file of pdfFilesOnly(files)) state.pdfTools.push({ file });
    renderPdfTools();
    updateButtons();
    if (state.pdfTools.length) {
      setStatus(state.pdfTools.length > 1
        ? `${state.pdfTools.length} PDFs ready to merge.`
        : "PDF ready — enter pages to extract, or add more PDFs to merge.");
    }
  }

  $("#pdf-tools-input").addEventListener("change", (event) => {
    addPdfTools([...event.target.files]);
    event.target.value = "";
  });

  function showPdfToolResult(blob, name, message) {
    if (state.pdfToolResultUrl) URL.revokeObjectURL(state.pdfToolResultUrl);
    state.pdfToolResultUrl = URL.createObjectURL(blob);
    renderImageResults(pdfToolsResultsEl, [{ blob, name, url: state.pdfToolResultUrl }]);
    setStatus(message);
  }

  $("#merge-pdfs").addEventListener("click", (event) => run(event.currentTarget, "Merging PDFs…", async () => {
    if (typeof PDFLib === "undefined") throw new Error("The PDF library could not load. Check your connection and refresh.");
    const merged = await PDFLib.PDFDocument.create();
    for (const { file } of state.pdfTools) {
      const source = await PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      const pages = await merged.copyPages(source, source.getPageIndices());
      for (const page of pages) merged.addPage(page);
    }
    const blob = new Blob([await merged.save()], { type: "application/pdf" });
    showPdfToolResult(blob, "merged.pdf", `Done — merged ${state.pdfTools.length} PDFs into merged.pdf.`);
  }));

  $("#extract-pdf").addEventListener("click", (event) => run(event.currentTarget, "Extracting pages…", async () => {
    if (typeof PDFLib === "undefined") throw new Error("The PDF library could not load. Check your connection and refresh.");
    const file = state.pdfTools[0].file;
    const source = await PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    const indices = parsePageRange($("#extract-pages").value, source.getPageCount());
    const output = await PDFLib.PDFDocument.create();
    const pages = await output.copyPages(source, indices);
    for (const page of pages) output.addPage(page);
    const blob = new Blob([await output.save()], { type: "application/pdf" });
    const name = `${sanitizeFileName(baseName(file.name))}-extracted.pdf`;
    showPdfToolResult(blob, name, `Done — extracted ${indices.length} page${indices.length === 1 ? "" : "s"} into ${name}.`);
  }));

  $("#clear-pdf-tools").addEventListener("click", () => {
    state.pdfTools = [];
    if (state.pdfToolResultUrl) URL.revokeObjectURL(state.pdfToolResultUrl);
    state.pdfToolResultUrl = null;
    pdfToolsResultsEl.replaceChildren();
    renderPdfTools();
    updateButtons();
    setStatus("");
  });

  function updateButtons() {
    $("#convert-images").disabled = state.images.length === 0;
    $("#clear-images").disabled = state.images.length === 0 && state.imageResults.length === 0;
    $("#download-images-zip").disabled = state.imageResults.length === 0;

    $("#create-pdf").disabled = state.imagesPdf.length === 0;
    $("#clear-images-pdf").disabled = state.imagesPdf.length === 0;

    $("#convert-pdf").disabled = !state.pdfImages;
    $("#clear-pdf-images").disabled = !state.pdfImages && state.pdfImageResults.length === 0;
    $("#download-pdf-images-zip").disabled = state.pdfImageResults.length === 0;

    $("#merge-pdfs").disabled = state.pdfTools.length < 2;
    $("#extract-pdf").disabled = state.pdfTools.length === 0;
    $("#clear-pdf-tools").disabled = state.pdfTools.length === 0;
  }

  updateButtons();
}
