let currentFiles = [];
let detailItems = new Map();
let activeResultTab = "";
let hasRuleConfigurationError = false;
let isFeedbackSubmitting = false;
let inspectionRunId = 0;
const filePaths = new WeakMap();
const defaultCustomRules = {
  minWidth: 0,
  minHeight: 0,
  maxWidth: 0,
  maxHeight: 0,
  ratio: "any",
  ratioValue: "",
  ratioTolerance: 0,
  minSize: 0,
  minSizeUnit: "KB",
  maxSize: 0,
  maxSizeUnit: "MB",
  formats: [],
  namePrefix: "",
  checkNaming: false,
};
let customRules = loadCustomRules();
const dropzone = document.querySelector("#dropzone");
const emptyResult = document.querySelector("#empty-result");
const resultList = document.querySelector("#result-list");
const resultCount = document.querySelector("#result-count");
const pendingConfig = document.querySelector("#pending-config");
const clearResults = document.querySelector("#clear-results");
const feedbackModal = document.querySelector("#feedback-modal");
const feedbackSuccessModal = document.querySelector("#feedback-success-modal");
const feedbackTrigger = document.querySelector("#feedback-trigger");
const feedbackForm = document.querySelector("#feedback-form");
const feedbackMessage = document.querySelector("#feedback-message");
const feedbackMessageError = document.querySelector("#feedback-message-error");
const feedbackStatus = document.querySelector("#feedback-status");
const feedbackSubmit = document.querySelector("#feedback-submit");
const issueDetailModal = document.querySelector("#issue-detail-modal");
const issueDetailFile = document.querySelector("#issue-detail-file");
const issueDetailList = document.querySelector("#issue-detail-list");
const issueDetailCopy = document.querySelector("#issue-detail-copy");
const issueDetailCount = document.querySelector("#issue-detail-count");
const duplicateFilesModal = document.querySelector("#duplicate-files-modal");
const duplicateFilesSummary = document.querySelector("#duplicate-files-summary");
const duplicateFilesList = document.querySelector("#duplicate-files-list");
const folderOnlyModal = document.querySelector("#folder-only-modal");
const folderOnlyList = document.querySelector("#folder-only-list");
const workspace = document.querySelector(".workspace");
const dropTitle = document.querySelector("#drop-title");
const customRatio = document.querySelector("#custom-ratio");
const customRatioValueWrap = document.querySelector("#custom-ratio-value-wrap");
const customForm = document.querySelector("#custom-form");
const ruleSaveState = document.querySelector("#rule-save-state");

function openModal(modal) { if (!modal.open) modal.showModal(); }
function escapeHtml(value) { return value.replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;" })[char]); }

function getAnonymousVisitorId() {
  const storageKey = "image-preflight-visitor-id";
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored) return stored;
    const visitorId = globalThis.crypto?.randomUUID?.() || `visitor-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(storageKey, visitorId);
    return visitorId;
  } catch {
    return `visitor-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}

function setFeedbackStatus(message, tone = "success") {
  feedbackStatus.textContent = message;
  feedbackStatus.classList.toggle("is-error", tone === "error");
  feedbackStatus.hidden = false;
}

function updateFeedbackSubmitState() {
  const hasMessage = Boolean(feedbackMessage.value.trim());
  feedbackSubmit.disabled = isFeedbackSubmitting || !hasMessage;
  feedbackMessageError.hidden = hasMessage;
  feedbackMessage.setAttribute("aria-invalid", String(!hasMessage));
}

function loadCustomRules() {
  try {
    const stored = JSON.parse(localStorage.getItem("image-preflight-custom-rules"));
    if (isPreviousDefaultRules(stored)) {
      localStorage.removeItem("image-preflight-custom-rules");
      return { ...defaultCustomRules };
    }
    return stored ? { ...defaultCustomRules, ...stored } : { ...defaultCustomRules };
  } catch { return { ...defaultCustomRules }; }
}

