let currentFiles = [];
const filePaths = new WeakMap();
const defaultCustomRules = {
  minWidth: 800,
  minHeight: 800,
  maxWidth: 0,
  maxHeight: 0,
  ratio: "any",
  ratioValue: "",
  ratioTolerance: 6,
  minSize: 0,
  maxSize: 5,
  formats: ["jpg", "jpeg", "png", "webp"],
  namePrefix: "",
  checkNaming: false,
};
let customRules = loadCustomRules();
const fileInput = document.querySelector("#file-input");
const dropzone = document.querySelector("#dropzone");
const emptyResult = document.querySelector("#empty-result");
const resultList = document.querySelector("#result-list");
const resultFooter = document.querySelector("#result-footer");
const resultTitle = document.querySelector("#result-title");
const resultCount = document.querySelector("#result-count");
const summary = document.querySelector("#local-summary");
const feedbackModal = document.querySelector("#feedback-modal");
const workspace = document.querySelector(".workspace");
const dropTitle = document.querySelector("#drop-title");
const customRatio = document.querySelector("#custom-ratio");
const customRatioValueWrap = document.querySelector("#custom-ratio-value-wrap");
const customForm = document.querySelector("#custom-form");
const ruleSaveState = document.querySelector("#rule-save-state");

function openModal(modal) { if (!modal.open) modal.showModal(); }
function escapeHtml(value) { return value.replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;" })[char]); }

function loadCustomRules() {
  try {
    const stored = JSON.parse(localStorage.getItem("image-preflight-custom-rules"));
    return stored ? { ...defaultCustomRules, ...stored } : { ...defaultCustomRules };
  } catch { return { ...defaultCustomRules }; }
}

function parseRatio(value) {
  const parts = value.trim().split(":").map(Number);
  if (parts.length === 2 && parts.every(number => Number.isFinite(number) && number > 0)) return parts[0] / parts[1];
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function getCheckConfig() {
  const targetRatio = customRules.ratio === "custom" ? parseRatio(customRules.ratioValue) : Number(customRules.ratio);
  return { ...customRules, targetRatio: Number.isFinite(targetRatio) ? targetRatio : null };
}

function isImage(file) { return file.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif|avif|bmp)$/i.test(file.name); }
function getFilePath(file) { return filePaths.get(file) || file.webkitRelativePath || ""; }

async function readFolder(handle, path = handle.name) {
  const files = [];
  for await (const entry of handle.values()) {
    const entryPath = `${path}/${entry.name}`;
    if (entry.kind === "file") {
      const file = await entry.getFile();
      filePaths.set(file, entryPath);
      files.push(file);
    } else if (entry.kind === "directory") {
      files.push(...await readFolder(entry, entryPath));
    }
  }
  return files;
}

async function chooseFolder() {
  if (!("showDirectoryPicker" in window)) {
    dropTitle.textContent = "请使用 Chrome 选择文件夹";
    return;
  }
  try {
    const handle = await window.showDirectoryPicker({ mode: "read" });
    dropTitle.textContent = "正在读取文件夹…";
    const files = await readFolder(handle);
    acceptFiles(files);
  } catch (error) {
    if (error.name !== "AbortError") dropTitle.textContent = "无法读取该文件夹";
  }
}

function readEntryFile(entry, path) {
  return new Promise((resolve, reject) => {
    entry.file(file => {
      filePaths.set(file, path);
      resolve(file);
    }, reject);
  });
}

function readDirectoryEntries(reader) {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject));
}

async function readDroppedEntry(entry, path = entry.name) {
  if (entry.isFile) return [await readEntryFile(entry, path)];
  if (!entry.isDirectory) return [];

  const reader = entry.createReader();
  const entries = [];
  let batch = await readDirectoryEntries(reader);
  while (batch.length) {
    entries.push(...batch);
    batch = await readDirectoryEntries(reader);
  }
  const files = [];
  for (const child of entries) files.push(...await readDroppedEntry(child, `${path}/${child.name}`));
  return files;
}

