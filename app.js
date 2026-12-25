import { STAGES, ISSUE_TAGS, DEFAULT_MEASUREMENTS, FLOORPLAN_ZONES } from './data.js';
import {
  getAllPhotos,
  addPhoto,
  updatePhoto,
  deletePhoto,
  getAllSlotStates,
  saveSlotState,
  getAllCustomSlots,
  saveCustomSlot,
  deleteCustomSlot,
  getKV,
  setKV,
  clearAllData
} from './db.js';
import { buildZipBlob } from './zip.js';

const state = {
  currentStageId: 's1',
  filter: 'all', // all | todo | issue
  mapCollapsed: false,
  photos: [],
  slotStates: {},
  customSlots: [],
  measurements: {},
  generalNote: '',
  settings: {
    projectLabel: '首次开放日验房记录',
    quality: 'hd' // hd | uhd | raw
  },
  lightboxPhotoId: null,
  lastExportedZip: null // { blob, filename }
};

const thumbUrlCache = new Map();
let lightboxFullUrl = null;
let toastTimer = null;

// --- Helpers ---

function $(id) {
  return document.getElementById(id);
}

function showToast(msg, duration = 2400) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeFileSegment(str = '') {
  return String(str)
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 42) || '未命名';
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fileTimestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function getStageSlots(stageId) {
  const stage = STAGES.find((s) => s.id === stageId);
  if (!stage) return [];
  const customs = state.customSlots.filter((c) => c.stageId === stageId);
  return [...stage.slots, ...customs];
}

function getAllSlots() {
  return STAGES.flatMap((s) => getStageSlots(s.id).map((slot) => ({ ...slot, stageId: s.id })));
}

function getSlotPhotos(slotId) {
  return state.photos.filter((p) => p.slotId === slotId);
}

function getSlotState(slotId) {
  return state.slotStates[slotId] || { slotId, checked: false, tags: [], note: '' };
}

function hasProblemTags(slotState) {
  return (slotState.tags || []).some((t) => t !== 'ok');
}

function getThumbUrl(photo) {
  if (thumbUrlCache.has(photo.id)) return thumbUrlCache.get(photo.id);
  const blob = photo.thumbBlob || photo.blob;
  const url = URL.createObjectURL(blob);
  thumbUrlCache.set(photo.id, url);
  return url;
}

function revokeThumbUrl(photoId) {
  const url = thumbUrlCache.get(photoId);
  if (url) {
    URL.revokeObjectURL(url);
    thumbUrlCache.delete(photoId);
  }
}

function getStageMetrics(stageId) {
  const slots = getStageSlots(stageId);
  let doneCount = 0;
  let photoCount = 0;
  let issueCount = 0;
  for (const slot of slots) {
    const photos = getSlotPhotos(slot.id);
    const st = getSlotState(slot.id);
    photoCount += photos.length;
    if (st.checked || photos.length > 0) doneCount++;
    if (hasProblemTags(st)) issueCount++;
  }
  return { total: slots.length, doneCount, photoCount, issueCount };
}

function getGlobalMetrics() {
  const allSlots = getAllSlots();
  let doneCount = 0;
  let issueCount = 0;
  let totalBytes = 0;
  for (const slot of allSlots) {
    const photos = getSlotPhotos(slot.id);
    const st = getSlotState(slot.id);
    if (st.checked || photos.length > 0) doneCount++;
    if (hasProblemTags(st)) issueCount++;
  }
  for (const p of state.photos) {
    totalBytes += (p.blob?.size || 0) + (p.thumbBlob?.size || 0);
  }
  return {
    totalSlots: allSlots.length,
    doneCount,
    photoCount: state.photos.length,
    issueCount,
    totalBytes
  };
}

// --- Image Processing ---

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function resizeImageToBlob(img, maxSide, quality) {
  return new Promise((resolve, reject) => {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    let targetW = srcW;
    let targetH = srcH;
    if (maxSide && Math.max(srcW, srcH) > maxSide) {
      const ratio = maxSide / Math.max(srcW, srcH);
      targetW = Math.round(srcW * ratio);
      targetH = Math.round(srcH * ratio);
    }
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, targetW, targetH);
    canvas.toBlob(
      (blob) => {
        canvas.width = 0;
        canvas.height = 0;
        if (!blob) reject(new Error('Canvas 导出失败'));
        else resolve({ blob, width: targetW, height: targetH });
      },
      'image/jpeg',
      quality
    );
  });
}

async function processPhotoFile(file) {
  const img = await loadImageFromFile(file);
  const thumb = await resizeImageToBlob(img, 360, 0.74);

  const mode = state.settings.quality;
  if (mode === 'raw') {
    return {
      blob: file,
      thumbBlob: thumb.blob,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      ext: (file.name && file.name.toLowerCase().endsWith('.png')) ? 'png' : 'jpg'
    };
  }
  const maxSide = mode === 'uhd' ? 3200 : 2048;
  const quality = mode === 'uhd' ? 0.9 : 0.88;
  const full = await resizeImageToBlob(img, maxSide, quality);
  return {
    blob: full.blob,
    thumbBlob: thumb.blob,
    width: full.width,
    height: full.height,
    ext: 'jpg'
  };
}