function isPreviousDefaultRules(rules) {
  return Boolean(rules)
    && rules.minWidth === 800
    && rules.minHeight === 800
    && Number(rules.maxWidth) === 0
    && Number(rules.maxHeight) === 0
    && rules.ratio === "any"
    && !rules.ratioValue
    && rules.ratioTolerance === 6
    && Number(rules.minSize) === 0
    && Number(rules.maxSize) === 5
    && (!rules.minSizeUnit || rules.minSizeUnit === "KB")
    && (!rules.maxSizeUnit || rules.maxSizeUnit === "MB")
    && Array.isArray(rules.formats)
    && rules.formats.join(",") === "jpg,jpeg,png,webp"
    && !rules.namePrefix
    && !rules.checkNaming;
}

function parseRatio(value) {
  const parts = value.trim().split(":").map(Number);
  if (parts.length === 2 && parts.every(number => Number.isFinite(number) && number > 0)) return parts[0] / parts[1];
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

const sizeUnitMultipliers = { KB: 1024, MB: 1024 * 1024, GB: 1024 * 1024 * 1024 };

function sizeToBytes(value, unit) {
  return value * (sizeUnitMultipliers[unit] || sizeUnitMultipliers.KB);
}

function formatRuleSize(value, unit) { return `${value} ${unit}`; }

function getCheckConfig() {
  const targetRatio = customRules.ratio === "custom" ? parseRatio(customRules.ratioValue) : Number(customRules.ratio);
  return {
    ...customRules,
    minSizeBytes: sizeToBytes(customRules.minSize, customRules.minSizeUnit),
    maxSizeBytes: sizeToBytes(customRules.maxSize, customRules.maxSizeUnit),
    targetRatio: Number.isFinite(targetRatio) ? targetRatio : null,
  };
}

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getTargetRatioLabel(config) {
  if (config.ratio === "custom") return config.ratioValue;
  return ({ 1: "1:1", 1.3333: "4:3", 1.25: "5:4", 1.5: "3:2", 1.7778: "16:9", 0.8: "4:5", 0.75: "3:4", 0.6667: "2:3", 0.5625: "9:16" })[config.ratio] || String(config.targetRatio);
}

function isImage(file) { return file.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif|avif|bmp)$/i.test(file.name); }
function getFilePath(file) { return filePaths.get(file) || file.webkitRelativePath || ""; }
function hasRelativePath(file) { return /[\\/]/.test(getFilePath(file)); }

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
  // Chromium's modern drag-and-drop handles preserve directory structure more reliably.
  const handlePromises = items
    .filter(item => typeof item.getAsFileSystemHandle === "function")
    .map(item => item.getAsFileSystemHandle());
  if (handlePromises.length) {
    const handles = (await Promise.all(handlePromises)).filter(Boolean);
    if (handles.length) {
      const files = [];
      for (const handle of handles) {
        if (handle.kind === "directory") files.push(...await readFolder(handle));
        else if (handle.kind === "file") {
          const file = await handle.getFile();
          filePaths.set(file, handle.name);
          files.push(file);
        }
      }
      return files;
    }
  }

  const entries = items
    .map(item => item.webkitGetAsEntry?.())
    .filter(Boolean);
  if (entries.length) {
    const files = [];
    for (const entry of entries) {
      try {
        files.push(...await readDroppedEntry(entry));
      } catch (error) {
        console.warn("Unable to read dropped item.", error);
      }
    }
    if (files.length) return files;
  }
  return [...dataTransfer.files];
}

