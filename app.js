const presets = {
  product: {
    name: "商品主图",
    rules: [
      ["尺寸", "建议至少 800 × 800 像素，避免商品展示模糊"],
      ["比例", "建议使用 1:1 方图，体验展示标准商品主图检查"],
      ["体积", "单张图片超过 5 MB 时标记为建议压缩"],
      ["命名", "包含空格、连续符号或重名文件时提醒检查"],
    ],
  },
  detail: {
    name: "商品详情页",
    rules: [
      ["尺寸", "宽度低于 750 像素时标记为建议检查"],
      ["比例", "纵向长图不限制比例，横图会作为提示"],
      ["体积", "单张图片超过 5 MB 时标记为建议压缩"],
      ["命名", "包含空格、连续符号或重名文件时提醒检查"],
    ],
  },
  general: {
    name: "通用素材交付",
    rules: [
      ["格式", "GIF、AVIF 等兼容性不一的格式会标记为建议确认"],
      ["尺寸", "图片宽或高低于 800 像素时标记为建议检查"],
      ["体积", "单张图片超过 10 MB 时标记为建议压缩"],
      ["命名", "包含空格、连续符号或重名文件时提醒检查"],
    ],
  },
};

let activePreset = "product";
let currentFiles = [];
const defaultCustomRules = { minWidth: 800, minHeight: 800, ratio: "any", ratioValue: "", maxSize: 5, formats: ["jpg", "jpeg", "png", "webp"] };
let customRules = loadCustomRules();
const folderInput = document.querySelector("#folder-input");
const fileInput = document.querySelector("#file-input");
const dropzone = document.querySelector("#dropzone");
const emptyResult = document.querySelector("#empty-result");
const resultList = document.querySelector("#result-list");
const resultFooter = document.querySelector("#result-footer");
const resultTitle = document.querySelector("#result-title");
const resultCount = document.querySelector("#result-count");
const summary = document.querySelector("#local-summary");
const rulesModal = document.querySelector("#rules-modal");
const feedbackModal = document.querySelector("#feedback-modal");
const workspace = document.querySelector(".workspace");
const dropTitle = document.querySelector("#drop-title");
const defaultModeButton = document.querySelector("#default-mode");
const customModeButton = document.querySelector("#custom-mode");
const presetOptions = document.querySelector("#preset-options");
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
  if (activePreset === "custom") {
    const targetRatio = customRules.ratio === "custom" ? parseRatio(customRules.ratioValue) : Number(customRules.ratio);
    return { ...customRules, targetRatio: Number.isFinite(targetRatio) ? targetRatio : null, checkNaming: false };
  }
  if (activePreset === "detail") return { minWidth: 750, minHeight: 0, targetRatio: null, maxSize: 5, formats: [], checkNaming: true };
  if (activePreset === "general") return { minWidth: 800, minHeight: 800, targetRatio: null, maxSize: 10, formats: [], checkNaming: true };
  return { minWidth: 800, minHeight: 800, targetRatio: 1, maxSize: 5, formats: [], checkNaming: true };
}

function customRuleDescriptions() {
  const ratioText = customRules.ratio === "any" ? "不限比例" : customRules.ratio === "custom" ? `目标比例 ${customRules.ratioValue || "未填写"}` : `目标比例 ${customRules.ratio === "1" ? "1:1" : customRules.ratio === "1.5" ? "3:2" : "16:9"}`;
  const formats = customRules.formats.length ? customRules.formats.map(format => format.toUpperCase()).join("、") : "不限格式";
  return [
    ["尺寸", `最小 ${customRules.minWidth || 0} × ${customRules.minHeight || 0} 像素`],
    ["比例", ratioText],
    ["体积", `最大 ${customRules.maxSize || 0} MB`],
    ["格式", formats],
  ];
}

function renderRules() {
  const rules = activePreset === "custom" ? customRuleDescriptions() : presets[activePreset].rules;
  document.querySelector("#rule-list").innerHTML = rules.map(([title, detail]) => `<div class="rule-item"><strong>${title}</strong><span>${detail}</span></div>`).join("");
}

function isImage(file) { return file.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif|avif|bmp)$/i.test(file.name); }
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
  else if (width < config.minWidth || height < config.minHeight) advice.push(`尺寸 ${width} × ${height} 未达到要求`);
  if (config.targetRatio && width && Math.abs(ratio - config.targetRatio) > .06) advice.push("图片比例未达到要求");
  if (activePreset === "detail" && width && ratio > 1.8) advice.push("横向比例较大");
  if (config.maxSize && file.size > config.maxSize * 1024 * 1024) advice.push(`文件超过 ${config.maxSize} MB`);
  if (config.formats.length && !config.formats.includes(extension)) advice.push(`格式 ${extension.toUpperCase()} 不在允许范围内`);
  if (config.checkNaming && hasOddName) advice.push("文件名包含空格或特殊符号");
  if (config.checkNaming && duplicateNames.has(file.name.toLowerCase())) advice.push("存在同名文件");
  return { issues, advice };
}