async function handleFilesForSlot(stageId, slotId, files) {
  const list = Array.from(files || []).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
  if (!list.length) return;

  showToast(`正在处理 ${list.length} 张照片...`, 6000);
  let added = 0;

  for (const file of list) {
    try {
      const processed = await processPhotoFile(file);
      const record = {
        id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        stageId,
        slotId,
        blob: processed.blob,
        thumbBlob: processed.thumbBlob,
        width: processed.width,
        height: processed.height,
        ext: processed.ext,
        caption: '',
        createdAt: Date.now()
      };
      await addPhoto(record);
      state.photos.push(record);
      added++;
    } catch (err) {
      console.error('Photo process error:', err);
      showToast('有照片格式暂不支持或读取失败，请用相册 JPG/JPEG 重试', 3200);
    }
  }

  if (added > 0) {
    const st = { ...getSlotState(slotId), slotId, checked: true };
    state.slotStates[slotId] = st;
    await saveSlotState(st);
    renderAll();
    showToast(`已保存 ${added} 张照片到本地`);
  }
}

// --- Rendering ---

function renderGlobalHeader() {
  const m = getGlobalMetrics();
  const pct = m.totalSlots ? Math.round((m.doneCount / m.totalSlots) * 100) : 0;
  $('globalStats').textContent = `已完成 ${m.doneCount}/${m.totalSlots} 点位 · ${m.photoCount} 张照片 · ${m.issueCount} 处标错`;
  $('globalProgressFill').style.width = `${pct}%`;
  $('bottomSummary').textContent = `${m.photoCount} 张照片 · ${m.issueCount} 处问题 · ${formatBytes(m.totalBytes)}`;
}