async function handleDrop(event) {
  event.preventDefault();
  event.stopPropagation();
  dropzone.classList.remove("is-dragging");
  dropTitle.textContent = "正在读取拖入的文件夹…";
  try {
    const files = await getDroppedFiles(event.dataTransfer);
    acceptFiles(files);
  } catch (error) {
    console.error("Unable to read dropped folder.", error);
    dropTitle.textContent = "读取失败，请重新拖入或选择文件夹";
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
  const details = [];
  const { width, height } = dimensions;
  const ratio = height ? width / height : 0;
  const extension = file.name.split(".").pop().toLowerCase();
  const hasOddName = /\s|__|--|[<>:"/\\|?*]/.test(file.name);
  const config = getCheckConfig();
  const addIssue = (rule, expected, actual) => {
    issues.push(rule);
    details.push({ level: "required", rule, expected, actual });
  };
  const addAdvice = (rule, expected, actual) => {
    advice.push(rule);
    details.push({ level: "advice", rule, expected, actual });
  };

  if (!width || !height) addIssue("图片尺寸无法读取", "浏览器可读取图片尺寸", "无法读取");
  else {
    if (config.minWidth && width < config.minWidth) addAdvice("最小宽度", `≥ ${config.minWidth} px`, `${width} px`);
    if (config.minHeight && height < config.minHeight) addAdvice("最小高度", `≥ ${config.minHeight} px`, `${height} px`);
    if (config.maxWidth && width > config.maxWidth) addAdvice("最大宽度", `≤ ${config.maxWidth} px`, `${width} px`);
    if (config.maxHeight && height > config.maxHeight) addAdvice("最大高度", `≤ ${config.maxHeight} px`, `${height} px`);
  }
  if (config.targetRatio && width && Math.abs(ratio - config.targetRatio) / config.targetRatio > config.ratioTolerance / 100) addAdvice("目标比例", `${getTargetRatioLabel(config)}（容差 ${config.ratioTolerance}%）`, `${ratio.toFixed(2)}:1`);
  if (config.minSizeBytes && file.size < config.minSizeBytes) addAdvice("最小体积", `≥ ${formatRuleSize(config.minSize, config.minSizeUnit)}`, formatFileSize(file.size));
  if (config.maxSizeBytes && file.size > config.maxSizeBytes) addAdvice("最大体积", `≤ ${formatRuleSize(config.maxSize, config.maxSizeUnit)}`, formatFileSize(file.size));
  if (config.formats.length && !config.formats.includes(extension)) addAdvice("允许格式", config.formats.map(format => format.toUpperCase()).join("、"), extension.toUpperCase());
  if (config.checkNaming && hasOddName) addAdvice("文件名规范", "不含空格和特殊符号", file.name);
  if (config.checkNaming && duplicateNames.has(file.name.toLowerCase())) addAdvice("文件名重复", "文件名唯一", file.name);
  if (config.namePrefix && !file.name.toLowerCase().startsWith(config.namePrefix.toLowerCase())) addAdvice("文件名前缀", `以“${config.namePrefix}”开头`, file.name);
  return { issues, advice, details };
}

function itemHtml(item, level) {
  const relativePath = getFilePath(item.file);
  const copyValue = relativePath || item.file.name;
  const pathMarkup = relativePath ? `<div class="result-path" title="${escapeHtml(copyValue)}">${escapeHtml(copyValue)}</div>` : "";
  const copyMarkup = relativePath ? `<button class="copy-button" type="button" data-copy="${escapeHtml(copyValue)}" title="复制相对路径">复制路径</button>` : "";
  const detailMarkup = level === "advice" ? `<div class="result-detail advice">有 ${item.details.length} 项规则不通过</div>` : level === "required" ? `<div class="result-detail required">无法检查 · ${item.details.length} 项</div>` : "";
  const detailButton = level === "pass" ? "" : `<button class="detail-button" type="button" data-detail-id="${item.id}">查看详情</button>`;
  return `<div class="result-item"><div><div class="result-file" title="${escapeHtml(copyValue)}">${escapeHtml(item.file.name)}</div>${pathMarkup}${detailMarkup}</div><div class="result-actions">${copyMarkup}${detailButton}</div></div>`;
}

function getFileIdentity(file) {
  return getFilePath(file).replace(/\\/g, "/").toLowerCase();
}

function showDuplicateFiles(files) {
  const uniqueNames = [...new Map(files.map(file => [getFilePath(file) || file.name, file])).values()];
  duplicateFilesSummary.textContent = `共 ${uniqueNames.length} 张图片未重复添加。`;
  duplicateFilesList.innerHTML = uniqueNames
    .map(file => `<div class="duplicate-file-name" title="${escapeHtml(getFilePath(file) || file.name)}">${escapeHtml(getFilePath(file) || file.name)}</div>`)
    .join("");
  openModal(duplicateFilesModal);
}

function showFolderOnlyFiles(files) {
  const uniqueFiles = [...new Map(files.map(file => [file.name.toLowerCase(), file])).values()];
  folderOnlyList.innerHTML = uniqueFiles
    .map(file => `<div class="folder-only-file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</div>`)
    .join("");
  openModal(folderOnlyModal);
}

function openIssueDetails(item) {
  const filePath = getFilePath(item.file) || item.file.name;
  issueDetailFile.textContent = filePath;
  issueDetailFile.title = filePath;
  issueDetailCopy.dataset.copy = filePath;
  issueDetailCopy.classList.remove("is-copied");
  issueDetailCopy.textContent = "复制路径";
  const hasReadError = item.issues.length > 0;
  issueDetailCount.textContent = hasReadError ? `${item.details.length} 项无法检查` : `${item.details.length} 项规则不通过`;
  issueDetailCount.classList.toggle("required", hasReadError);
  issueDetailList.innerHTML = item.details.map(detail => `<div class="issue-detail-row ${detail.level}"><div class="issue-detail-row-heading"><div class="issue-detail-rule">${escapeHtml(detail.rule)}</div><span class="issue-detail-status">${detail.level === "required" ? "无法检查" : "不通过"}</span></div><div class="issue-detail-values"><span>要求 <b>${escapeHtml(detail.expected)}</b></span><span>实际 <b>${escapeHtml(detail.actual)}</b></span></div></div>`).join("");
  openModal(issueDetailModal);
}

function getResultTabLabel(tab) {
  return ({ required: "无法检查", advice: "不符合检查规则", pass: "通过" })[tab];
}

function renderResultTabs(groups) {
  const availableTabs = ["advice", "required", "pass"].filter(tab => groups[tab].length);
  if (!availableTabs.includes(activeResultTab)) activeResultTab = availableTabs[0] || "";

  const tabs = availableTabs.map(tab => `<button class="result-tab ${tab} ${tab === activeResultTab ? "is-active" : ""}" type="button" role="tab" aria-selected="${tab === activeResultTab}" data-result-tab="${tab}">${getResultTabLabel(tab)} <span>${groups[tab].length}</span></button>`).join("");
  const panels = availableTabs.map(tab => {
    const items = groups[tab];
    const itemMarkup = tab === "pass" ? items.slice(0, 80).map(item => itemHtml(item, tab)).join("") : items.map(item => itemHtml(item, tab)).join("");
    const remainder = tab === "pass" && items.length > 80 ? `<div class="result-detail">另有 ${items.length - 80} 个图片</div>` : "";
    return `<div class="result-tab-panel" role="tabpanel" data-result-panel="${tab}" ${tab === activeResultTab ? "" : "hidden"}>${itemMarkup}${remainder}</div>`;
  }).join("");
  return `<div class="result-tabs" role="tablist" aria-label="结果筛选">${tabs}</div>${panels}`;
}

async function inspect(files) {
  const runId = ++inspectionRunId;
  const imageFiles = [...files].filter(isImage);
  pendingConfig.hidden = true;
  clearResults.hidden = !imageFiles.length;
  if (!imageFiles.length) {
    workspace.classList.remove("has-results");
    dropTitle.textContent = "拖拽文件夹到这里";
    resultCount.textContent = "未找到可读取的图片";
    emptyResult.hidden = false;
    resultList.hidden = true;
    return;
  }
  resultCount.textContent = `共检查了 ${imageFiles.length} 张图片`;
  const nameCounts = new Map();
  imageFiles.forEach(file => nameCounts.set(file.name.toLowerCase(), (nameCounts.get(file.name.toLowerCase()) || 0) + 1));
  const duplicateNames = new Set([...nameCounts].filter(([, count]) => count > 1).map(([name]) => name));
  const inspected = await Promise.all(imageFiles.map(async file => ({ file, ...(classify(file, await loadImageDimensions(file), duplicateNames)) })));
  if (runId !== inspectionRunId) return;
  inspected.forEach((item, index) => { item.id = String(index); });
  detailItems = new Map(inspected.map(item => [item.id, item]));
  const required = inspected.filter(item => item.issues.length);
  const advice = inspected.filter(item => !item.issues.length && item.advice.length);
  const passed = inspected.filter(item => !item.issues.length && !item.advice.length);
  activeResultTab = advice.length ? "advice" : required.length ? "required" : "pass";
  emptyResult.hidden = true;
  workspace.classList.add("has-results");
  dropTitle.textContent = "继续拖拽或选择文件夹";
  resultList.hidden = false;
  resultList.innerHTML = renderResultTabs({ required, advice, pass: passed });
}

function renderConfigBlockedState() {
  const imageCount = currentFiles.filter(isImage).length;
  if (!imageCount) return;
  detailItems = new Map();
  workspace.classList.add("has-results");
  dropTitle.textContent = "继续拖拽或选择文件夹";
  resultCount.textContent = `已添加 ${imageCount} 张图片`;
  emptyResult.hidden = true;
  resultList.hidden = true;
  resultList.innerHTML = "";
  pendingConfig.hidden = false;
  clearResults.hidden = false;
}

function acceptFiles(files) {
  const allImages = [...files].filter(isImage);
  const incomingImages = allImages.filter(hasRelativePath);
  const unlocatedImages = allImages.filter(file => !hasRelativePath(file));
  const existingIdentities = new Set(currentFiles.map(getFileIdentity));
  const addedFiles = [];
  const duplicateFiles = [];

  incomingImages.forEach(file => {
    const identity = getFileIdentity(file);
    if (existingIdentities.has(identity)) {
      duplicateFiles.push(file);
      return;
    }
    existingIdentities.add(identity);
    addedFiles.push(file);
  });

  if (addedFiles.length) currentFiles = [...currentFiles, ...addedFiles];
  if (hasRuleConfigurationError) renderConfigBlockedState();
  else inspect(currentFiles);
  if (duplicateFiles.length) showDuplicateFiles(duplicateFiles);
  if (unlocatedImages.length) showFolderOnlyFiles(unlocatedImages);
}

function clearCurrentFiles() {
  inspectionRunId += 1;
  currentFiles = [];
  detailItems = new Map();
  activeResultTab = "";
  workspace.classList.remove("has-results");
  dropTitle.textContent = "拖拽文件夹到这里";
  resultCount.textContent = "等待导入";
  emptyResult.hidden = false;
  pendingConfig.hidden = true;
  resultList.hidden = true;
  resultList.innerHTML = "";
  clearResults.hidden = true;
}

function refreshCurrentFiles() {
  if (!currentFiles.length) return;
  if (hasRuleConfigurationError) renderConfigBlockedState();
  else inspect(currentFiles);
}

function fillCustomForm() {
  document.querySelector("#custom-min-width").value = customRules.minWidth || "";
  document.querySelector("#custom-min-height").value = customRules.minHeight || "";
  document.querySelector("#custom-max-width").value = customRules.maxWidth || "";
  document.querySelector("#custom-max-height").value = customRules.maxHeight || "";
  customRatio.value = customRules.ratio;
  document.querySelector("#custom-ratio-value").value = customRules.ratioValue;
  document.querySelector("#custom-ratio-tolerance").value = customRules.ratioTolerance || "";
  document.querySelector("#custom-min-size").value = customRules.minSize || "";
  document.querySelector("#custom-min-size-unit").value = customRules.minSizeUnit;
  document.querySelector("#custom-max-size").value = customRules.maxSize || "";
  document.querySelector("#custom-max-size-unit").value = customRules.maxSizeUnit;
  document.querySelector("#custom-formats").value = customRules.formats.join(";");
  document.querySelector("#custom-name-prefix").value = customRules.namePrefix;
  document.querySelector("#custom-check-naming").checked = customRules.checkNaming;
  customRatioValueWrap.hidden = customRules.ratio !== "custom";
}

function parseFormats(value) {
  const tokens = value.trim().split(/;+/).map(token => token.trim().replace(/^\./, "")).filter(Boolean);
  const invalid = tokens.filter(token => !/^[a-z0-9]+$/i.test(token));
  return { formats: [...new Set(tokens.filter(token => /^[a-z0-9]+$/i.test(token)).map(token => token.toLowerCase()))], invalid };
}

function showRuleValidation(fieldErrors, fieldIds) {
  customForm.querySelectorAll("[aria-invalid]").forEach(field => field.removeAttribute("aria-invalid"));
  customForm.querySelectorAll("[data-error-focus]").forEach(field => field.removeAttribute("data-error-focus"));
  customForm.querySelectorAll(".field-validation").forEach(message => message.remove());
  fieldIds.forEach(id => document.querySelector(`#${id}`)?.setAttribute("aria-invalid", "true"));
  fieldErrors.forEach(({ fieldId, message }) => {
    const field = document.querySelector(`#${fieldId}`);
    const label = field?.closest("label");
    if (!label) return;
    field.setAttribute("data-error-focus", "true");
    const validation = document.createElement("small");
    validation.className = "field-validation";
    validation.setAttribute("role", "alert");
    validation.textContent = message;
    label.append(validation);
  });
  ruleSaveState.textContent = fieldErrors.length ? "配置有误" : "已自动保存";
  ruleSaveState.classList.toggle("has-error", fieldErrors.length > 0);
}

function saveCustomRules() {
  const minWidth = Number(document.querySelector("#custom-min-width").value) || 0;
  const minHeight = Number(document.querySelector("#custom-min-height").value) || 0;
  const maxWidth = Number(document.querySelector("#custom-max-width").value) || 0;
  const maxHeight = Number(document.querySelector("#custom-max-height").value) || 0;
  const minSize = Number(document.querySelector("#custom-min-size").value) || 0;
  const maxSize = Number(document.querySelector("#custom-max-size").value) || 0;
  const minSizeUnit = document.querySelector("#custom-min-size-unit").value;
  const maxSizeUnit = document.querySelector("#custom-max-size-unit").value;
  const { formats, invalid: invalidFormats } = parseFormats(document.querySelector("#custom-formats").value);
  const ratioValue = document.querySelector("#custom-ratio-value").value.trim();
  const fieldErrors = [];
  const invalidFieldIds = [];
  const addError = (message, fieldId, ...invalidIds) => {
    fieldErrors.push({ message, fieldId });
    invalidFieldIds.push(...invalidIds);
  };
  if (minWidth && maxWidth && minWidth > maxWidth) addError("最大宽度不能小于最小宽度。", "custom-max-width", "custom-min-width", "custom-max-width");
  if (minHeight && maxHeight && minHeight > maxHeight) addError("最大高度不能小于最小高度。", "custom-max-height", "custom-min-height", "custom-max-height");
  if (minSize && maxSize && sizeToBytes(minSize, minSizeUnit) > sizeToBytes(maxSize, maxSizeUnit)) addError("最大体积不能小于最小体积。", "custom-max-size", "custom-min-size", "custom-min-size-unit", "custom-max-size", "custom-max-size-unit");
  if (customRatio.value === "custom" && ratioValue && !parseRatio(ratioValue)) addError("请输入例如 4:3 或 1.33。", "custom-ratio-value", "custom-ratio-value");
  if (invalidFormats.length) addError("仅填写扩展名，并用英文分号分隔。", "custom-formats", "custom-formats");
  if (fieldErrors.length) {
    hasRuleConfigurationError = true;
    showRuleValidation(fieldErrors, invalidFieldIds);
    renderConfigBlockedState();
    return false;
  }
  customRules = {
    minWidth,
    minHeight,
    maxWidth,
    maxHeight,
    ratio: customRatio.value,
    ratioValue,
    ratioTolerance: Number(document.querySelector("#custom-ratio-tolerance").value) || 0,
    minSize,
    minSizeUnit,
    maxSize,
    maxSizeUnit,
    formats,
    namePrefix: document.querySelector("#custom-name-prefix").value.trim(),
    checkNaming: document.querySelector("#custom-check-naming").checked,
  };
  localStorage.setItem("image-preflight-custom-rules", JSON.stringify(customRules));
  hasRuleConfigurationError = false;
  showRuleValidation([], []);
  refreshCurrentFiles();
  return true;
}

customRatio.addEventListener("change", () => {
  customRatioValueWrap.hidden = customRatio.value !== "custom";
  saveCustomRules();
});
const customFormatsInput = document.querySelector("#custom-formats");

function normalizeFormatSeparators(input) {
  const normalized = input.value.replace(/；/g, ";");
  if (normalized === input.value) return false;
  const selectionStart = input.selectionStart;
  const selectionEnd = input.selectionEnd;
  input.value = normalized;
  input.setSelectionRange(selectionStart, selectionEnd);
  return true;
}

customFormatsInput.addEventListener("beforeinput", event => {
  if (event.isComposing || !event.data?.includes("；")) return;
  event.preventDefault();
  customFormatsInput.setRangeText(event.data.replace(/；/g, ";"), customFormatsInput.selectionStart, customFormatsInput.selectionEnd, "end");
  customFormatsInput.dispatchEvent(new Event("input", { bubbles: true }));
});
customFormatsInput.addEventListener("compositionend", () => {
  window.setTimeout(() => {
    if (normalizeFormatSeparators(customFormatsInput)) customFormatsInput.dispatchEvent(new Event("input", { bubbles: true }));
  }, 0);
});
customForm.addEventListener("submit", event => event.preventDefault());
customForm.addEventListener("input", saveCustomRules);
customForm.addEventListener("change", saveCustomRules);
document.querySelector("#config-error-focus").addEventListener("click", () => {
  const firstInvalid = customForm.querySelector("[data-error-focus]") || customForm.querySelector("[aria-invalid=\"true\"]");
  if (!firstInvalid) return;
  firstInvalid.closest("label")?.scrollIntoView({ block: "center" });
  firstInvalid.focus({ preventScroll: true });
});
document.querySelector("#folder-button").addEventListener("click", event => { event.stopPropagation(); chooseFolder(); });
clearResults.addEventListener("click", clearCurrentFiles);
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
feedbackTrigger.addEventListener("click", () => {
  feedbackStatus.hidden = true;
  feedbackStatus.classList.remove("is-error");
  updateFeedbackSubmitState();
  openModal(feedbackModal);
});
document.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => document.querySelector(`#${button.dataset.close}`).close()));
feedbackMessage.addEventListener("input", updateFeedbackSubmitState);
feedbackForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (isFeedbackSubmitting) return;
  const scene = document.querySelector("#feedback-scene").value;
  const message = feedbackMessage.value.trim();
  if (!message) {
    setFeedbackStatus("请补充你希望解决的问题。", "error");
    feedbackMessage.focus();
    updateFeedbackSubmitState();
    return;
  }
  isFeedbackSubmitting = true;
  updateFeedbackSubmitState();
  feedbackSubmit.textContent = "提交中…";
  feedbackStatus.hidden = true;
  try {
    const response = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scene, message, visitorId: getAnonymousVisitorId() }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error("Feedback request failed");
    feedbackForm.reset();
    feedbackModal.close();
    openModal(feedbackSuccessModal);
  } catch {
    setFeedbackStatus("提交失败，请稍后重试。", "error");
  } finally {
    isFeedbackSubmitting = false;
    updateFeedbackSubmitState();
    feedbackSubmit.textContent = "提交反馈";
  }
});
resultList.addEventListener("click", async event => {
  const tabButton = event.target.closest("[data-result-tab]");
  if (tabButton) {
    activeResultTab = tabButton.dataset.resultTab;
    resultList.querySelectorAll("[data-result-tab]").forEach(tab => {
      const selected = tab.dataset.resultTab === activeResultTab;
      tab.classList.toggle("is-active", selected);
      tab.setAttribute("aria-selected", String(selected));
    });
    resultList.querySelectorAll("[data-result-panel]").forEach(panel => {
      panel.hidden = panel.dataset.resultPanel !== activeResultTab;
    });
    return;
  }
  const detailButton = event.target.closest("[data-detail-id]");
  if (detailButton) {
    const item = detailItems.get(detailButton.dataset.detailId);
    if (item) openIssueDetails(item);
    return;
  }
  const button = event.target.closest("[data-copy]");
  if (!button) return;
  copyPath(button);
});

async function copyPath(button) {
  const value = button.dataset.copy;
  try {
    await navigator.clipboard.writeText(value);
    button.classList.add("is-copied");
    button.textContent = "已复制";
    window.setTimeout(() => {
      button.classList.remove("is-copied");
      button.textContent = "复制路径";
    }, 1400);
  } catch {
    button.classList.remove("is-copied");
    button.textContent = "复制失败";
    window.setTimeout(() => { button.textContent = "复制路径"; }, 1400);
  }
}

issueDetailCopy.addEventListener("click", () => copyPath(issueDetailCopy));
fillCustomForm();
saveCustomRules();
updateFeedbackSubmitState();