async function getDroppedFiles(dataTransfer) {
  const items = dataTransfer.items ? [...dataTransfer.items] : [];
  const entries = items
    .map(item => item.webkitGetAsEntry?.())
    .filter(Boolean);
  if (entries.length) {
    const files = [];
    for (const entry of entries) files.push(...await readDroppedEntry(entry));
    return files;
  }
  return [...dataTransfer.files];
}

async function handleDrop(event) {
  event.preventDefault();
  event.stopPropagation();
  dropzone.classList.remove("is-dragging");
  dropTitle.textContent = "正在读取拖入内容…";
  try {
    const files = await getDroppedFiles(event.dataTransfer);
    acceptFiles(files);
  } catch {
    dropTitle.textContent = "无法读取拖入内容";
  }
}

function loadImageDimensions(file) {
  return new Promise(resolve => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => { URL.revokeObjectURL(url); resolve({ width: image.naturalWidth, height: image.naturalHeight }); };
    image.onerror = () => { URL.revokeObjectURL(url); resolve({ width: 0, height: 0 }); };
    image.src = url;
  });
}

function classify(file, dimensions, duplicateNames) {
  const issues = [];
  const advice = [];
  const { width, height } = dimensions;
  const ratio = height ? width / height : 0;
  const extension = file.name.split(".").pop().toLowerCase();
  const hasOddName = /\s|__|--|[<>:"/\\|?*]/.test(file.name);
  const config = getCheckConfig();

  if (!width || !height) issues.push("浏览器无法读取图片尺寸");
  else {
    if ((config.minWidth && width < config.minWidth) || (config.minHeight && height < config.minHeight)) advice.push(`尺寸 ${width} × ${height} 小于最小要求`);
    if ((config.maxWidth && width > config.maxWidth) || (config.maxHeight && height > config.maxHeight)) advice.push(`尺寸 ${width} × ${height} 超过最大限制`);
  }
  if (config.targetRatio && width && Math.abs(ratio - config.targetRatio) / config.targetRatio > config.ratioTolerance / 100) advice.push("图片比例未达到要求");
  if (config.minSize && file.size < config.minSize * 1024) advice.push(`文件小于 ${config.minSize} KB`);
  if (config.maxSize && file.size > config.maxSize * 1024 * 1024) advice.push(`文件超过 ${config.maxSize} MB`);
  if (config.formats.length && !config.formats.includes(extension)) advice.push(`格式 ${extension.toUpperCase()} 不在允许范围内`);
  if (config.checkNaming && hasOddName) advice.push("文件名包含空格或特殊符号");
  if (config.checkNaming && duplicateNames.has(file.name.toLowerCase())) advice.push("存在同名文件");
  if (config.namePrefix && !file.name.toLowerCase().startsWith(config.namePrefix.toLowerCase())) advice.push(`文件名未以“${config.namePrefix}”开头`);
  return { issues, advice };
}

function itemHtml(item, level, detail) {
  const tag = level === "required" ? "需处理" : level === "advice" ? "建议检查" : "通过";
  const relativePath = getFilePath(item.file);
  const copyValue = relativePath || item.file.name;
  const pathMarkup = relativePath ? `<div class="result-path" title="${escapeHtml(copyValue)}">${escapeHtml(copyValue)}</div>` : "";
  const copyMarkup = relativePath ? `<button class="copy-button" type="button" data-copy="${escapeHtml(copyValue)}" title="复制相对路径">复制路径</button>` : "";
  return `<div class="result-item"><div><div class="result-file" title="${escapeHtml(copyValue)}">${escapeHtml(item.file.name)}</div>${pathMarkup}<div class="result-detail">${escapeHtml(detail)}</div></div><div class="result-actions">${copyMarkup}<span class="result-tag ${level}">${tag}</span></div></div>`;
}

async function inspect(files) {
  const imageFiles = [...files].filter(isImage);
  if (!imageFiles.length) {
    workspace.classList.remove("has-results");
    dropTitle.textContent = "拖拽图片或文件夹到这里";
    resultTitle.textContent = "没有找到可读取的图片";
    resultCount.textContent = "0 个图片";
    emptyResult.hidden = false;
    resultList.hidden = true;
    resultFooter.hidden = true;
    return;
  }
  resultTitle.textContent = "正在读取图片信息…";
  resultCount.textContent = `${imageFiles.length} 个图片`;
  const nameCounts = new Map();
  imageFiles.forEach(file => nameCounts.set(file.name.toLowerCase(), (nameCounts.get(file.name.toLowerCase()) || 0) + 1));
  const duplicateNames = new Set([...nameCounts].filter(([, count]) => count > 1).map(([name]) => name));
  const inspected = await Promise.all(imageFiles.map(async file => ({ file, ...(classify(file, await loadImageDimensions(file), duplicateNames)) })));
  const required = inspected.filter(item => item.issues.length);
  const advice = inspected.filter(item => !item.issues.length && item.advice.length);
  const passed = inspected.filter(item => !item.issues.length && !item.advice.length);
  const sections = [];
  if (required.length) sections.push(`<div class="result-group"><div class="group-title"><i class="group-dot required"></i>需处理 ${required.length}</div>${required.map(item => itemHtml(item, "required", item.issues.join("；"))).join("")}</div>`);
  if (advice.length) sections.push(`<div class="result-group"><div class="group-title"><i class="group-dot advice"></i>建议检查 ${advice.length}</div>${advice.map(item => itemHtml(item, "advice", item.advice.join("；"))).join("")}</div>`);
  if (passed.length) sections.push(`<div class="result-group"><div class="group-title"><i class="group-dot pass"></i>暂未发现问题 ${passed.length}</div>${passed.slice(0, 5).map(item => itemHtml(item, "pass", "符合当前检查规则")).join("")}${passed.length > 5 ? `<div class="result-detail">另有 ${passed.length - 5} 个图片符合当前检查规则</div>` : ""}</div>`);
  emptyResult.hidden = true;
  workspace.classList.add("has-results");
  dropTitle.textContent = "继续拖拽或选择图片";
  resultList.hidden = false;
  resultFooter.hidden = false;
  resultList.innerHTML = sections.join("");
  resultTitle.textContent = "检查完成";
  resultCount.textContent = `${imageFiles.length} 个图片`;
  summary.textContent = required.length ? `发现 ${required.length} 个需要处理的问题` : advice.length ? `发现 ${advice.length} 个建议检查项` : "当前检查规则下全部通过";
}

function acceptFiles(files) { currentFiles = [...files]; inspect(currentFiles); }

function refreshCurrentFiles() { if (currentFiles.length) inspect(currentFiles); }

function fillCustomForm() {
  document.querySelector("#custom-min-width").value = customRules.minWidth;
  document.querySelector("#custom-min-height").value = customRules.minHeight;
  document.querySelector("#custom-max-width").value = customRules.maxWidth || "";
  document.querySelector("#custom-max-height").value = customRules.maxHeight || "";
  customRatio.value = customRules.ratio;
  document.querySelector("#custom-ratio-value").value = customRules.ratioValue;
  document.querySelector("#custom-ratio-tolerance").value = customRules.ratioTolerance;
  document.querySelector("#custom-min-size").value = customRules.minSize || "";
  document.querySelector("#custom-max-size").value = customRules.maxSize;
  document.querySelector("#custom-formats").value = customRules.formats.map(format => format.toUpperCase()).join(", ");
  document.querySelector("#custom-name-prefix").value = customRules.namePrefix;
  document.querySelector("#custom-check-naming").checked = customRules.checkNaming;
  customRatioValueWrap.hidden = customRules.ratio !== "custom";
}

function saveCustomRules() {
  const formats = document.querySelector("#custom-formats").value.split(",").map(value => value.trim().replace(/^\./, "").toLowerCase()).filter(Boolean);
  const ratioValue = document.querySelector("#custom-ratio-value").value.trim();
  if (customRatio.value === "custom" && !parseRatio(ratioValue)) {
    ruleSaveState.textContent = "请输入比例，例如 4:3";
    ruleSaveState.classList.add("has-error");
    return false;
  }
  customRules = {
    minWidth: Number(document.querySelector("#custom-min-width").value) || 0,
    minHeight: Number(document.querySelector("#custom-min-height").value) || 0,
    maxWidth: Number(document.querySelector("#custom-max-width").value) || 0,
    maxHeight: Number(document.querySelector("#custom-max-height").value) || 0,
    ratio: customRatio.value,
    ratioValue,
    ratioTolerance: Number(document.querySelector("#custom-ratio-tolerance").value) || 0,
    minSize: Number(document.querySelector("#custom-min-size").value) || 0,
    maxSize: Number(document.querySelector("#custom-max-size").value) || 0,
    formats,
    namePrefix: document.querySelector("#custom-name-prefix").value.trim(),
    checkNaming: document.querySelector("#custom-check-naming").checked,
  };
  localStorage.setItem("image-preflight-custom-rules", JSON.stringify(customRules));
  ruleSaveState.textContent = "已自动保存";
  ruleSaveState.classList.remove("has-error");
  refreshCurrentFiles();
  return true;
}

customRatio.addEventListener("change", () => {
  customRatioValueWrap.hidden = customRatio.value !== "custom";
  saveCustomRules();
});
customForm.addEventListener("submit", event => event.preventDefault());
customForm.addEventListener("input", saveCustomRules);
customForm.addEventListener("change", saveCustomRules);
document.querySelector("#folder-button").addEventListener("click", event => { event.stopPropagation(); chooseFolder(); });
document.querySelector("#file-button").addEventListener("click", event => { event.stopPropagation(); fileInput.click(); });
fileInput.addEventListener("change", event => acceptFiles(event.target.files));
dropzone.addEventListener("click", chooseFolder);
dropzone.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); chooseFolder(); } });
["dragenter", "dragover"].forEach(name => dropzone.addEventListener(name, event => {
  event.preventDefault();
  event.stopPropagation();
  dropzone.classList.add("is-dragging");
}));
dropzone.addEventListener("dragleave", event => {
  if (!dropzone.contains(event.relatedTarget)) dropzone.classList.remove("is-dragging");
});
dropzone.addEventListener("drop", handleDrop);
["dragover", "drop"].forEach(name => document.addEventListener(name, event => event.preventDefault()));
["#feedback-trigger", "#feedback-from-result"].forEach(selector => document.querySelector(selector).addEventListener("click", () => openModal(feedbackModal)));
document.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => document.querySelector(`#${button.dataset.close}`).close()));
document.querySelector("#feedback-form").addEventListener("submit", event => {
  event.preventDefault();
  const scene = document.querySelector("#feedback-scene").value;
  const message = document.querySelector("#feedback-message").value.trim() || "我愿意参与内测，请联系我。";
  const subject = encodeURIComponent("图检内测反馈 - " + scene);
  const body = encodeURIComponent(`使用场景：${scene}\n\n希望解决的问题：\n${message}\n\n我同意后续联系我参与内测。`);
  window.location.href = `mailto:1076982049@qq.com?subject=${subject}&body=${body}`;
  feedbackModal.close();
});
resultList.addEventListener("click", async event => {
  const button = event.target.closest("[data-copy]");
  if (!button) return;
  const value = button.dataset.copy;
  try {
    await navigator.clipboard.writeText(value);
    button.textContent = "已复制";
    window.setTimeout(() => { button.textContent = "复制路径"; }, 1400);
  } catch {
    button.textContent = "复制失败";
    window.setTimeout(() => { button.textContent = "复制路径"; }, 1400);
  }
});
fillCustomForm();