function renderStageTabs() {
  const nav = $('stageTabs');
  nav.innerHTML = STAGES.map((stage) => {
    const m = getStageMetrics(stage.id);
    const active = stage.id === state.currentStageId ? 'active' : '';
    const dot = m.issueCount > 0 ? '<span class="tab-issue-dot" title="该阶段标有问题"></span>' : '';
    return `
      <button class="stage-tab ${active}" data-stage="${stage.id}" type="button">
        ${escapeHtml(stage.shortName)}
        <span class="tab-count">${m.photoCount}</span>
        ${dot}
      </button>
    `;
  }).join('');

  const activeBtn = nav.querySelector('.stage-tab.active');
  if (activeBtn) {
    activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}

function getZoneFill(stageId) {
  const m = getStageMetrics(stageId);
  if (m.issueCount > 0) return '#FCDFD6';
  if (m.total > 0 && m.doneCount >= m.total) return '#D9F2E5';
  if (m.doneCount > 0 || m.photoCount > 0) return '#FEF0D6';
  return '#F1EFE8';
}

function renderFloorplanSvg() {
  const svg = $('floorplanSvg');
  const zonesSvg = FLOORPLAN_ZONES.map((z) => {
    const isActive = z.stageId === state.currentStageId;
    const fill = getZoneFill(z.stageId);
    const stroke = isActive ? '#0F6E6E' : '#B7B2A3';
    const strokeW = isActive ? 2.6 : 1;
    const lines = z.label.split('\n');
    const cx = z.x + z.w / 2;
    const cy = z.y + z.h / 2 - ((lines.length - 1) * 6) + (z.labelDy || 0);
    const m = getStageMetrics(z.stageId);
    const labelTspans = lines
      .map((line, i) => `<tspan x="${cx}" dy="${i === 0 ? 0 : 13}">${escapeHtml(line)}</tspan>`)
      .join('');

    return `
      <g class="fp-zone" data-stage="${z.stageId}" role="button" tabindex="0">
        <rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" />
        <text x="${cx}" y="${cy}" class="fp-label">${labelTspans}</text>
        ${z.h >= 55 ? `<text x="${cx}" y="${cy + lines.length * 13 + 3}" class="fp-sub">${m.photoCount}图</text>` : ''}
      </g>
    `;
  }).join('');

  // Structural architectural details matching the exact floor plan
  svg.innerHTML = `
    <rect x="0" y="0" width="360" height="510" rx="10" fill="#FCFBF8" />
    <text x="180" y="22" class="fp-sub" font-size="10">图上方（北向参考）</text>
    <text x="180" y="499" class="fp-sub" font-size="10">图下方（双飘窗 + 小阳台）</text>

    ${zonesSvg}

    <!-- 入户门外开弧线（左侧） -->
    <path d="M 96 154 A 28 28 0 0 0 68 182 L 96 182" fill="none" stroke="#0F6E6E" stroke-width="1.8" stroke-dasharray="3,2"/>
    <text x="53" y="172" class="fp-sub" fill="#0F6E6E" font-weight="700">入户门</text>

    <!-- 设备平台方形烟道/立管 -->
    <rect x="278" y="76" width="14" height="14" fill="#FFFFFF" stroke="#52606D" stroke-width="1.2"/>
    <circle cx="285" cy="83" r="3.5" fill="none" stroke="#52606D" stroke-width="1"/>

    <!-- 右侧长阳台下端双立管/地漏 -->
    <circle cx="283" cy="315" r="3.5" fill="#FFFFFF" stroke="#0F6E6E" stroke-width="1.3"/>
    <circle cx="294" cy="315" r="3.5" fill="#FFFFFF" stroke="#0F6E6E" stroke-width="1.3"/>

    <!-- 公卫下角管道井 -->
    <rect x="97" y="246" width="11" height="19" fill="#E3E0D6" stroke="#52606D" stroke-width="1"/>

    <!-- 主卧与下中次卧飘窗分隔线与标注 -->
    <line x1="48" y1="454" x2="160" y2="454" stroke="#8C8678" stroke-width="1.2" stroke-dasharray="4,2"/>
    <text x="104" y="469" class="fp-sub">飘窗</text>
    <line x1="164" y1="454" x2="236" y2="454" stroke="#8C8678" stroke-width="1.2" stroke-dasharray="4,2"/>
    <text x="200" y="469" class="fp-sub">飘窗</text>

    <!-- 右下小阳台分隔线与右上角立管/地漏 -->
    <line x1="238" y1="436" x2="322" y2="436" stroke="#8C8678" stroke-width="1.2" stroke-dasharray="4,2"/>
    <text x="275" y="462" class="fp-sub">小阳台</text>
    <circle cx="313" cy="445" r="3.5" fill="#FFFFFF" stroke="#0F6E6E" stroke-width="1.3"/>

    <!-- 关键外墙粗黑剪力墙示意 -->
    <path d="M 96 42 L 182 42 M 96 42 L 96 142 M 182 42 L 182 66 M 272 66 L 272 108 M 272 324 L 322 324 M 322 324 L 322 436 M 40 330 L 40 454" fill="none" stroke="#1B232A" stroke-width="3.2" stroke-linecap="square"/>
  `;
}

function renderStageBanner() {
  const stage = STAGES.find((s) => s.id === state.currentStageId);
  if (!stage) return;
  $('stageBanner').innerHTML = `
    <div class="stage-banner-top">
      <h2>${escapeHtml(stage.title)}</h2>
      <span class="stage-duration">${escapeHtml(stage.duration)}</span>
    </div>
    <p>${escapeHtml(stage.summary)}</p>
  `;
}

function renderSlotCard(stageId, slot) {
  const photos = getSlotPhotos(slot.id);
  const st = getSlotState(slot.id);
  const isDone = st.checked || photos.length > 0;
  const hasIssue = hasProblemTags(st);
  const priorityBadge = slot.priority === 'must'
    ? '<span class="badge-priority badge-must">必拍</span>'
    : '<span class="badge-priority badge-optional">建议</span>';

  const thumbsHtml = photos.length
    ? `<div class="thumbs-grid">
        ${photos
          .map(
            (p, idx) => `
          <div class="thumb-item" data-photo-id="${p.id}">
            <img src="${getThumbUrl(p)}" alt="${escapeHtml(slot.title)} 照片 ${idx + 1}" loading="lazy" />
            <span class="thumb-idx">#${idx + 1}</span>
            ${p.caption ? '<span class="thumb-caption-dot">注</span>' : ''}
          </div>
        `
          )
          .join('')}
      </div>`
    : '';

  const tagsHtml = ISSUE_TAGS.map((tag) => {
    const selected = (st.tags || []).includes(tag.id);
    const cls = selected ? `selected-${tag.severity}` : '';
    return `<button class="issue-tag ${cls}" data-slot-id="${slot.id}" data-tag-id="${tag.id}" type="button">${escapeHtml(tag.label)}</button>`;
  }).join('');

  return `
    <article class="slot-card ${isDone ? 'is-done' : ''} ${hasIssue ? 'has-issue' : ''}" data-slot-card="${slot.id}">
      <div class="slot-head">
        <div class="slot-title-wrap">
          <span class="slot-code">${escapeHtml(slot.code)}</span>
          <h3 class="slot-title">${escapeHtml(slot.title)}${priorityBadge}</h3>
        </div>
        <div class="slot-head-actions">
          ${slot.isCustom ? `<button class="del-custom-btn" data-del-custom="${slot.id}" type="button">删</button>` : ''}
          <button class="check-toggle ${isDone ? 'checked' : ''}" data-toggle-done="${slot.id}" type="button">
            ${isDone ? '✓ 已查' : '标为已查'}
          </button>
        </div>
      </div>

      ${slot.tip ? `<div class="slot-tip">${escapeHtml(slot.tip)}</div>` : ''}

      <div class="capture-row">
        <label class="capture-btn capture-camera">
          <span>📷 现场拍照</span>
          <input type="file" accept="image/*" capture="environment" data-capture-stage="${stageId}" data-capture-slot="${slot.id}" />
        </label>
        <label class="capture-btn capture-album">
          <span>🖼️ 相册多选</span>
          <input type="file" accept="image/*" multiple data-capture-stage="${stageId}" data-capture-slot="${slot.id}" />
        </label>
      </div>

      ${thumbsHtml}

      <div class="tags-wrap">${tagsHtml}</div>

      <textarea
        class="slot-note"
        rows="2"
        data-note-slot="${slot.id}"
        placeholder="现场备注（可点键盘麦克风语音输入，如：靠窗左下角瓷砖空鼓两块）"
      >${escapeHtml(st.note || '')}</textarea>
    </article>
  `;
}

function renderSlotsList() {
  const stageId = state.currentStageId;
  const allSlots = getStageSlots(stageId);
  const filtered = allSlots.filter((slot) => {
    const photos = getSlotPhotos(slot.id);
    const st = getSlotState(slot.id);
    if (state.filter === 'todo') return photos.length === 0 && !st.checked;
    if (state.filter === 'issue') return hasProblemTags(st);
    return true;
  });

  const container = $('slotsList');
  if (!filtered.length) {
    const msg = state.filter === 'todo'
      ? '本阶段所有点位都已拍照或标记完成！'
      : state.filter === 'issue'
        ? '本阶段目前没有标记任何问题。'
        : '暂无点位。';
    container.innerHTML = `<div class="empty-state">${msg}</div>`;
  } else {
    container.innerHTML = filtered.map((slot) => renderSlotCard(stageId, slot)).join('');
  }

  // Measurements only visible on Stage 6
  const mSec = $('measurementsSection');
  if (stageId === 's6') {
    mSec.classList.remove('hidden');
    renderMeasurements();
  } else {
    mSec.classList.add('hidden');
  }

  // Pager buttons
  const idx = STAGES.findIndex((s) => s.id === stageId);
  $('btnPrevStage').disabled = idx <= 0;
  $('btnNextStage').textContent = idx >= STAGES.length - 1 ? '去导出回流包 →' : '下一阶段 →';
}

function renderMeasurements() {
  const grid = $('measurementsGrid');
  grid.innerHTML = DEFAULT_MEASUREMENTS.map((item) => `
    <div class="measure-item">
      <label for="${item.id}">
        ${escapeHtml(item.label)}
        <span>${escapeHtml(item.hint)}</span>
      </label>
      <input
        type="text"
        id="${item.id}"
        data-measure-id="${item.id}"
        value="${escapeHtml(state.measurements[item.id] || '')}"
        placeholder="${escapeHtml(item.placeholder)}"
      />
    </div>
  `).join('');
  $('generalNoteInput').value = state.generalNote || '';
}

function renderAll() {
  renderGlobalHeader();
  renderStageTabs();
  renderFloorplanSvg();
  renderStageBanner();
  renderSlotsList();
}

// --- Report & ZIP Export ---

function buildMarkdownReport(targetStageIds = null) {
  const stages = targetStageIds
    ? STAGES.filter((s) => targetStageIds.includes(s.id))
    : STAGES;

  const lines = [];
  const label = state.settings.projectLabel || '新房开放日验房记录';
  lines.push(`# ${label}`);
  lines.push('');
  lines.push(`- 导出时间：${formatTime(Date.now())}`);
  lines.push(`- 覆盖范围：${targetStageIds ? stages.map((s) => s.shortName).join('、') : '全屋 6 阶段'}`);

  // Collect quick problem overview first
  const problemEntries = [];
  for (const stage of stages) {
    for (const slot of getStageSlots(stage.id)) {
      const st = getSlotState(slot.id);
      if (hasProblemTags(st) || (st.note && st.note.trim())) {
        const tagLabels = (st.tags || [])
          .filter((id) => id !== 'ok')
          .map((id) => ISSUE_TAGS.find((t) => t.id === id)?.label || id);
        if (tagLabels.length || (st.note && st.note.trim())) {
          problemEntries.push({
            stage: stage.shortName,
            code: slot.code,
            title: slot.title,
            tags: tagLabels,
            note: (st.note || '').trim(),
            photoCount: getSlotPhotos(slot.id).length
          });
        }
      }
    }
  }

  lines.push(`- 标记问题/备注项数：${problemEntries.length} 条`);
  lines.push('');

  if (problemEntries.length) {
    lines.push('## 一、现场标错与备注速览');
    lines.push('');
    for (const item of problemEntries) {
      const tagText = item.tags.length ? `[${item.tags.join(' / ')}] ` : '';
      const noteText = item.note ? ` —— 备注：${item.note}` : '';
      lines.push(`- **${item.stage} ${item.code} ${item.title}**：${tagText}（${item.photoCount} 张图）${noteText}`);
    }
    lines.push('');
  }

  // Measurements
  const filledMeasures = DEFAULT_MEASUREMENTS.filter((m) => (state.measurements[m.id] || '').trim());
  if (!targetStageIds || targetStageIds.includes('s6')) {
    if (filledMeasures.length || (state.generalNote && state.generalNote.trim())) {
      lines.push('## 二、实测尺寸与全屋备注');
      lines.push('');
      for (const m of filledMeasures) {
        lines.push(`- **${m.label}**：${state.measurements[m.id].trim()}`);
      }
      if (state.generalNote && state.generalNote.trim()) {
        lines.push(`- **全屋现场总备注**：${state.generalNote.trim()}`);
      }
      lines.push('');
    }
  }

  lines.push('## 三、分阶段明细与照片清单');
  lines.push('');

  for (const stage of stages) {
    lines.push(`### ${stage.title}`);
    lines.push('');
    for (const slot of getStageSlots(stage.id)) {
      const photos = getSlotPhotos(slot.id);
      const st = getSlotState(slot.id);
      const tagLabels = (st.tags || []).map((id) => ISSUE_TAGS.find((t) => t.id === id)?.label || id);
      const status = st.checked || photos.length > 0 ? '已查' : '未查';
      lines.push(`- **${slot.code} ${slot.title}**（${status}，${photos.length} 张图）`);
      if (tagLabels.length) lines.push(`  - 标签：${tagLabels.join('、')}`);
      if (st.note && st.note.trim()) lines.push(`  - 备注：${st.note.trim()}`);
      photos.forEach((p, idx) => {
        const fname = buildPhotoFilename(stage, slot, st, p, idx);
        const cap = p.caption ? `（说明：${p.caption}）` : '';
        lines.push(`  - 照片 ${idx + 1}：${fname}${cap}`);
      });
    }
    lines.push('');
  }

  return lines.join('\n');
}

function buildPhotoFilename(stage, slot, slotState, photo, idx) {
  const num = String(idx + 1).padStart(2, '0');
  const problemLabels = (slotState.tags || [])
    .filter((id) => id !== 'ok')
    .map((id) => ISSUE_TAGS.find((t) => t.id === id)?.label || id)
    .slice(0, 2);
  const suffix = problemLabels.length ? `_[${sanitizeFileSegment(problemLabels.join('_'))}]` : '';
  const ext = photo.ext || 'jpg';
  return `${stage.folderName}/${sanitizeFileSegment(slot.code)}_${sanitizeFileSegment(slot.title)}_${num}${suffix}.${ext}`;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Delay revoke so iOS Safari completes download cleanly
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function runZipExport(targetStageIds = null, labelPrefix = '验房全量包') {
  const stages = targetStageIds
    ? STAGES.filter((s) => targetStageIds.includes(s.id))
    : STAGES;

  const entries = [];
  const mdReport = buildMarkdownReport(targetStageIds);
  entries.push({ name: '00_验房汇总报告.md', data: mdReport });

  const metaSnapshot = {
    projectLabel: state.settings.projectLabel,
    exportedAt: new Date().toISOString(),
    measurements: state.measurements,
    generalNote: state.generalNote,
    stages: stages.map((stage) => ({
      id: stage.id,
      title: stage.title,
      slots: getStageSlots(stage.id).map((slot) => {
        const st = getSlotState(slot.id);
        const photos = getSlotPhotos(slot.id);
        return {
          code: slot.code,
          title: slot.title,
          checked: st.checked || photos.length > 0,
          tags: st.tags || [],
          note: st.note || '',
          photos: photos.map((p, idx) => ({
            filename: buildPhotoFilename(stage, slot, st, p, idx),
            width: p.width,
            height: p.height,
            caption: p.caption || '',
            createdAt: new Date(p.createdAt).toISOString()
          }))
        };
      })
    }))
  };
  entries.push({ name: '00_验房数据备份.json', data: JSON.stringify(metaSnapshot, null, 2) });

  for (const stage of stages) {
    for (const slot of getStageSlots(stage.id)) {
      const st = getSlotState(slot.id);
      const photos = getSlotPhotos(slot.id);
      photos.forEach((p, idx) => {
        entries.push({
          name: buildPhotoFilename(stage, slot, st, p, idx),
          data: p.blob,
          mtime: new Date(p.createdAt)
        });
      });
    }
  }

  const progressWrap = $('exportProgress');
  const progressText = $('exportProgressText');
  const progressBar = $('exportProgressBar');
  progressWrap.classList.remove('hidden');
  $('btnShareLastZip').classList.add('hidden');
  progressBar.style.width = '5%';
  progressText.textContent = `正在打包 ${entries.length} 个文件...`;

  try {
    const zipBlob = await buildZipBlob(entries, (done, total) => {
      const pct = Math.round((done / total) * 100);
      progressBar.style.width = `${pct}%`;
      progressText.textContent = `正在打包 (${done}/${total})...`;
    });

    const filename = `${sanitizeFileSegment(labelPrefix)}_${fileTimestamp()}.zip`;
    state.lastExportedZip = { blob: zipBlob, filename };
    triggerBlobDownload(zipBlob, filename);

    progressText.textContent = `打包完成：${filename}（${formatBytes(zipBlob.size)}）`;
    const shareBtn = $('btnShareLastZip');
    try {
      const testFile = new File([zipBlob], filename, { type: 'application/zip' });
      if (navigator.canShare && navigator.canShare({ files: [testFile] })) {
        shareBtn.classList.remove('hidden');
      } else {
        shareBtn.classList.add('hidden');
      }
    } catch (_) {
      shareBtn.classList.add('hidden');
    }
    showToast(`已生成并开始下载（${formatBytes(zipBlob.size)}）`, 3200);
  } catch (err) {
    console.error('ZIP build failed:', err);
    progressText.textContent = '打包失败，可尝试按阶段分批导出以降低内存占用。';
    showToast('打包失败，请尝试按阶段分批导出', 3500);
  }
}

function renderExportModal() {
  const m = getGlobalMetrics();
  $('exportSummaryBox').innerHTML = `
    <div class="stat-tile"><strong>${m.photoCount}</strong><span>已拍照片</span></div>
    <div class="stat-tile"><strong>${m.doneCount}/${m.totalSlots}</strong><span>已完成点位</span></div>
    <div class="stat-tile"><strong>${m.issueCount}</strong><span>标错点位</span></div>
  `;

  $('batchExportList').innerHTML = STAGES.map((stage) => {
    const sm = getStageMetrics(stage.id);
    const info = `${sm.photoCount} 张图 · ${sm.doneCount}/${sm.total} 已查${sm.issueCount ? ` · ${sm.issueCount} 处标错` : ''}`;
    return `
      <div class="batch-row">
        <div class="batch-row-info">
          <strong>${escapeHtml(stage.shortName)}</strong>
          <span>${info}</span>
        </div>
        <button class="btn btn-outline batch-btn" data-export-stage="${stage.id}" type="button" ${sm.photoCount === 0 && sm.doneCount === 0 ? 'disabled' : ''}>
          导出 ZIP
        </button>
      </div>
    `;
  }).join('');

  $('exportProgress').classList.add('hidden');
}

// --- Lightbox ---

function openLightbox(photoId) {
  const photo = state.photos.find((p) => p.id === photoId);
  if (!photo) return;
  state.lightboxPhotoId = photoId;
  if (lightboxFullUrl) URL.revokeObjectURL(lightboxFullUrl);
  lightboxFullUrl = URL.createObjectURL(photo.blob);

  $('lightboxImg').src = lightboxFullUrl;
  $('lightboxMeta').textContent = `${formatTime(photo.createdAt)} · ${photo.width || '?'}×${photo.height || '?'} · ${formatBytes(photo.blob?.size || 0)}`;
  $('lightboxCaption').value = photo.caption || '';
  $('lightbox').classList.remove('hidden');
}

function closeLightbox() {
  $('lightbox').classList.add('hidden');
  state.lightboxPhotoId = null;
  if (lightboxFullUrl) {
    URL.revokeObjectURL(lightboxFullUrl);
    lightboxFullUrl = null;
  }
  $('lightboxImg').src = '';
}

// --- Modals ---

function openModal(id) {
  if (id === 'exportModal') renderExportModal();
  if (id === 'settingsModal') renderSettingsModal();
  $(id).classList.remove('hidden');
}

function closeModal(id) {
  $(id).classList.add('hidden');
}

async function renderSettingsModal() {
  $('projectLabelInput').value = state.settings.projectLabel || '';
  $('qualitySelect').value = state.settings.quality || 'hd';
  const m = getGlobalMetrics();
  let quotaText = '';
  if (navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (est.quota) {
        quotaText = `（浏览器可用配额约 ${formatBytes(est.quota)}）`;
      }
    } catch (_) {}
  }
  $('storageInfoBox').textContent = `当前本机已存 ${m.photoCount} 张照片，占用约 ${formatBytes(m.totalBytes)}${quotaText}`;
}

// --- Event Wiring ---

function setupEvents() {
  // Stage tabs
  $('stageTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.stage-tab');
    if (!btn) return;
    state.currentStageId = btn.dataset.stage;
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Floorplan click
  $('floorplanSvg').addEventListener('click', (e) => {
    const zone = e.target.closest('.fp-zone');
    if (!zone) return;
    state.currentStageId = zone.dataset.stage;
    renderAll();
    $('stageBanner').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Map toggle
  const toggleMap = () => {
    state.mapCollapsed = !state.mapCollapsed;
    $('floorplanSection').classList.toggle('collapsed', state.mapCollapsed);
    $('btnCollapseMap').textContent = state.mapCollapsed ? '展开' : '收起';
  };
  $('btnToggleMap').addEventListener('click', toggleMap);
  $('btnCollapseMap').addEventListener('click', toggleMap);

  // Filter chips
  $('filterBar').addEventListener('click', (e) => {
    const chip = e.target.closest('.filter-chip');
    if (!chip) return;
    state.filter = chip.dataset.filter;
    $('filterBar').querySelectorAll('.filter-chip').forEach((c) => c.classList.toggle('active', c === chip));
    renderSlotsList();
  });

  // Delegated slot card events
  const slotsList = $('slotsList');

  slotsList.addEventListener('change', async (e) => {
    const input = e.target.closest('input[type="file"]');
    if (!input) return;
    const { captureStage, captureSlot } = input.dataset;
    const files = input.files;
    await handleFilesForSlot(captureStage, captureSlot, files);
    input.value = '';
  });

  slotsList.addEventListener('click', async (e) => {
    // Open Lightbox
    const thumb = e.target.closest('.thumb-item');
    if (thumb) {
      openLightbox(thumb.dataset.photoId);
      return;
    }

    // Toggle done
    const doneBtn = e.target.closest('[data-toggle-done]');
    if (doneBtn) {
      const slotId = doneBtn.dataset.toggleDone;
      const cur = getSlotState(slotId);
      const next = { ...cur, slotId, checked: !cur.checked };
      state.slotStates[slotId] = next;
      await saveSlotState(next);
      renderAll();
      return;
    }

    // Toggle issue tag
    const tagBtn = e.target.closest('.issue-tag');
    if (tagBtn) {
      const { slotId, tagId } = tagBtn.dataset;
      const cur = getSlotState(slotId);
      let tags = [...(cur.tags || [])];
      if (tags.includes(tagId)) {
        tags = tags.filter((t) => t !== tagId);
      } else if (tagId === 'ok') {
        tags = ['ok'];
      } else {
        tags = tags.filter((t) => t !== 'ok');
        tags.push(tagId);
      }
      const next = { ...cur, slotId, tags, checked: cur.checked || tags.length > 0 };
      state.slotStates[slotId] = next;
      await saveSlotState(next);
      renderAll();
      return;
    }

    // Delete custom slot
    const delCustomBtn = e.target.closest('[data-del-custom]');
    if (delCustomBtn) {
      const slotId = delCustomBtn.dataset.delCustom;
      if (!confirm('确认删除这个临时点位及其照片吗？')) return;
      await deleteCustomSlot(slotId);
      state.customSlots = state.customSlots.filter((c) => c.id !== slotId);
      state.photos.filter((p) => p.slotId === slotId).forEach((p) => revokeThumbUrl(p.id));
      state.photos = state.photos.filter((p) => p.slotId !== slotId);
      delete state.slotStates[slotId];
      renderAll();
      showToast('已删除临时点位');
    }
  });

  // Slot notes auto-save (no full re-render to preserve cursor & dictation)
  let noteTimer = null;
  slotsList.addEventListener('input', (e) => {
    const ta = e.target.closest('[data-note-slot]');
    if (!ta) return;
    const slotId = ta.dataset.noteSlot;
    const val = ta.value;
    const cur = getSlotState(slotId);
    const next = { ...cur, slotId, note: val };
    state.slotStates[slotId] = next;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => saveSlotState(next), 260);
  });

  // Measurements & general note auto-save
  let mTimer = null;
  $('measurementsGrid').addEventListener('input', (e) => {
    const inp = e.target.closest('[data-measure-id]');
    if (!inp) return;
    state.measurements[inp.dataset.measureId] = inp.value;
    clearTimeout(mTimer);
    mTimer = setTimeout(() => setKV('measurements', state.measurements), 260);
  });

  let gNoteTimer = null;
  $('generalNoteInput').addEventListener('input', (e) => {
    state.generalNote = e.target.value;
    clearTimeout(gNoteTimer);
    gNoteTimer = setTimeout(() => setKV('generalNote', state.generalNote), 260);
  });

  // Stage pager
  $('btnPrevStage').addEventListener('click', () => {
    const idx = STAGES.findIndex((s) => s.id === state.currentStageId);
    if (idx > 0) {
      state.currentStageId = STAGES[idx - 1].id;
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  $('btnNextStage').addEventListener('click', () => {
    const idx = STAGES.findIndex((s) => s.id === state.currentStageId);
    if (idx < STAGES.length - 1) {
      state.currentStageId = STAGES[idx + 1].id;
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      openModal('exportModal');
    }
  });

  // Add custom slot
  $('btnAddCustomSlot').addEventListener('click', () => {
    $('customSlotName').value = '';
    $('customSlotTip').value = '';
    openModal('customSlotModal');
  });

  $('btnConfirmCustomSlot').addEventListener('click', async () => {
    const title = $('customSlotName').value.trim();
    if (!title) {
      showToast('请输入点位名称');
      return;
    }
    const tip = $('customSlotTip').value.trim();
    const stageId = state.currentStageId;
    const stage = STAGES.find((s) => s.id === stageId);
    const existingCount = state.customSlots.filter((c) => c.stageId === stageId).length;
    const slot = {
      id: `custom_${Date.now()}`,
      stageId,
      code: `${Number(stage.code)}-临${existingCount + 1}`,
      title,
      priority: 'must',
      tip,
      isCustom: true,
      createdAt: Date.now()
    };
    await saveCustomSlot(slot);
    state.customSlots.push(slot);
    closeModal('customSlotModal');
    renderAll();
    showToast('已添加临时点位');
  });

  // Modals open / close
  $('btnOpenExport').addEventListener('click', () => openModal('exportModal'));
  $('btnOpenGuide').addEventListener('click', () => openModal('guideModal'));
  $('btnOpenSettings').addEventListener('click', () => openModal('settingsModal'));

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  // Export actions
  $('btnExportAllZip').addEventListener('click', () => {
    if (state.photos.length === 0 && Object.keys(state.slotStates).length === 0) {
      showToast('还没有采集任何照片或记录');
      return;
    }
    runZipExport(null, state.settings.projectLabel || '验房全量包');
  });

  $('batchExportList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-export-stage]');
    if (!btn) return;
    const stageId = btn.dataset.exportStage;
    const stage = STAGES.find((s) => s.id === stageId);
    runZipExport([stageId], stage ? stage.folderName : stageId);
  });

  $('btnShareLastZip').addEventListener('click', async () => {
    if (!state.lastExportedZip) return;
    try {
      const file = new File([state.lastExportedZip.blob], state.lastExportedZip.filename, { type: 'application/zip' });
      await navigator.share({
        title: '新房开放日验房数据包',
        files: [file]
      });
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        showToast('系统分享失败，请使用已下载的文件', 2600);
      }
    }
  });

  $('btnCopyReport').addEventListener('click', async () => {
    const md = buildMarkdownReport(null);
    try {
      await navigator.clipboard.writeText(md);
      showToast('文字版《现场问题快报》已复制到剪贴板');
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = md;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('文字版《现场问题快报》已复制');
    }
  });

  // Settings
  $('projectLabelInput').addEventListener('change', async (e) => {
    state.settings.projectLabel = e.target.value.trim() || '首次开放日验房记录';
    await setKV('settings', state.settings);
    showToast('标题已保存');
  });

  $('qualitySelect').addEventListener('change', async (e) => {
    state.settings.quality = e.target.value;
    await setKV('settings', state.settings);
    showToast('照片画质设置已更新（对后续拍照生效）');
  });

  $('btnClearAll').addEventListener('click', async () => {
    if (!confirm('确认要清空本机所有验房照片与记录吗？此操作无法撤销。')) return;
    if (!confirm('请再次确认：是否已导出并保存 ZIP 包？点“确定”立即清空。')) return;
    await clearAllData();
    for (const p of state.photos) revokeThumbUrl(p.id);
    state.photos = [];
    state.slotStates = {};
    state.customSlots = [];
    state.measurements = {};
    state.generalNote = '';
    closeModal('settingsModal');
    renderAll();
    showToast('已清空所有本地数据');
  });

  // Lightbox actions
  $('btnCloseLightbox').addEventListener('click', closeLightbox);

  let capTimer = null;
  $('lightboxCaption').addEventListener('input', (e) => {
    const photo = state.photos.find((p) => p.id === state.lightboxPhotoId);
    if (!photo) return;
    photo.caption = e.target.value;
    clearTimeout(capTimer);
    capTimer = setTimeout(async () => {
      await updatePhoto(photo);
      renderSlotsList();
    }, 300);
  });

  $('btnDownloadPhoto').addEventListener('click', () => {
    const photo = state.photos.find((p) => p.id === state.lightboxPhotoId);
    if (!photo) return;
    const stage = STAGES.find((s) => s.id === photo.stageId);
    const slot = getStageSlots(photo.stageId).find((s) => s.id === photo.slotId);
    const idx = getSlotPhotos(photo.slotId).findIndex((p) => p.id === photo.id);
    const name = `${sanitizeFileSegment(slot?.code || 'photo')}_${sanitizeFileSegment(slot?.title || '现场照片')}_${idx + 1}.${photo.ext || 'jpg'}`;
    triggerBlobDownload(photo.blob, name);
    showToast('已开始保存原图');
  });

  $('btnDeletePhoto').addEventListener('click', async () => {
    const photoId = state.lightboxPhotoId;
    if (!photoId) return;
    if (!confirm('确认删除这张照片吗？')) return;
    await deletePhoto(photoId);
    revokeThumbUrl(photoId);
    state.photos = state.photos.filter((p) => p.id !== photoId);
    closeLightbox();
    renderAll();
    showToast('照片已删除');
  });

  // Network indicator
  const updateOnlineBadge = () => {
    const badge = $('offlineBadge');
    if (navigator.onLine) {
      badge.textContent = '本地离线可用';
      badge.classList.remove('is-offline');
    } else {
      badge.textContent = '离线模式运行中';
      badge.classList.add('is-offline');
    }
  };
  window.addEventListener('online', updateOnlineBadge);
  window.addEventListener('offline', updateOnlineBadge);
  updateOnlineBadge();
}

// --- Boot ---

async function init() {
  try {
    const [photos, slotStates, customSlots, measurements, generalNote, settings] = await Promise.all([
      getAllPhotos(),
      getAllSlotStates(),
      getAllCustomSlots(),
      getKV('measurements', {}),
      getKV('generalNote', ''),
      getKV('settings', null)
    ]);
    state.photos = photos;
    state.slotStates = slotStates;
    state.customSlots = customSlots;
    state.measurements = measurements || {};
    state.generalNote = generalNote || '';
    if (settings) state.settings = { ...state.settings, ...settings };
  } catch (err) {
    console.error('Init DB error:', err);
    showToast('本地存储初始化受限，请避免使用无痕模式打开', 4000);
  }

  setupEvents();
  renderAll();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