function itemHtml(item, level, detail) {
  const tag = level === "required" ? "需处理" : level === "advice" ? "建议检查" : "通过";
  const copyValue = item.file.webkitRelativePath || item.file.name;
  const pathMarkup = item.file.webkitRelativePath ? `<div class="result-path" title="${escapeHtml(copyValue)}">${escapeHtml(copyValue)}</div>` : "";
  const copyMarkup = item.file.webkitRelativePath ? `<button class="copy-button" type="button" data-copy="${escapeHtml(copyValue)}" title="复制相对路径">复制路径</button>` : "";
  return `<div class="result-item"><div><div class="result-file" title="${escapeHtml(copyValue)}">${escapeHtml(item.file.name)}</div>${pathMarkup}<div class="result-detail">${escapeHtml(detail)}</div></div><div class="result-actions">${copyMarkup}<span class="result-tag ${level}">${tag}</span></div></div>`;
}

async function inspect(files) {
  const imageFiles = [...files].filter(isImage);
  if (!imageFiles.length) {
    workspace.classList.remove("has-results");
    dropTitle.textContent = "拖入图片文件夹";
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
  dropTitle.textContent = "继续添加图片";
  resultList.hidden = false;
  resultFooter.hidden = false;
  resultList.innerHTML = sections.join("");
  resultTitle.textContent = `${activePreset === "custom" ? "自定义规则" : presets[activePreset].name}检查完成`;
  resultCount.textContent = `${imageFiles.length} 个图片`;
  summary.textContent = required.length ? `发现 ${required.length} 个需要处理的问题` : advice.length ? `发现 ${advice.length} 个建议检查项` : "当前检查规则下全部通过";
}

function acceptFiles(files) { currentFiles = [...files]; inspect(currentFiles); }

function refreshCurrentFiles() { if (currentFiles.length) inspect(currentFiles); }

function setMode(mode) {
  const isCustom = mode === "custom";
  defaultModeButton.classList.toggle("active", !isCustom);
  customModeButton.classList.toggle("active", isCustom);
  presetOptions.classList.toggle("muted", isCustom);
  customForm.hidden = !isCustom;
  document.querySelectorAll(".preset").forEach(button => button.classList.toggle("active", !isCustom && button.dataset.preset === activePreset));
}

function fillCustomForm() {
  document.querySelector("#custom-min-width").value = customRules.minWidth;
  document.querySelector("#custom-min-height").value = customRules.minHeight;
  customRatio.value = customRules.ratio;
  document.querySelector("#custom-ratio-value").value = customRules.ratioValue;
  document.querySelector("#custom-max-size").value = customRules.maxSize;
  document.querySelector("#custom-formats").value = customRules.formats.map(format => format.toUpperCase()).join(", ");
  customRatioValueWrap.hidden = customRules.ratio !== "custom";
}

document.querySelectorAll(".preset").forEach(button => button.addEventListener("click", () => {
  activePreset = button.dataset.preset;
  setMode("default");
  renderRules();
  refreshCurrentFiles();
}));
defaultModeButton.addEventListener("click", () => { if (activePreset === "custom") activePreset = "product"; setMode("default"); renderRules(); refreshCurrentFiles(); });
customModeButton.addEventListener("click", () => {
  activePreset = "custom";
  fillCustomForm();
  setMode("custom");
  renderRules();
  refreshCurrentFiles();
});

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
    ratio: customRatio.value,
    ratioValue,
    maxSize: Number(document.querySelector("#custom-max-size").value) || 0,
    formats,
  };
  localStorage.setItem("image-preflight-custom-rules", JSON.stringify(customRules));
  ruleSaveState.textContent = "已自动保存";
  ruleSaveState.classList.remove("has-error");
  renderRules();
  refreshCurrentFiles();
  return true;
}

customRatio.addEventListener("change", () => {
  customRatioValueWrap.hidden = customRatio.value !== "custom";
  saveCustomRules();
});
customForm.addEventListener("submit", event => event.preventDefault());
customForm.addEventListener("input", () => { if (activePreset === "custom") saveCustomRules(); });
customForm.addEventListener("change", () => { if (activePreset === "custom") saveCustomRules(); });
document.querySelector("#folder-button").addEventListener("click", event => { event.stopPropagation(); folderInput.click(); });
document.querySelector("#file-button").addEventListener("click", event => { event.stopPropagation(); fileInput.click(); });
folderInput.addEventListener("change", event => acceptFiles(event.target.files));
fileInput.addEventListener("change", event => acceptFiles(event.target.files));
dropzone.addEventListener("click", () => folderInput.click());
dropzone.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); folderInput.click(); } });
["dragenter", "dragover"].forEach(name => dropzone.addEventListener(name, event => { event.preventDefault(); dropzone.classList.add("dragging"); }));
["dragleave", "drop"].forEach(name => dropzone.addEventListener(name, event => { event.preventDefault(); dropzone.classList.remove("dragging"); }));
dropzone.addEventListener("drop", event => acceptFiles(event.dataTransfer.files));
document.querySelector("#rules-trigger").addEventListener("click", () => { renderRules(); openModal(rulesModal); });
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
renderRules();
